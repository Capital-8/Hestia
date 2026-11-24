# E9 — luzes pontual e spot no render (módulo isolado)

**Data:** 2026-11-23 · **Ficha:** W12b (E9) · **Estado:** módulos prontos, **não ligados** no frame graph.
**Arquivos:** `crates/render/render-raster/src/lights.rs` (empacotamento), `lights_cpu.rs` (referência),
`src/shaders/lights.wgsl` (matemática), `tests/lights_gpu.rs` (GPU, `#[ignore]`).

## 1. Escopo

Só `point` e `spot` (`CONTRATO-CENA §3.6`, unidades **cd**). `area`, hemisférica e IES ficam para as
fichas seguintes: a luz é **ignorada com aviso**, nunca erro (`light_kind_not_rendered`,
`light_ies_not_rendered`). Luz com NaN/negativo, cone invertido ou sem direção é
`light_invalid_ignored`; acima da capacidade, `lights_limit_reached`.

## 2. Buffer e bind group

`array<GpuLight>` em storage somente leitura, **64 B por luz**, ordenado por `id` de forma estável:

| offset | campo | conteúdo |
|---:|---|---|
| 0 | `pos_range` | `xyz` posição (m, mundo); `w` alcance (m), `0` = derivar |
| 16 | `dir_cone` | `xyz` eixo unitário do spot (`point`: `(0,0,−1)`); `w` `cos(θ_outer/2)` |
| 32 | `color_int` | `rgb` cor linear (EOTF exata); `a` intensidade (cd) |
| 48 | `info` | `x` flags (`1` spot, `2` castShadow); `y` índice da máscara de sombra (`0xFFFF_FFFF` = nenhuma); `z` bits de `cos(θ_inner/2)`; `w` reservado |

Uniform `LightsCount` (16 B): `x` = luzes, `y` = capacidade. O grupo (escolhido pelo coordenador) é
`0` uniform de contagem, `1` storage. Teto do contrato: 4.096 luzes → **256 KiB** (16 B de uniform).
`LightsGpu::upload` reescreve o buffer e a contagem a cada cena/delta.

Ângulos do contrato são a **abertura total** (`LUMINARIA §3` usa `θ/2` no ângulo sólido). Ausentes =
hemisfério (180°), coerente com a conversão `lm → cd` do modelo. `range` ausente = `sqrt(I / 1 lx)`
limitado a 1.000 m (desvio declarado: o Enscape deriva por raio contra a cena; aqui não há BVH).

## 3. Como o `screen.wgsl` chama (ligação futura)

```wgsl
// grupo N: binding 0 = LightsCount, binding 1 = array<GpuLight>
let s = light_incident(world, lights[i]);
if (s.visible) {
    let n_dot_l = max(dot(normal, s.l), 0.0);
    // `s.radiance` é E⊥ (lux, antes do cosseno). O `sun_color` do sol vale E/π:
    let incident = s.radiance * n_dot_l / PI;   // mesmo papel de `sun_color * n_dot_l`
    let shadow = 1.0;                            // F4.3-estendido multiplica aqui
    let e = incident * shadow;
    direct += diffuse * e + e * (PI * spec_brdf); // GGX/Lambert iguais aos do sol
}
```

O `1/π` entra **uma vez** (`incident`); o `π` do especular devolve `E` para o BRDF. Somar em `f32` e
limitar a soma final a `LIGHT_MAX_INCIDENT_LUX` (65.504) antes de gravar no `Rgba16Float`: cada luz já
vem limitada, mas 4.096 somadas ainda estouram o f16.

## 4. Auto-exposição (o que o coordenador confere)

A auto-exposição (F2.6b) mede o histograma `log2(L)` e usa os percentis **40 % / 99,5 %**, alvo 0,18.
Luzes em cd elevam muito a luminância média: 1.000 cd a 2 m dão 250 lx; numa parede branca,
`L = E/π ≈ 79,6` (≈ 8,8 stops acima do alvo). Verificar:

1. Interior **noturno**: EV converge e fica estável; ligar/desligar uma luz não pode oscilar a
   adaptação entre quadros (a retenção é exponencial — conferir 2–3 s de prévia).
2. Interior **diurno**: as luzes devem ser desprezíveis contra o sol; se o EV mudar ao ligá-las, a
   intensidade está alta demais para a cena.
3. **Still**: EV congelado depois da adaptação e nenhum pixel `inf/NaN` no histograma (hotspot perto
   da luz é o caso limite; o clamp por luz e o clamp da soma cobrem).
4. O percentil 99,5 % é sensível a poucos pixels muito claros: luminária emissiva (F6.4) e bloom
   entram depois e podem puxar a exposição — reavaliar no checkpoint noturno.

## 5. Orçamento e sombras por luz

- Custo por luz ≈ 1 `sqrt`, 2 `dot`, cone (1 `dot` + `smoothstep`) e uma divisão; um laço por pixel
  ainda é O(nº de luzes). Até existir o culling 2D do F6.1, ligar com **≤ 64 luzes** por cena de
  teste; acima disso, o passe por tile é pré-requisito.
- Sem sombra nesta ficha. Para o **F4.3-estendido**: `info.x` bit 1 diz `castShadow` e `info.y` é o
  índice sequencial entre as luzes com sombra. Plano: uma máscara `R32Float` (ou `R8`) por luz em
  resolução de tela, 1 layer `Depth32Float` por spot e 6 faces/layer de cube array por point;
  atualização orçada (8 mapas/quadro), 4 taps Poisson com rotação por pixel, normal offset + slope
  bias. `castShadow` de point é opcional (o Enscape o desliga por padrão).
