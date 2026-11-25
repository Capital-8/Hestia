# W24 — layout final do material e do G-buffer (merge IBL/clearcoat × slots/sol/noite/GI)

**Ficha:** W24 · **Data:** 2026-11-24. Ordem dos passes (`PASS_ORDER`/`render-frame-graph.json`) e
`lighting.z` (IBL) / `lighting.w` (noite) **não mudaram**.

## 1. Por que houve colisão

Os dois lados usaram os mesmos 4 bytes de `gbuffer.material`:

| lado | `r` | `g` | `b` | `a` |
|---|---|---|---|---|
| HEAD (W20d) | metalness | emissivo R (log1p) | emissivo G (log1p) | 7 bits do emissivo B + bit de specular 0 |
| W21 | metalness | specular | clearcoat + √coatRoughness (nibbles) | subsurface |

Não cabem 44 bits úteis em 32. A W24 mantém o `gbuffer.material` **exatamente como o HEAD** (preserva
a imagem e os testes da W20d) e dá aos escalares do clearcoat/subsurface um **alvo próprio**,
`gbuffer.ext`. O G-buffer passa de 5 para 6 alvos de cor: **28 B/px** (o limite padrão do wgpu é 32 B).

## 2. GBuffer v3 (6 alvos, 28 B de cor/px)

Ordem dos `@location` do fragmento = ordem de `GBUFFER_COLOR_FORMATS`.

| location | alvo | formato | B/px | canal | escrito por | lido por |
|---:|---|---|---:|---|---|---|
| 0 | `gbuffer.albedo` | `Rgba8UnormSrgb` | 4 | `rgb` albedo linear; `a` AO do material (1,0 sem textura) | `gbuffer.wgsl::shade_gbuffer`/`fs_ground` | `fs_direct` (`rgb`), `fs_ambient` (`rgb` + `a`) |
| 1 | `gbuffer.normalRough` | `Rgba16Float` | 8 | `xyz` normal de mundo; `w` roughness | idem | `fs_direct`, `fs_ambient`, `ao.wgsl`, TAA/GI |
| 2 | `gbuffer.material` | `Rgba8Unorm` | 4 | ver §3 | idem | `fs_direct`, `fs_ambient` |
| 3 | `gbuffer.geomNormal` | `Rg16Float` | 4 | normal facetada octaédrica | idem | `fs_direct` (bias), `shadows-rt`, GI |
| 4 | `gbuffer.velocity` | `Rg16Float` | 4 | velocidade em UV | idem | TAA, denoise de sombra, GI |
| 5 | `gbuffer.ext` | `Rgba8Unorm` | 4 | ver §4 | idem | `fs_direct`, `fs_ambient` |

## 3. `gbuffer.material` (W20d, inalterado)

| canal | conteúdo | escrita (`gbuffer.wgsl`) | leitura (`screen.wgsl`) |
|---|---|---|---|
| `r` | metalness (fator ou canal B do ORM) | `metalness` | `metalness` (F0/difusa) |
| `g` | emissivo R em log1p | `emissive_encode(radiance.r)` | `emissive_decode(material.g)` |
| `b` | emissivo G em log1p | `emissive_encode(radiance.g)` | `emissive_decode(material.b)` |
| `a` | 7 bits altos = emissivo B (log1p); bit 0 = "specular desligado" | `((b_bits << 1) \| specular_off) / 255` | `b` = `(bits >> 1)/127`; specular = `0,5019608` ou `0` |

O specular de produção continua 0,5 (`GBUFFER_SPECULAR_UNORM = 128/255`), agora reconstruído no
`screen.wgsl` a partir do bit 0 — é o mesmo valor que o GBuffer v2 guardava no canal `g`.

## 4. `gbuffer.ext` (W21/W24)

