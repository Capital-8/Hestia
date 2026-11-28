# G-sombras: Sombras suaves estilo Enscape (sol CSM/PCSS + spot/pontuais)

Branch: `render/g-sombras` (criada sobre `render/w9-integra`).

## O que mudou

### 1. Sol (CSM + PCSS com contact hardening real)
- **`crates/render/render-raster/src/params.rs`**: adicionadas as constantes `SHADOW_PENUMBRA_MIN_TEXELS` (`0.25`), `SHADOW_CONTACT_FAST_TEXELS` (`0.35`), `SHADOW_BLOCKER_DIST_WEIGHT` (`3.0`), `SHADOW_PCSS_CAPTURE_BLOCKER_TAPS` (`16`), `SHADOW_PCSS_CAPTURE_FILTER_TAPS` (`24`) e `SHADOW_PCSS_MAX_FILTER_TAPS` (`32`).
- **`crates/render/render-raster/src/shaders/screen.wgsl` (`cascade_visibility`, `sun_visibility`, `shadow_pixel_rotation`)**:
  - Busca de bloqueadores ponderada radialmente por `1 / (1 + k·u²)` (`SHADOW_BLOCKER_DIST_WEIGHT`), dando prioridade a oclusores próximos ao receptor.
  - Remoção do piso artificial de 1 texel na penumbra (agora limitada a `[SHADOW_PENUMBRA_MIN_TEXELS, SHADOW_PENUMBRA_MAX_TEXELS]`), permitindo contato nítido na base dos móveis e transição contínua conforme `(d_receptor - d_bloqueador)` cresce.
  - Caminho rápido de contato (`penumbra_texels <= SHADOW_CONTACT_FAST_TEXELS` usa 1 leitura bilinear) e early-out de umbra profunda, evitando explosão de amostras no filtro em espiral (`<= 16` na prévia `balanced`/`high`, até `32` na captura still).
  - Rotação angular temporal na espiral de Vogel usando fase pela razão áurea (`frame.sun_dir.w`) + TAA, reduzindo cintilação e ruído espacial.
  - Correções de acne e peter-panning da W63 preservadas integralmente (`shadow.wgsl::fs_shadow`, `geom_facing`, `shadow_plane_gap`).
- **`crates/render/render-raster/src/shadow_pcss_cpu.rs`**: módulo puro com `sun_angular_tan`, `blocker_tap_weight`, `pcss_penumbra_m`, `pcss_penumbra_texels`, `pcss_blocker_steps`, `pcss_filter_steps`, `temporal_rotation_rad` e 5 testes unitários de CPU.

### 2. Luzes spot e pontuais (`castShadow`)
- **`crates/render/render-raster/src/frame_lights.rs`**: seleção das camadas de sombra (`RT_LIGHT_SHADOW_MAX = 8`) passou a priorizar luzes cujo volume/cone intercepta o frustum da câmera (`light_intersects_frustum`, `select_shadow_lights_ranked`, `upload_in_frustum`), com ordenação secundária por `I / d²`.
- **`crates/render/render-raster/src/rt/rt_light_shadow.wgsl`**:
  - Early-out por alcance e cone externo do spot antes da travessia BVH, mantendo o gate geométrico W63 e o offset por inclinação limitado (W25b).
  - Amostragem estratificada sobre o disco emissor de raio `RT_LIGHT_SHADOW_PENUMBRA_RADIUS_M` (`0.08 m`) com jitter temporal IGN + sequência R2 via `ray.z`, usando `RT_LIGHT_SHADOW_PREVIEW_SAMPLES` (`2` na prévia `balanced`/`high`) e `RT_LIGHT_SHADOW_CAPTURE_SAMPLES` (`8` na captura still).
- **`crates/render/render-raster/src/shaders/screen.wgsl` (`light_shadow_visibility`)**: filtro bilateral 3×3 (edge-preserving por distância ao plano e normal, com early-out quando os cantos coincidem) na prévia, desligado (`0`) na captura still.
- **`crates/render/render-raster/src/light_shadow_cpu.rs`**: funções puras e testes para `light_shadow_samples_for`, `light_shadow_filter_radius`, `effective_emitter_radius_m`, `light_penumbra_width_m`, `light_pixel_culled` e `bilateral_shadow_weight`.
- **`crates/render/render-service/src/frame_graph.rs`**: ligação da fase temporal (`sun_dir.w` / `ray.z`), escala de amostras do PCSS na captura still, seleção `upload_in_frustum` e `set_shadow_layers_with_filter`.

## Medições de tempo (`orcamento` @ 1280×720, AMD Radeon RX 580 2048SP)

Mediana de 120 quadros após 120 de aquecimento em `REF-praca-v1.json`:

| Variante | Antes (ms) | Depois (ms) | Delta (ms) |
|---|---:|---:|---:|
| `base (padrão)` | 9.85 | 9.73 | -0.12 |
| `cumulativa: +2 pontuais com sombra` | 16.72 | 16.62 | -0.10 |
| `isolada: +2 pontuais com sombra` | 17.15 | 16.89 | -0.26 |
| `preset: balanced` | 16.04 | 15.81 | -0.23 |
| `preset: high` | 25.80 | 25.05 | -0.75 |

Custo líquido de `+2 pontuais com sombra` em `balanced`: `16.89 - 15.81 = +1.08 ms` (orçamento: `<= 1.5 ms`).

## Validação e imagens

Comandos validados após a última edição em `crates/render` (`CARGO_TARGET_DIR=$HOME/.cache/hestia-target-g-sombras`):
- `cargo fmt --all` — OK
- `cargo clippy --all-targets -- -D warnings` — OK
- `cargo test -p render-raster -p render-service --lib` — OK (278/278 em `render-raster`, incluindo os 5 testes W63 de `shadow_receiver_cpu` e todos os testes de CPU adicionados; todos os testes de `render-service --lib`)
- `cargo test -p render-raster --test shader_validate --test light_shadow_naga` — OK
- `node scripts/check-render-contracts.mjs --strict && node scripts/check-render-boundaries.mjs` — OK

Caminhos das imagens (antes e depois em `cena_still`):
- Antes:
  - `~/hestia-tools/g-sombras/antes/v3-cena2-previa.png`
  - `~/hestia-tools/g-sombras/antes/v3-cena2-captura.png`
  - `~/hestia-tools/g-sombras/antes/v3i-cena1-previa.png`
  - `~/hestia-tools/g-sombras/antes/v3i-cena1-captura.png`
- Depois:
  - `~/hestia-tools/g-sombras/depois/v3-cena2-previa.png`
  - `~/hestia-tools/g-sombras/depois/v3-cena2-captura.png`
  - `~/hestia-tools/g-sombras/depois/v3i-cena1-previa.png`
  - `~/hestia-tools/g-sombras/depois/v3i-cena1-captura.png`
- Saídas nas pastas das cenas:
  - `~/hestia-tools/banco/lum/v3-cena2/previa.png`
  - `~/hestia-tools/banco/lum/v3-cena2/captura.png`
  - `~/hestia-tools/banco/lum/v3i-cena1/previa.png`
  - `~/hestia-tools/banco/lum/v3i-cena1/captura.png`
