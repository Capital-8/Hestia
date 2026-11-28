# Entrega G-luminarias — Perfil IES, lâmpada visível e controles de iluminação

## O que já existia

Antes desta frente, o pipeline já contava com:

- Parser LM-63 (`render-core::ies`) com normalização pelo pico, detecção de simetria e reamostragem bilinear;
- Empacotamento em textura `R16Float` `128×64` (`render-raster::ies_lights`), shader `shaders/ies.wgsl` (`ies_profile_factor`) e binding `@group(3) @binding(6)` + `FrameLights::apply_ies` em `frame_lights.rs`;
- Controles por instância `lightOn` / `lightDimmer` (W67), seção **Iluminação** em `apps/web/src/ui/render/panel/LightingSection.tsx` (W68) e placeholder desabilitado `"Arquivo IES (em breve)"` em `ComponentFotometria.tsx`.

O shader ainda não concatenava `ies.wgsl`, não aplicava `ies_profile_factor`, não havia perfis embutidos nem envio de `.ies` pelo usuário, nem geometria/material emissivo visível das lâmpadas ou multiplicadores globais de brilho e halo.

## O que mudou

### 1. Modelo, contrato do fio e parser (`@hestia/model`, `@hestia/plugin-api`, `render-core`)

- **Parser e perfis embutidos (`packages/model/src/iesParser.ts`, `crates/render/render-core/src/ies.rs`)**:
  - Parser LM-63 em TypeScript (`parsearIes`, `interpolarIes`) e 4 perfis arquitetônicos embutidos normalizados em TS e Rust: `downlight_aberto` (`downlight_open`), `spot_fechado` (`spot_narrow`), `wall_washer` (`wall_washer`) e `difuso` (`diffuse`).
- **Campos fotométricos aditivos (`packages/model/src/fonteDeLuz.ts`, `luzParaCena.ts`, `apps/web/src/plugins/sceneExport.ts`)**:
  - `perfil` (`iesProfile`), `iesTexto` (`iesData`), `lampadaVisivel` (`visibleLamp`), `lampRadius` e `corDifusor` (`diffuserColor`), respeitando `lightOn` e `lightDimmer` da W67.
  - Emissão automática de variante emissiva opaca para grupos de difusor (`comp_vidro_incolor` / `mat_vidro_incolor`, ou `comp_branco`/`mat_eletro` na fita LED) quando `visibleLamp` está ativo e aceso.
- **Settings gerais (`renderSettings.ts`, `render-core/src/settings.rs`)**:
  - Campos aditivos opcionais `lighting.lampBrightness` (`0..4`, padrão `1`) e `lighting.lampHalo` (`0..2`, padrão `1`), preservando o `settingsHash` e o JSON canônico legado quando ausentes.

### 2. Renderizador Rust/wgpu (`render-raster`, `render-post`, `render-service`)

- **IES nos shaders (`pipeline.rs`, `alpha.rs`, `planar.rs`, `screen.wgsl`, `alpha.wgsl`, `planar.wgsl`, `lights.wgsl`)**:
  - Concatenação de `ies.wgsl`, declaração de `@group(3) @binding(6) var ies_profiles` e aplicação de `ies_profile_factor` em luzes pontuais/spot e de área (transparente, planar e opaco direto), mantendo `spot_factor` nos spots para suavização suave de borda e recorte de raios consistente com `rt_light_shadow.wgsl`.
- **Resolução e cache IES (`ies_loader.rs`, `frame_lights.rs`, `frame_graph.rs`)**:
  - Precedência `iesData` → arquivo relativo seguro `ies` → `iesProfile`, com upload para GPU apenas quando a chave do conjunto de perfis muda.
- **Lâmpadas visíveis emissivas (`lamp_mesh.rs`, `ground.rs`, `material.rs`)**:
  - Geometria sintética de calota/esfera/painel agrupada por material e cacheada em `FrameGraph` (`visible_lamps_cache_key`), excluída do passe de sombras (`ground::casts_shadow`) para não gerar auto-oclusão, participando de bloom e reflexos SSR/planares.
  - Escala global `lamp_brightness` em `MaterialUploadConfig.emissive_scale` e `lamp_halo` em `RenderSettings::effective_bloom` (`BloomPlan`, `ToneParams`, `passes_de_pos`), garantindo igualdade entre prévia e captura still.

