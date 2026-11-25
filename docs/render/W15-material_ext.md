# W15 — clearcoat e subsurface/translucidez (`render-raster`)

Módulo novo e isolado, **não ligado ao frame graph**. Espelha `SPEC-MATERIAIS-PBR §5.4` (clearcoat)
e `§5.5` (subsurface/translucidez). A matemática é a mesma no WGSL (`shaders/material_ext.wgsl`) e
no Rust (`material_ext_cpu.rs`); o `material_ext.rs` guarda constantes, uniform e o `include_str!`.

## Entradas (`ExtSample`, por luz)
| Campo | Significado |
|---|---|
| `diffuse` | BRDF difuso do base **já iluminado** (sem o cosseno `N·L`), linear |
| `specular` | especular GGX do base já iluminado (o lóbulo base não muda) |
| `light` | radiância da luz, linear |
| `n_dot_l`, `n_dot_v`, `n_dot_h`, `v_dot_h` | cossenos de vetores unitários |

`ExtParams`: `clearcoat` e `subsurface` em `[0,1]` (0 desliga), `clearcoat_roughness` (glTF direto,
`α = r²`, padrão `0,005`) e `thickness` em `[0,1]` (`t` da fórmula de `§5.5`).

## Saída
Radiância linear `[f32; 3]`. Com `clearcoat = 0` e `subsurface = 0` a saída é **bit a bit**
`diffuse · max(N·L,0) + specular` (caminho neutro com `return` antecipado).

## Clearcoat (`§5.4`)
- Fresnel fixo `F = F_Schlick(V·H, 0,04)` (`CLEARCOAT_F0`), `V·H` limitado a `[0,1]`.
- Lóbulo `clearcoat · D_GGX(N·H, α_c) · V_Smith(N·L,N·V, α_c) · F`, somado ao base (só em `N·L > 0`).
- Base atenuado pela energia que o coat transmite: `base · clamp(1 − clearcoat·F, 0, 1)`.
- `D_GGX` na forma estável `N·H²·α² + (1 − N·H²)` (a forma clássica arredonda para `0/0` com
  `α = 0,005²` em `f32`); é a mesma expressão, só reordenada.

## Subsurface/translucidez (`§5.5`)
- Difusa: `max(N·L,0)` trocado pelo *wrap* `clamp((2 + N·L)/3, 0, 1)` na fração `subsurface`.
- Transmissão: `T = 1 − exp(ln(1 − t) / max(N·V, ε))`, `ε = 1e-4`; `t = 0 → 0`, `t = 1 → 1`.
- Luz que atravessa em faces traseiras: `subsurface · T · max(−N·L, 0)`, somada ao peso da difusa
  e limitada a 1 (nenhum canal ganha energia da difusa além do teto).
- Especular zerado em `N·L < 0` (faces traseiras), como na spec.
- `SUBSURFACE_THICKNESS_MAX_M = 0,5` documenta o teto físico de folhagem em RT.

## Uniform e entry points
`MaterialExtUniform` = 80 B (cinco `vec4<f32>`: difusa, especular, luz, `geom`, `params`), conferido
pelo teste de naga (deslocamentos 0/16/32/48/64). Entry points: `vs_material_ext` (triângulo de tela
cheia) e `fs_material_ext` (devolve `vec4(shade(...), 1)`), prontos para o coordenador ligar num
passe próprio.

## Testes
- `material_ext_cpu::tests` (7 literais): neutro bit a bit (`0,25/0,25/0,375`), Fresnel
  (`0,04`/`0,07`/`1`), coat com `r = 0,5` (`0,05092958`), atenuação (`0,93`), transmissão
  (`0,5`/`0,75`), wrap/face traseira (`0,75`) e limites + determinismo (3 execuções, mesmo hash).
- `tests/material_ext_naga.rs`: parse e validação naga do shader e layout do uniform.
- `tests/material_ext_gpu.rs`: GPU × CPU, `#[ignore]` (só na janela de qualidade).

## Fica para a ligação
Criar o passe no frame graph, mapear os campos do contrato 1.3 para `ExtParams` e escolher o alvo
(hoje o módulo só expõe uniform + shader + funções puras). O contrato em `render-core/src/scene.rs`
foi deixado intacto; este worktree ainda não expõe `clearcoat`/`subsurface` como campos, então o
chamador passa os valores explicitamente.

**W24:** a ligação foi feita direto no GBuffer (sem passe novo): `MaterialGpu.ext` →
`gbuffer.ext` (`r` clearcoat, `g` √coatRoughness, `b` subsurface) → `fs_direct`/`fs_ambient`.
O canal por canal está em `docs/render/W24-material-layout.md`.

## Riscos
- O pico do coat com `roughness = 0,005` é altíssimo (`D ≈ 5,09e8` no polo); o tonemap precisa
  existir antes de avaliar a imagem. O caso já é coberto pelo teste de borda numérico.
- O base usa `d_ggx` de `brdf.rs` (forma clássica); só o lóbulo do coat usa a forma estável.
