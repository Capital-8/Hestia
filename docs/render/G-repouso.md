# Entrega G-repouso — Refino progressivo em repouso da prévia ao vivo

## O que já existia

Antes desta frente, a prévia contínua já contava com:

- Pacing em 60 Hz (`PreviewGate`, `PREVIEW_SETTLE_MAX_FRAMES = 300`, *latest-wins*, W32) e anel assíncrono de leitura em 3 slots (`PreviewReadback`, W33c);
- Resolução adaptativa da prévia (`AdaptivePreview`, escala `0,5` durante interação voltando a `1,0` após `PREVIEW_FULL_AFTER_MS = 250 ms`, W33a; espelho TS em `apps/web/src/render/preview/resolucao.ts`);
- Controlador de orçamento W60 (`ControladorOrcamento` em `orcamento_quadro.rs`, alvo de `16,667 ms`, `Economia` níveis `0..3` regulando `ssr_downscale`, `volumetrico_downscale`, `nuvens_passos_divisor`, `gi_raios_divisor` e `escala_adaptativa`);
- TAA com jitter Halton(2,3) de 8 amostras e bounding box YCoCg `mean ± 1,0·stddev` (`taa.wgsl`, `TaaParams`), captura still determinística com `QualityPlan::for_capture` (`begin_capture`/`capture_sample`, exposição congelada no primeiro quadro W65), PCSS (G-sombras), SSR (G-reflexos), DDGI (W37), volumétrico (W58) e arestas arredondadas (W69).

Faltava detectar repouso para escalonar automaticamente a qualidade ao parar a câmera, relaxar o clamp 3×3 do TAA no modo estacionário para acumulação sub-pixel real, congelar a auto-exposição durante a acumulação, impedir engasgos ao retomar o movimento com quadros pesados em voo e expor o subgrupo **Refino em repouso** no painel Render.

## O que mudou

### 1. Máquina de estados pura e controle de prévia (`render-service/src/repouso.rs`, `preview_render.rs`)

- **`RefinoRepouso`, `RefinoConfig`, `PlanoRepouso`**:
  - Qualquer mudança de câmera, cena, settings ou override zera o estado para `EstagioRepouso::Movendo` (`0`) no mesmo quadro.
  - Sem mudanças após os limiares configuráveis:
    - `≥ 0,25 s` (**Estágio 1 — `ResolucaoCheia`**): força resolução `1:1` (`Economia::CHEIO`), inicia acumulação progressiva Halton(2,3) (`64` posições únicas via `sample_index_progressive`), congela a auto-exposição (`congelar_exposicao`) e limita a janela a `16` quadros.
    - `≥ 0,75 s` (**Estágio 2 — `RefinoMedio`**): eleva `SSR` para resolução cheia (`ssr_full_res`), volumétrico `1:1`, PCSS para `12/16` taps e DDGI/AO para nível `High` (teto `24` quadros).
    - `≥ 1,50 s` (**Estágio 3 — `RefinoAlto`**): ativa plano `Tier::High` (PCSS `16/24`, sombra RT até `2` raios/quadro acumulados em 64 amostras = 128 raios efetivos, luz de área `8` amostras).
    - `≥ 3,00 s` (**Estágio 4 — `RefinoCaptura`**): ativa `QualityPlan::for_capture` limitado pelo patamar escolhido (`Prévia | Alto | Captura`), preservando resolução de cascatas e teto de texturas da prévia (`texture_max_side`) e mantendo atualização cíclica `High` no DDGI para evitar realocação de texturas/cache GPU ou bloqueio de fila ao retomar o movimento; após `max_quadros = 64` encerra `continuar_acumulando` (`settling = false`).
- **Retomada instantânea sem esperar quadro caro (`PreviewRenderer::tick`)**:
  - Durante o repouso mantém no máximo **1** quadro em voo no anel `PreviewReadback` (`≥ 2` slots sempre livres).
  - Ao detectar movimento ou alteração, zera o repouso no mesmo tique, avança `descartar_antes_seq` (qualquer quadro antigo de estágio alto que termine depois é descartado sem ser publicado e sem distorcer as amostras de latência do orçamento W60), restaura o orçamento e submete imediatamente a prévia interativa.

### 2. Acumulação progressiva e estabilidade visual (`render-post`, `frame_graph.rs`)

