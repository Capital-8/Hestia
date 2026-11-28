# G-upscale — Upscaler Temporal em Movimento + Promoção de Sombreamento

Relatório técnico da implementação da frente **G-upscale** na branch `render/g-upscale` (empilhada sobre `render/g-repouso-2`).

## 1. Arquitetura Implementada

1. **Reconstrução temporal estilo FSR 2 no nó `taa` (`crates/render/render-post`)**:
   - `TaaParams` (`crates/render/render-post/src/params.rs`, 144 B) passou a transportar `src_size` (resolução interna de renderização) e `upscale` (`[ativo, nitidez_rcas, jitter_x_px, jitter_y_px]`), além de `with_upscale(...)`. Quando `render == display` (`100 %`, repouso em estágios 1–4 ou captura still), executa exatamente o caminho 1:1 anterior.
   - `crates/render/render-post/src/shaders/taa.wgsl` executa, quando `upscale.x > 0.5`:
     - busca em cruz 5-taps (`+`) na resolução interna com detecção da menor profundidade em reverse-Z para **dilatação de velocidade** (mantendo silhuetas e bordas finas sem rastro);
     - ponderação radial sub-pixel ajustada ao deslocamento de jitter Halton;
     - **rejeição suave por desoclusão** (`disocclusion_confidence`) comparando o intervalo de profundidade atual com a profundidade reprojetada em `history.a`;
     - clamp de variância em YCoCg sobre a vizinhança com Catmull-Rom 5-taps para pixels parados e bilinear por hardware durante movimento rápido (`motion_px > 0.75`).
   - **Nitidez leve anti-ringing (`RCAS`) fora do histórico**: `ToneParams::with_rcas` (`dither.y`, mantendo 48 B) habilita contraste adaptativo clampado a `[valley, peak]` diretamente em `crates/render/render-post/src/shaders/tonemap.wgsl` somente quando `render < display` e fora do repouso. Como `history` nunca recebe pós-nitidez, não há retroalimentação/cintilação.
   - Espelho em CPU e testes unitários em `crates/render/render-post/src/upscale_cpu.rs` (`scaled_dimensions`, `closest_depth_offset`, `disocclusion_weight`, `lanczos_sample_weight`, `upscale_blend_alpha`, `rcas_sharpen_rgb`).

2. **Separação de resoluções `(render, display)` e promoção de qualidade (`crates/render/render-service`, `crates/render/render-raster`)**:
   - `FrameTargets::new_with_display` (`render-raster/src/gbuffer.rs`) aloca o GBuffer, profundidade, `sky.color` e `hdr` na resolução interna `(width, height)` e `ldr` na resolução de exibição `(display_width, display_height)`.
   - `FrameGraph` (`frame_graph.rs`) expõe `resize_with_render_scale` e `set_render_scale`: trocar apenas a escala interna reaproveita os históricos do TAA na resolução de exibição, preserva nuvens, IBL, DDGI e auto-exposição, e mantém `Exposure` operando em `render_size` enquanto `Bloom` em movimento também aproveita `render_size` (upscaled bilinearmente no `tonemap`).
   - `PreviewRenderer` (`preview_render.rs`) publica o canvas sempre em 100 % nativo (`self.base`) e controla a escala interna via `quality.movingRenderScale` (padrão `67 %`) em movimento quando `temporalAA` está ativo e `preview != draft`, voltando exatamente para `100 %` ao entrar no repouso.
   - `plan_para_upscale_em_movimento` (`repouso.rs`) promove em movimento com upscale: PCSS `8 → 12` taps de filtro espiral e GTAO `8 → 10` direções, sem sobrecarregar estágios fixos por mundo.

3. **Contrato do fio, Painel Render › Qualidade e i18n em 7 idiomas**:
   - Campo aditivo opcional `quality.movingRenderScale` (`50..=100`, padrão `67`), omitido no fio quando igual ao padrão `67 %` para preservar o `settingsHash` legado, e classificado como `SettingsClass::Uniforme` em `settings_class.rs`.
   - Controle numérico/deslizador `"Resolução de render em movimento"` em `apps/web/src/ui/render/panel/QualitySection.tsx` com suporte ao reset da seção (`RenderPanel.tsx`) e traduções em `pt`, `en`, `es`, `de`, `fr`, `it`, `pl` (`apps/web/src/editor/i18n/areas/render.ts`).

## 2. Resultados em GPU Real (AMD Radeon RX 580 2048SP, Vulkan)

Medições obtidas com `examples/upscale_bench.rs` em prévia contínua orbitando (`60` quadros após `60` quadros de aquecimento):

| Cena | Resolução | Modo | Mediana sync / pipe (ms) | FPS (sync / pipe) | p95 sync (ms) |
|---|---|---|---:|---:|---:|
| `v3-cena1` (dia) | `1280×720` | Antes `50 %` (`640×360` saída) | 11.72 / 5.90 | 85.3 / 169.4 | 13.04 |
| `v3-cena1` (dia) | `1280×720` | Antes `100 %` nativo | 18.81 / 20.23 | 53.2 / 49.4 | 21.99 |
| `v3-cena1` (dia) | `1280×720` | **Depois `67 %` + upscale (`nivel=0`, `858×482 → 720p`)** | **13.48 / 14.81** | **74.2 / 67.5** | **15.59** |
| `v3-cena1` (dia) | `1920×1080` | Antes `100 %` nativo | 46.94 / 37.99 | 21.3 / 26.3 | 49.00 |
| `v3-cena1` (dia) | `1920×1080` | **Depois `67 %` × W60 (`960×540 → 1080p`)** | **15.74 / 17.13** | **63.5 / 58.4** | **17.30** |
| `v3-cena2` (noite) | `1280×720` | Antes `50 %` (`640×360` saída) | 14.77 / 7.56 | 67.7 / 132.3 | 16.27 |
| `v3-cena2` (noite) | `1280×720` | Antes `100 %` nativo | 22.74 / 24.88 | 44.0 / 40.2 | 23.93 |
| `v3-cena2` (noite) | `1280×720` | **Depois `67 %` + upscale (`nivel=0`, `858×482 → 720p`)** | **13.20 / 14.34** | **75.8 / 69.7** | **14.57** |
| `v3-cena2` (noite) | `1920×1080` | Antes `100 %` nativo | 57.25 / 48.88 | 17.5 / 20.5 | 59.34 |
| `v3-cena2` (noite) | `1920×1080` | **Depois `67 %` × W60 (`960×540 → 1080p`)** | **16.67 / 18.33** | **60.0 / 54.5** | **17.73** |

Comparação complementar em `examples/orcamento` (`REF-praca-v1` @ `1280×720`): `base (padrão)` = `8.73 ms`, `preset: balanced` = `15.01 ms`, `preset: high` = `23.64 ms`. Imagens comparativas salvas em `~/hestia-tools/gemini/g-upscale/{antes,depois}/`.