### 3. Interface e i18n (`apps/web/src/ui`, `editor/i18n`)

- **Painel Fotometria (`componentFotometria.ts`, `ComponentFotometria.tsx`)**: seletor de perfil de luz (padrão, 4 perfis embutidos ou `.ies`), importação/remoção de arquivo `.ies` validado em CPU, alternador **Lâmpada visível com brilho** e seletor **Cor do difusor** com desfazer por transação.
- **Aba Iluminação (`LightingSection.tsx`, `projectSettings.ts`)**: controles **Brilho das lâmpadas visíveis** (`0–4×`) e **Halo das lâmpadas** (`0–2×`), integrados à contagem de alterações e ao reset da seção.
- **Traduzido em 7 idiomas** (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`) em `moveis.ts` e `render.ts`.

## Medidas de desempenho (1280×720, AMD Radeon RX 580 2048SP)

### `orcamento` (`REF-praca-v1`) — antes × depois

| Variante | Antes (mediana / p95 ms) | Depois (mediana / p95 ms) |
|---|---:|---:|
| `base (padrão)` | 8,54 / 9,07 | 7,33 / 8,13 |
| `preset: draft` | 9,24 / 9,70 | 9,75 / 10,50 |
| `preset: balanced` | 14,94 / 15,92 | 15,40 / 16,14 |
| `preset: high` | 24,28 / 25,82 | 25,16 / 26,42 |

### Custo com IES + lâmpadas visíveis ativas (`v3-cena2` × `cena2-ativas`, 15 luminárias @ 1280×720)

- `v3-cena2` base (GPU pré-aquecida): mediana `25,668 ms` (`p95 26,353 ms`, `34` draws)
- `+Lâmpada visível apenas`: mediana `25,546 ms` (`delta -0,190 ms`, agrupada em `+2` draws cacheados)
- `+IES apenas`: mediana `25,756 ms` (`delta +0,004 ms`)
- `+IES + Lâmpada visível + Brilho/Halo`: mediana `26,188 ms` (`p95 26,785 ms`, **`delta +0,520 ms`**, dentro do teto `≤ 1,0 ms`)

## Imagens de comparação (`cena_still`)

- Antes (cenas padrão intactas):
  - `~/hestia-tools/gemini/g-luminarias/antes/v3-cena2-previa.png` (`lum=167.8/255`)
  - `~/hestia-tools/gemini/g-luminarias/antes/v3-cena2-captura.png` (`lum=169.0/255`, `ev=-1.892`)
  - `~/hestia-tools/gemini/g-luminarias/antes/v3i-cena1-previa.png` (`lum=96.9/255`)
  - `~/hestia-tools/gemini/g-luminarias/antes/v3i-cena1-captura.png` (`lum=96.7/255`, `ev=-4.0`)
- Depois (cenas padrão — saída idêntica ao baseline):
  - `~/hestia-tools/gemini/g-luminarias/depois/v3-cena2/previa.png` (`lum=167.8/255`)
  - `~/hestia-tools/gemini/g-luminarias/depois/v3-cena2/captura.png` (`lum=169.0/255`, `ev=-1.892`)
  - `~/hestia-tools/gemini/g-luminarias/depois/v3i-cena1/previa.png` (`lum=96.9/255`)
  - `~/hestia-tools/gemini/g-luminarias/depois/v3i-cena1/captura.png` (`lum=96.7/255`, `ev=-4.0`)
- Depois (cena ativa `cena2-ativas` com perfis IES, lâmpadas visíveis e brilho/halo 1,4×/1,15×):
  - `~/hestia-tools/gemini/g-luminarias/depois/v3-cena2-ativas/previa.png` (`lum=165.7/255`)
  - `~/hestia-tools/gemini/g-luminarias/depois/v3-cena2-ativas/captura.png` (`lum=167.4/255`, `ev=-2.253`)