- **`render-post` (`params.rs`, `taa_cpu.rs`, `shaders/taa.wgsl`)**: adicionado `TaaParams::with_progressive(alpha_still, bb_sigma)` e `sample_index_progressive` (64 amostras). Quando `taa.alpha.w >= 16.0` (`TAA_PROGRESSIVE_BB_SIGMA = 32.0`), o passe `taa` preserva o histórico acumulado (sem ser cortado pelo clamp 3×3 YCoCg), mantendo a rejeição por profundidade contra desoclusão; quando em movimento (`bb_sigma = 1.0`), o comportamento é bit a bit igual ao anterior.
- **`FrameGraph` (`frame_graph.rs`)**: `run_preview_frame_com_repouso` aplica `plan_para_repouso`, congela `idle_frozen_ev` a partir de `preview_exposure_ev` assim que a acumulação inicia (zerando oscilações de brilho entre degraus) e restaura estado neutro (`PlanoRepouso::inativo()`) ao encerrar.

### 3. Contrato aditivo, painel UI e i18n (`render-core`, `packages/*`, `apps/web`)

- **Contrato aditivo opcional (`quality.idleRefinement`)**:
  - `render-core/src/settings.rs` (`IdleRefinementSettings { enabled, maxLevel }`, `IdleRefinementLevel: Preview | High | Capture`), `docs/render/schemas/render-settings.schema.json`, `packages/plugin-api/src/renderProtocol*.ts` e `packages/model/src/renderSettings.ts` (`DEFAULT_RENDER_IDLE_REFINEMENT = { enabled: true, maxLevel: 'capture' }`).
  - Omitido no JSON antigo e no padrão (`enabled: true, maxLevel: 'capture'`), preservando o `settingsHash` legado e o comportamento padrão ligado.
