# E6b — céu físico em GPU (tabelas do Bruneton em compute + passe do céu)

**Ficha:** W11d (E6b) · **Data:** 2026-11-23 · **Status:** módulos novos e isolados; **nada ligado no frame graph**
(o coordenador liga depois). Referência: `render-atmosphere` em CPU (E6a + múltiplo E6a2).

## 1. O que existe agora

| Módulo | Conteúdo |
|---|---|
| `render-atmosphere/src/gpu_params.rs` | constantes físicas de `SPEC-ATMOSFERA-V2 §2.1–§2.3` em `f32`, dimensões das tabelas, mapeamentos uv/índice (ida e volta), `SkyUniform` (128 B). |
| `render-atmosphere/src/tables_gpu.rs` | `AtmosTables::build` gera as tabelas em compute (uma vez, custo de boot) e as mantém vivas. |
| `render-atmosphere/src/sky_gpu.rs` | `SkyGpu::new/set_frame/encode`: compute 1×1 da irradiância difusa + oclusão do sol e passe de céu (céu + disco solar + horizonte) independente do grafo. |
| `render-atmosphere/src/shaders/atmos_common.wgsl` | constantes e geometria (densidades, fases, distâncias, uv, grade 4D). |
| `render-atmosphere/src/shaders/atmos_transmittance.wgsl` | `cs_transmittance` — LUT 256×64 (`Rgba16Float`). |
| `render-atmosphere/src/shaders/atmos_scatter.wgsl` | `cs_inscatter` — espalhamento simples 32×16×8 (`μ_s × μ × ν`) na altitude dos olhos. |
| `render-atmosphere/src/shaders/atmos_multiple.wgsl` | `cs_tg`, `cs_order1`, `cs_e1`, `cs_sphere2..4`, `cs_ray2..4`, `cs_e2..4` — múltiplo 4D reduzido. |
| `render-atmosphere/src/shaders/atmos_combine.wgsl` | `cs_skyview` (céu combinado) e `cs_irradiance` (64×16). |
| `render-atmosphere/src/shaders/sky_gpu.wgsl` | `vs_fullscreen` + `fs_sky`: LUT combinada (trilinear manual), disco solar analítico com a transmitância da LUT. |
| `render-atmosphere/src/shaders/sky_sun_occlusion.wgsl` | `cs_sun_occlusion` — 1×1: `rgb` = irradiância difusa (lx), `a` = oclusão atmosférica do sol. |
| `render-atmosphere/tests/sky_gpu.rs` | teste de GPU `#[ignore]`: zênite/horizonte ao meio-dia e no pôr do sol contra a CPU em ΔE2000, e a 1×1 contra a referência. |

Tabelas (formato e dimensão):

| Tabela | Dimensões | Formato | Observação |
|---|---|---|---|
| transmitância | 256×64 | `Rgba16Float` 2D | `T = exp(−∫β_ext ds)`, 256 passos (CPU usa 500). |
| espalhamento simples | 32×16×8 | `Rgba32Float` 2D em camadas | altitude dos olhos (50 m), 400 passos, fase inclusa. |
| múltiplo 4D | 8×12×8×4 | buffer `vec4` | ordens 1..=4 da recorrência do `multiplo.rs`, grade reduzida. |
| irradiância | 64×16 | `Rgba32Float` 2D | direta + indireta da CPU (`irradiance_lut`). |
| céu combinado | 32×16×8 | `Rgba32Float` 2D em camadas | simples + ordens 2..=4 na altitude dos olhos. |

A tabela 4D mora em **storage buffer** (consulta multilinear manual) e as tabelas 3D em **2D array**
(evita depender de storage 3D); `Rgba32Float` é lido por `textureLoad` porque não é filtrável sem a
feature `FLOAT32_FILTERABLE`.

## 2. API (para a ligação)