| canal | conteúdo | escrita (`gbuffer.wgsl`) | leitura (`screen.wgsl`) | espelho CPU (`material.rs`) |
|---|---|---|---|---|
| `r` | peso do clearcoat `[0,1]` | `clamp(m.ext.x)` | `ext_clearcoat` | `encode_clearcoat` / `decode_clearcoat` |
| `g` | `√clearcoatRoughness` (`0` com clearcoat desligado) | `select(0, sqrt(clamp(m.ext.y)), coat > 0)` | `ext_clearcoat_roughness` → `(g)²` | `encode_clearcoat_roughness` / `decode_clearcoat_roughness` |
| `b` | subsurface/translucidez `[0,1]` | `clamp(m.ext.z)` | `ext_subsurface` | `encode_subsurface` / `decode_subsurface` |
| `a` | reservado (0) | `0.0` | não lido | — |

Rugosidade em raiz: `0,005` vira `round(√0,005·255) = 18` e volta `(18/255)² = 0,0049827` (erro de
0,35 %); no espaço linear o byte 1 daria `0,0039216` (22 %). O alvo `Rgba8Unorm` quantiza na escrita;
o `textureLoad` devolve `byte/255` exato, então CPU e WGSL concordam nas mesmas fórmulas.

## 5. `MaterialGpu` (storage, 112 B)

| campo | bytes | conteúdo |
|---|---:|---|
| `color` | 16 | `rgb` cor linear; `a` opacidade do fator |
| `params` | 16 | `x` roughness; `y` metalness; `z` specular (0 desliga); `w` normalScale |
| `mapping` | 16 | `x` 1/escala; `y` cos θ; `z` sen θ; `w` UV de malha |
| `offset` | 16 | `xy` offset; `z` limiar do mask |
| `flags` | 16 | `x` mask; `y` normal map; `z` roughness; `w` bits (repeat, metal, AO, emissivo) |
| `emissive` | 16 | `rgb` cor linear do fator; `a` intensidade (W20d) |
| `ext` | 16 | `x` clearcoat; `y` clearcoatRoughness; `z` subsurface; `w` thickness (W21) |

Alinhamento 16 / `std430`; o teste de naga confere 112 B e 7 membros nas duas linguagens.

## 6. Regra de ouro

Sem slots (`metalness`/`ao`/`emissive`), com `clearcoat = 0`, `subsurface = 0` e IBL desligado
(`lighting.z = 0`) o caminho é o do HEAD: `material` tem os mesmos bytes, `ext` é `[0,0,0,0]`, o
`if (ext_on)` não executa e o `fs_ambient` cai no `return` antecipado do reflexo analítico de Karis.
`lighting.w` (noite) só multiplica as luzes artificiais (`1 + lighting.w`), como no HEAD.

## 7. Limites verificados

- 6 alvos de cor ≤ `max_color_attachments` padrão (8); 28 B ≤ `max_color_attachment_bytes_per_sample`
  padrão (32). `gbuffer.depth` continua `Depth32Float` reverse-Z (sem `write_texture`).
- Grupo 1 do `screen` ganhou o binding 7 (`gbuffer.ext`, textura sem filtro); continuam 4 grupos de
  bind e ≤ 16 texturas amostradas por estágio.
- `gbuffer.ext` não é storage texture; nenhum formato fora dos permitidos.

## 8. Testes

- `render-raster/src/material.rs`: 112 B/7 campos; clearcoat 0/0,5/1 ⇒ bytes 0/128/255; √0,005 ⇒ 18;
  decodificação de 18 ⇒ 0,0049827; subsurface 0,5 ⇒ 128; NaN/fora de faixa.
- `render-raster/tests/shader_validate.rs`: `MaterialGpu` 112 B/7 membros; `GBufferOut` com 6
  locations (`ext` na 5); `gbuffer_ext` no grupo 1 binding 7.
- `render-raster/tests/gbuffer_v2.rs`: N·L, material neutro (g/b/a = 0) e `ext = (255, 18, 128, 0)/255`.
- `render-raster/src/gbuffer.rs`: formatos `[4, 8, 4, 4, 4, 4]` = 28 B/px.