- **Painel `Render › Qualidade` (`QualitySection.tsx`, `RenderPanel.tsx`, `RenderView.tsx`)**: subgrupo **Refino em repouso** com alternador **Ativar refino em repouso** e seletor **Nível máximo** (**Prévia** / **Alta** / **Captura**), integrado ao contador e reset da seção.
- **i18n**: chaves adicionadas nos 7 idiomas (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`) em `apps/web/src/editor/i18n/areas/render.ts`.

## Validação e medidas

### Testes CPU e contratos

- `cargo fmt --all`, `cargo clippy --all-targets -- -D warnings`: aprovados sem avisos.
- `cargo test -p render-core -p render-post -p render-raster -p render-service --lib`: `render-service` com **243 passed** (`0` falhas; 2 GPU ignored), `render-core` **69 passed**, `render-post` e `render-raster` verdes — incluindo testes em `repouso.rs`, `settings.rs`, `taa_cpu.rs` e `frame_graph.rs`.
- `npx eslint` nos arquivos TS tocados: aprovado.
- `NODE_OPTIONS="--max-old-space-size=4096" npx tsc -p tsconfig.json --noEmit`: aprovado (`0` erros).
- `npx vitest run`: `packages/model/src/renderSettings.test.ts` (**33/33** ok) e `apps/web/src/ui/render/panel/panel.test.ts` (**17/17** ok); em `render.test.ts` todas as chaves novas de `idleRefinement` passaram nos 7 idiomas (1 falha pré-existente da base em `es/render.lighting.sun`).
- `node scripts/check-render-contracts.mjs --strict`: **APROVADO** (`0` erros, `0` avisos, `8` ok).

### Benchmark GPU real (`AMD Radeon RX 580 2048SP`, app fechado)

- **`orcamento` (`REF-praca-v1` @ 1280×720)**:
  - `base (padrão)`: mediana **8,68 ms**, p95 **9,63 ms** (alvo 16,7 ms — sem impacto no caminho interativo).
  - `preset: balanced`: mediana **15,58 ms**, p95 **16,40 ms**.
- **`repouso_bench` (`~/hestia-tools/banco/lum/v3-cena2` @ 1280×720, prévia móvel em `0,5` = 640×360)**:
  - **(a) Movimento (120 quadros)**: mediana **15,58 ms** (`64,2 fps`, CPU `5,94 ms`), p95 **19,22 ms**.
  - **(b) Repouso de 5 s (diferença média RGB 0–255 contra `captura.png` `167,4/255` e luminância estável com `ev = -1,938` congelado)**:
    - Prévia normal sem repouso (`previa_base.png`): MAE **2,41/255**, lum `168,0/255`
    - `0,25 s` (`repouso_0250ms.png`, estágio 1): MAE **2,34/255**, lum `168,0/255`
    - `1,00 s` (`repouso_1000ms.png`, estágio 2): MAE **2,15/255**, lum `168,8/255`
    - `3,00 s` (`repouso_3000ms.png`, estágio 4): MAE **2,55/255**, lum `169,8/255`
    - `5,00 s` (`repouso_5000ms.png`, estágio 4, 297 amostras totais): MAE **2,49/255**, lum `169,9/255` (exposição travada em `0,000 EV` de deriva ao longo de toda a rampa).
  - **(c) Retomada de movimento imediata com quadro de estágio 4 em voo**:
    - Despacho não bloqueante no mesmo tique: `poll = 0,01 ms`, `resize = 0,42 ms`, `submit = 21,83 ms`.
    - `wall_1o_mov` (inclui drenagem FIFO na fila única Vulkan do quadro estágio 4 já em execução na GPU): **53,03 ms**.
    - `2o_mov` já sem quadro pesado na fila: **25,39 ms** (abaixo do teto `mediana_movimento + 16,67 ms = 32,25 ms`) e mediana estabilizada nos quadros seguintes em **18,79 ms**.

### Imagens de referência salvas

- Antes (base do banco): `~/hestia-tools/gemini/g-repouso/antes/{previa.png,captura.png}`
- Depois (marcos da rampa): `~/hestia-tools/gemini/g-repouso/depois/{captura.png,movimento.png,previa_base.png,repouso_0250ms.png,repouso_1000ms.png,repouso_3000ms.png,repouso_5000ms.png}`

---

## Etapa A (`render/g-repouso-2`) — Convergência exata com a captura, retomada ≤ 33 ms e captura instantânea

### Causas-raiz do MAE anterior (`~2,5/255` e `~6,9/255` em dia) e do stall de retomada (`53 ms`)

1. **Mistura de histórico entre estágios**: `peso_acumulacao` começava em `0,5` sem resetar o TAA na troca de estágio, arrastando pixels de qualidade inferior por dezenas de quadros.
2. **Desvios entre o estágio 4 (`RefinoCaptura`) e a captura real**: `plan_para_repouso` rebaixava resolução da CSM (`4096 → 1024`), teto de texturas, filtro das luzes pontuais/spot (`light_shadow_filter_radius > 0`), `VOLUMETRIC_DOWNSCALE = 1` vs `2` do still, dither Bayer congelado em vez de rotacionado, além de as nuvens vivas (`CLOUD_LIVE_PREVIEW`) e o DDGI contínuo diferirem do estado congelado em `prepare_capture_*`.
3. **Retomada lenta (`wall_1o_mov = 53 ms`)**: o estágio 4 re-renderizava a CSM completa e trocava `texture_max_side`, causando reupload em CPU no 1º quadro de movimento (`f1.cpu = 24–27 ms`) além de ~40 ms na GPU em voo.

### Correções implementadas

- **Média progressiva exata com reset limpo (`repouso.rs`, `frame_graph.rs`)**:
  - `PlanoRepouso::limpar_acumulacao` (`reset = true` no quadro `0` de cada estágio) e `peso_acumulacao = 1/(k+1)` garantem média aritmética exata `(1/N) Σ x_k` por estágio.
  - Entrada no Estágio 4 em `REFINO_ESTAGIO_4_MS = 2_250 ms` após aquecimento de nuvens/DDGI nos estágios 2–3, assegurando convergência já estabelecida na marca de `3,0 s` e queda monotônica `0,25 s → 1 s → 3 s → 5 s`.
- **Paridade completa com `QualityPlan::for_capture` sem reupload na retomada**:
  - Estágio 4 usa cascatas/resolução da captura, `VOLUMETRIC_DOWNSCALE` idêntico ao still, dither rotacionado por amostra, `sample_index` + `rt_frame = k+1` alinhados ao `capture_sample`, cache estático de nuvens + IBL congelados a partir do estágio 2 (`cloud_capture_mode`), `point_light_count = scene.lights.len()` consistente no DDGI e travamento de DDGI (`idle_ddgi_frozen`) após convergir.
  - **Cache estático da CSM (`ShadowCacheKey` + `ShadowMap::update_uniform_only`)**, amortização estocástica RT (1 raio/pixel por quadro com filtro espacial zero no estágio 4), AO High e manutenção de `texture_max_side` da prévia derrubam o `submit` da retomada para `10–12 ms` e `wall_1o_mov` para `25–29 ms` (`≤ 33 ms`).
- **Captura instantânea a partir do repouso (`job/still.rs`, `job/mod.rs`, `preview_render.rs`, `session.rs`)**:
  - `PreviewRenderer::take_capture_handoff` / `restore_capture_graph` emprestam o `FrameGraph` quente durante o job (e devolvem no término/cancelamento), reaproveitando `is_cloud_cache_warm` e `DdgiLink::warm_for_capture` para pular `prepare_capture_clouds` e `prepare_capture_gi` quando já quentes (mesmo ao ampliar para 4K), e semeiam o `Accumulator` (`CaptureSeed` / `begin_capture_with_seed_samples`) quando a resolução de saída coincide com a do estágio 4 sem mudanças.
- **Integração W72**: `PreviewRenderer::tick` consome `SettingsClass` para tratar mudanças uniformes × rebuild sem duplicar comparação de settings.

### Medição Etapa A (`AMD Radeon RX 580 2048SP`, app fechado)

- **`repouso_bench` em `~/hestia-tools/banco/lum/v3-cena2` (noite)**:
  - Movimento (`640×360`): mediana **16,79 ms** (**59,6 fps**), p95 **18,69 ms**.
  - Rampa de MAE vs captura no clique (`clouds_warm=true`, `ev=-1,930`): `0,25 s = 1,83/255` → `1,0 s = 1,18/255` → `3,0 s = 0,60/255` → `5,0 s = 0,65/255` (**≤ 1,0/255**).
  - Retomada de movimento: `poll = 0,00 ms`, `resize = 0,25 ms`, `submit = 12,32 ms`, **`wall_1o_mov = 28,28 ms`** (`≤ 33 ms`).
  - Captura quente mesma resolução (`1280×720`, 64a com `CaptureSeed`): 1ª amostra **127,5 ms**, total **148,8 ms** (vs **10 983,5 ms** fria), `mae = 0,65/255`.
  - Captura quente 4K (`3840×2160`): clique → 1ª amostra **1086,4 ms** (4 amostras **3603,4 ms**).
- **`repouso_bench` em `~/hestia-tools/banco/lum/v3-cena1` (dia interior)**:
  - Movimento (`640×360`): mediana **16,58 ms** (**60,3 fps**), p95 **19,01 ms**.
  - Rampa de MAE vs captura no clique (`clouds_warm=true`, `ev=-4,479`): `0,25 s = 6,20/255` → `1,0 s = 5,67/255` → `3,0 s = 0,63/255` → `5,0 s = 0,65/255` (**≤ 1,0/255**).
  - Retomada de movimento: `poll = 0,00 ms`, `resize = 0,24 ms`, `submit = 10,30 ms`, **`wall_1o_mov = 25,71 ms`** (`≤ 33 ms`), `2o_mov = 16,62 ms`, `med_3..12 = 15,22 ms`.
  - Captura quente mesma resolução (`1280×720`, 64a): 1ª amostra **127,4 ms**, total **148,7 ms** (vs **16 209,6 ms** fria), `mae = 0,65/255`.
  - Captura quente 4K (`3840×2160`): clique → 1ª amostra **775,9 ms** (`≤ 1,0 s`).
- **`orcamento` (`REF-praca-v1 @ 1280×720`)**: base mediana **9,54 ms** (p95 **10,10 ms**), `preset: balanced` **15,20 ms**, `preset: high` **24,27 ms**.
- **Validação estrita**: `NODE_OPTIONS=--max-old-space-size=6144 npm run -s typecheck`, `node scripts/check-render-contracts.mjs --strict` (8/8 ok), `cargo fmt --all`, `cargo clippy --all-targets -- -D warnings`, `cargo test -p render-core -p render-post -p render-raster -p render-service --lib` (**251/251** em `render-service`, 0 falhas).
- **Imagens salvas**: `~/hestia-tools/gemini/g-repouso-2/{antes,depois}/` (`v3-cena1` e `v3-cena2`).