```rust
let sky = SkyGpu::new(&device, &queue, width, height, wgpu::TextureFormat::Rgba16Float);
sky.set_frame(&queue, &SkyParams::from_settings(settings), inv_view_proj, camera_pos);
sky.encode(&mut encoder, &target_view);      // compute 1×1 + passe de céu no mesmo encoder
// sky.sky_irradiance_view() → textura 1×1 Rgba32Float (rgb difusa, a oclusão)
// sky.tables()             → transmittance/inscatter/irradiance/sky_view + tab4
```

O céu sai em **cd/m² linear**. O `sky-atmosphere` atual do grafo trabalha em ~0–1 e lê
`sky.irradiance` como ambiente: na ligação, ou o passe divide pela escala do Enscape
(`L/30,6`, `SPEC-ATMOSFERA-V2 §1.9`) e a 1×1 vira a irradiância difusa normalizada, ou a exposição
passa a receber o valor físico. A decisão é do coordenador (documentada no diff de ligação).

## 3. Orçamento (1080p, GPU integrada de referência, `SCHEMAS §3.2`)

| Preset | Orçamento da atmosfera | Estimativa do módulo (sem nuvens/névoa) |
|---|---|---|
| `draft` | ≤ 3 ms | passe de céu ≈ 0,4 ms (1 triângulo, 8 `textureLoad` + disco) |
| `medium` | ≤ 5 ms | idem; LUTs no boot |
| `high` | ≤ 6 ms | idem |
| `ultra` | ≤ 6 ms | idem |
| `capture` | ≤ 7 ms (still) | idem; tabelas já prontas |

Boot (uma vez): transmitância (16 384 texels × 256 passos), espalhamento (4 096 × 400), múltiplo
(3 072 nós × 3 ordens, quadratura 8×4) — estimativa de dezenas de ms na RX 580; **medir na janela
de GPU** e registrar no relatório. Nuvens, sombra de nuvem, névoa e IBL pré-filtrada **não** entram
nesta frente (ondas seguintes), então o orçamento folgado dos presets fica para elas.

## 4. Plano de ligação (coordenador)

1. Criar `SkyGpu` no serviço (uma vez por tamanho de tela) e chamar `set_frame` por quadro com
   `SkyParams::from_settings` (a direção do sol já é a mesma da CSM e do GBuffer).
2. No nó `sky-atmosphere`, trocar `self.pipelines.sky` por `sky.encode` no mesmo encoder, mantendo a
   ordem canônica do grafo; o alvo é `targets.sky_color.view` (HDR).
3. Escrever a 1×1 em `targets.sky_irradiance` (deixar de usar `queue.write_texture` com valor fixo);
   decidir a escala (física × `L/30,6`) com o passe de exposição.
4. Rodar o teste `#[ignore]` na janela de GPU e um A/B visual (aprovacão do dono: céu e luz natural).

## 5. Validação

- **CPU (portão):** mapeamentos uv/índice ida e volta, constantes físicas iguais às da referência,
  uniforme do sol vindo de `SkyParams`, `naga` valida os seis módulos WGSL, constantes do WGSL iguais
  a `gpu_params.rs` e `SkyFrame` = 128 B/5 campos.
- **GPU (`#[ignore]`, janela):** ΔE00 ≤ 6 (meio-dia) e ≤ 10 (pôr do sol) entre GPU e CPU ao zênite e
  no horizonte, irradiância difusa 1×1 com 25 % de tolerância (grade 4D reduzida) e oclusão do sol
  igual à janela do terminador.

## 6. Riscos

- Grade 4D reduzida e `f32` (a referência é `f64`): o múltiplo espalhamento pode divergir alguns
  por cento no crepúsculo; o teste de GPU mede e o coordenador decide se aperta a grade.
- Valores físicos (até ~1e5 lx e ~1e4 cd/m²) não cabem na faixa 0–1 do grafo atual; a ligação
  precisa da escala/exposição (item 3 acima).
- `Rgba32Float` não é filtrável sem feature: a interpolação é manual (8 taps/pixel) e determinística.
- Sem adaptador, o teste de GPU é pulado (mesma convenção das outras frentes).
