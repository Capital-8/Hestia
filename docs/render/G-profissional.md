# G-profissional — Acabamento Profissional, Correções Visuais e Linha de Montagem (v0.2.7)

Branch empilhada sobre `render/g-correcoes` contendo as correções visuais (e)/(f) em `integra-final-cena1` e os 4 pilares do redesenho profissional da view Render para a versão **0.2.7**.

## e) Faixa branca fina na junção teto/parede exclusiva da prévia

- **Causa raiz**:
  - No preset `preview: "balanced"`, o CSM opera a `1024²` sem RT de sombra (`rt_shadow_samples = 0`, ~20,65 mm/texel na cascata 0 do `integra-final-cena1`), enquanto a captura opera em `4096²` (~5,16 mm/texel) + RT híbrido (`min(RT, CSM)`).
  - Em `cascade_visibility` (`crates/render/render-raster/src/shaders/screen.wgsl`), a busca de bloqueadores do PCSS testava apenas taps distribuídos numa espiral de Vogel (sem provar o texel central `offset = 0`, `plane_gap = 0`) e somava o `shadow_plane_gap` **isotrópico** (`distance_texels · texel · tan θ`) também na direção voltada para o bloqueador. Em paredes verticais rasantes (`tan θ ≈ 1,52`), `bias_m + normal_offset + gap` chegava a `~17,4 cm`, deixando o topo da parede imediatamente abaixo do telhado (~9,6–15,0 cm ao longo do raio solar) testar iluminado (`1.0`) e formar a faixa branca pura vista só na prévia. Além disso, o CAS HDR (`sharpen.wgsl`) nas duas bordas dessa faixa produzia overshoot preto (`0,0,0`).
- **Correções**:
  - `crates/render/render-raster/src/shaders/screen.wgsl` (`cascade_visibility`):
    - Testa sempre o texel central (`q_center`) com `plane_gap = 0` (`d_center > d_r`) antes dos taps da espiral, e ajusta o critério de umbra fechada para `blocker_hits == blocker_steps + 1u`.
    - Deriva a inclinação direcional do receptor nos eixos ortográficos da cascata (`slope_xy` a partir de `data.view_proj`) e limita o deslocamento do plano em cada tap por `[0, shadow_plane_gap(length(offset), ...)]` em vez de aplicar o pior caso isotrópico em direção ao telhado; no filtro PCF e no caminho rápido `SHADOW_CONTACT_FAST_TEXELS`, usa `+0,5` texel bilinear sobre a inclinação direcional limitado pelo teto isotrópico.
  - `crates/render/render-raster/src/shadow_receiver_cpu.rs`:
    - Espelha exatamente o probe do texel central e a inclinação direcional (`slope_u`, `slope_v`) mantendo intactos todos os invariantes W25b/W63 (`plano_inclinado_de_0_a_85_graus_nao_tem_acne`, `painel_de_18_mm_projeta_sombra_continua_sem_faixas`).
    - Novo teste unitário `juncao_parede_telhado_em_previa_1024_nao_vaza_sol` cobrindo a junção parede vertical + cobertura a `1024²` (`0.0` sob o telhado e `1.0` na parede exposta sem acne).

## f) Pontos de ruído (fireflies e ringing) na borda da janela

- **Causa raiz**:
  - Origem dupla observada no comparativo histórico (`v5-cena1` × `mescla-cena1` / `integra-final-cena1`):
    1. No passe transparente (`alpha_ssr.wgsl` e `alpha.wgsl`), o traço `trace_glass_ssr` usava apenas `32` passos Hi-Z (insuficiente em resolução cheia 1:1 na captura), não aplicava `ssr_thickness_fade` (retorno binário `0/1`), calculava `hit_dist = za - w0` em vez da distância real do raio e caía no IBL de céu aberto sem modulação por `frame.lighting.y` nem teto de radiância — criando saltos binários de 1 pixel entre o interior (~0,3 HDR) e o céu (~15+ HDR). Em `alpha.wgsl`, `d_ggx` ainda usava `nh²·(α²−1)+1` sem proteção em `roughness` baixo nem clamp especular (`HDR_F16_MAX = 65504`).
    2. O passe pós-TAA `sharpen` (W76 CAS em HDR linear, `crates/render/render-post/src/shaders/sharpen.wgsl`) operava por canal sem guarda de alcance HDR: ao lado de pixels de céu/vidro brilhantes, o peso negativo por canal derrubava a luminância do caixilho abaixo de `0` (clampado para pontos pretos `10,8,5`) e invertia razões RGB (pontos amarelo-marrons).
- **Correções**:
  - **Guarda HDR e anti-ringing no CAS** (`render-post/src/params.rs`, `shaders/sharpen.wgsl`, `sharpen_cpu.rs`, `tests/shader_validate.rs`):
    - Novas constantes declaradas: `SHARPEN_HDR_EDGE_RATIO_START = 4.0`, `SHARPEN_HDR_EDGE_RATIO_END = 12.0`, `SHARPEN_UNDERSHOOT_FLOOR = 0.65`, `SHARPEN_OVERSHOOT_CEIL = 1.35`.
    - `sharpen_pixel` agora usa um peso único por pixel (mínimo entre os canais para evitar desvio cromático), reduz suavemente o peso a zero em bordas de alto alcance HDR (`max_c / min_c` de `4×` a `12×`) e limita o resultado em `[0.65·centro, 1.35·centro]`.
    - Novos testes unitários em `sharpen_cpu.rs`: `borda_hdr_janela_nao_gera_halo_preto_nem_desvio_cromatico` e `firefly_isolado_nao_e_amplificado_pelo_cas`.
  - **Estabilidade do SSR no vidro e teto especular** (`render-raster/src/params.rs`, `shaders/alpha_ssr.wgsl`, `shaders/alpha.wgsl`, `alpha_cpu.rs`, `tests/ssr_naga.rs`, `tests/alpha_naga.rs`):
    - Novas constantes declaradas: `SSR_GLASS_MAX_STEPS = 64` (antes `32`), `GLASS_SPECULAR_MAX_RADIANCE = 32.0`, `GLASS_INTERIOR_IBL_FLOOR = 0.35`.
    - `alpha_ssr.wgsl`: adiciona `ssr_thickness_fade`, `sanitize_hdr`, distância real `u_mid * ray_len`, modulação do `ibl_env` pela visibilidade de céu (`mix(0.35, 1.0, frame.lighting.y)`) e saneamento NaN/Inf/teto em `ssr_rgb` e saída.
    - `alpha.wgsl`: adota `d_ggx` estável (`nh²·α² + (1−nh²)`), saneamento `sanitize_hdr(..., 32.0)` nos lóbulos especulares de sol/luzes e modulação `sky_scale` no IBL do fallback sem SSR.
    - `alpha_cpu.rs`: adiciona espelhos puros `glass_d_ggx_stable`, `clamp_glass_specular`, `glass_ibl_sky_scale` e teste `ggx_estavel_e_guarda_anti_firefly_do_vidro`; constantes verificadas contra WGSL em `ssr_naga.rs` e `alpha_naga.rs`.

## 1) Editor de Materiais Profissional (estilo Enscape)

- **Modelo e Metadados (`@hestia/model`)**:
  - `materialBlocks.ts`: campos opcionais aditivos em `MaterialAparencia` (`tipo`, `ajusteCor`, `rugosidadeMapa`, `rugosidadeInverter`, `relevoTipo`, `relevoMapa`, `espessuraMm`, `transparenciaCor`) e `MaterialTextura` (`escalaMetrosY`, `travarEscala`), preservando compatibilidade retroativa no `normalizarMaterial`.
  - `materialEditorMeta.ts`: 7 tipos semânticos (`generico`, `vidro`, `agua`, `tecido`, `vegetacao`, `emissivo`, `metal`), visibilidade adaptativa entre modos Básico/Avançado (`canaisVisiveisParaTipo`), inferência/aplicação não destrutiva de presets (`aplicarTipoMaterial`), ajustes hex (`aplicarAjusteCorHex`), inversão de rugosidade (`rugosidadeEfetiva`), transformação UV em mm/graus (`transformacaoMapaEmMm`, `atualizarTransformacaoMapaMm`) com trava proporcional e `restaurarMaterialPadrao`.
- **Conversão para Cena (`paraSceneMaterial.ts`)**:
  - Aplica tonalidade, brilho e contraste no albedo, atenuação óptica por espessura em vidros, inversão de rugosidade e mapas explícitos (`rugosidadeMapa`, `relevoMapa`).
- **Prévia em Estúdio e UI (`material_preview.rs`, `MaterialLiveEditor.tsx`, `MaterialChannelAccordion.tsx`, `MaterialImageSlot.tsx`, `SliderNumberField.tsx`)**:
  - Protocolo aditivo (`StudioPreset`: `neutral` / `light` / `dark`) na esfera 256 px com estúdio alternável e cache isolado em `hashCacheEsferaMaterial`.
  - Canais recolhíveis (Cor/Albedo, Rugosidade, Relevo, Reflexão/Metal, Transparência/Vidro, Emissão), deslizantes sincronizados com campo numérico, slots com miniatura / biblioteca CC0 / arquivo local / remoção, transformação UV em mm/graus com "travar proporção", restauração de material e preservação de conta-gotas universal, "Tornar único", escopo por instância e 1 passo de desfazer por arraste.

## 2) Editor de Vídeo Profissional (estilo Enscape/Lumion)

- **Modelo e Protocolo Aditivo (`renderSettings.ts`, `render-protocol`, `plugin-api`)**:
  - `RenderVideoKeyframe`, `RenderVideoEasing` (`ease-in-out`, `ease-in`, `ease-out`, `linear`), `RenderVideoOutputFormat` (`mp4` / `png`), trilhas `hourTrackEnabled`, `dofTrackEnabled` (`focusDistanceM`, `apertureFStop`) e `showCameraPath`.
  - Cenas salvas existentes continuam suportadas automaticamente e podem ser convertidas em pontos-chave diretos com um clique (`converterCenasParaKeyframes`).
- **Interpolação Pure & Caminho 3D (`interpolacao.ts`, `cameraPath.ts`, `job/video.rs`)**:
  - Espelho 1:1 entre TypeScript e Rust: `apply_easing` / `aplicarEasing`, trilha contínua de hora do dia sem cortes bruscos (`interpolate_hour_track` / `interpolarTrilhaHora` com wrap de 24 h), trilha de foco/DoF (`interpolate_optional_scalar` / `interpolarTrilhaFoco`).
  - Trajetória 3D (`CameraPathOverlay.tsx`) sobre o `<RenderStage />` com pontos numerados arrastáveis no plano da câmera, duplo clique para ir ao ponto e indicador de direção.
- **Linha do Tempo (`VideoTimeline.tsx`, `VideoStrip.tsx`)**:
  - Adição da vista atual (`"+ Adicionar ponto de câmera"`), arraste no tempo (respeitando margem de 0,25 s), inspetor por ponto/trecho (duração, suavização, transição, hora, foco, atualizar vista, duplicar, reordenar, excluir), scrub/play/pause/stop, formato MP4/PNG e estimativa de tempo (`estimarTempoExportacaoVideo`).

## 3) Acabamento da Interface do Render

- Ícones SVG consistentes (`Icon.tsx`) + tooltips em botões de ação da aba lateral (`RenderPanel`, `ScenesPanelSection`, `ImageSection`, `MaterialLiveEditor`), faixa de Cenas/Vídeo (`CenasLista`, `VideoTimeline`) e diálogo de Componentes Opcionais (`OptionalComponentsDialog` com classes `.oc-*` sem estilos inline).
- Hierarquia visual, espaçamentos, estados hover/ativo/desabilitado e campos numéricos compactos alinhados aos tokens do Hestia (`renderView.css`, `styles.css`), preservando a virtualização da grade de esferas e `React.memo` em todas as seções.
- Cobertura completa nos **7 idiomas** (`pt`, `en`, `es`, `de`, `fr`, `it`, `pl`) em `apps/web/src/editor/i18n/areas/render.ts`.

## 4) Vídeo em Linha de Montagem (Pipeline Paralelo GPU/CPU)

- **Arquitetura (`crates/render/render-service/src/job/video_pipeline.rs`, `frame_graph.rs`, `job/video.rs`, `awb.rs`)**:
  - Estágio 1 (GPU): renderiza e resolve o quadro `N` em HDR linear (com exposição travada, sem piscada entre quadros) e captura os buffers brutos (`OidnRawBuffers` = beauty/albedo/normal) + ganhos AWB.
  - Estágio 2 (CPU, paralelo com próximo quadro na GPU): executa Intel OIDN (quando instalado, usando todos os núcleos) sobre o quadro `N−1` e devolve ao estágio de tonemap rápido em GPU mantendo o **mesmo código** (`run_oidn_on_raw_buffers` + `tonemap_denoised_hdr_to_ldr`) do caminho sequencial para equivalência **bit a bit**.
  - Estágio 3 (CPU, paralelo): codifica/envia para `ffmpeg` ou grava PNG para o quadro `N−2`.
  - Filas limitadas com `VIDEO_PIPELINE_QUEUE_CAPACITY = 2` para manter o consumo sob controle em máquinas de 7,7 GB RAM, preservando ordem estrita dos quadros, pausa e cancelamento imediato.
- **Prévia multi-amostra assíncrona (`job/still.rs`)**:
  - Capturas still com múltiplas amostras disparam limpeza OIDN em CPU nos marcos potência de 2 sem bloquear a acumulação contínua na GPU, sincronizando antes da finalização definitiva.
- **Testes de CPU criados**:
  - `video_pipeline`: `pipeline_preserva_ordem_exata_dos_quadros`, `pipeline_respeita_limite_da_fila_em_voo`, `pipeline_cancelamento_no_meio_encerra_imediatamente`, `pipeline_equivalente_bit_a_bit_ao_modo_sequencial`.
  - `video`: `easing_curvas_linear_ease_in_out`, `trilha_hora_suave_sem_salto_em_tres_pontos`, `trilha_foco_dof_interpola_suavemente`.
  - `material_preview`: `studio_presets_diferenciam_cenas`.

## Estado da validação (aguardando liberação da máquina)

- Durante a escrita deste branch a máquina esteve ocupada com a integração; **nenhuma compilação (`cargo`), `typecheck`, `vitest`, `eslint` ou execução em GPU foi rodada ainda**.
- **Checklist de validação ao receber `"máquina livre"`** (um processo pesado por vez, `nice`, `CARGO_TARGET_DIR=$HOME/.cache/hestia-target-gemini`, `HESTIA_VITEST_WORKERS=4`, `NODE_OPTIONS=--max-old-space-size=6144`, app fechado para GPU):
  1. `nice cargo fmt --all --check`
  2. `nice cargo clippy -p render-protocol -p render-post -p render-raster -p render-service --all-targets -- -D warnings`
  3. `nice cargo test -p render-protocol -p render-post -p render-raster -p render-service --lib --tests`
  4. Tauri check (`cargo check --manifest-path src-tauri/Cargo.toml`)
  5. `NODE_OPTIONS=--max-old-space-size=6144 npm run typecheck`
  6. `HESTIA_VITEST_WORKERS=4 npx vitest run packages/model/src/materialBlocks.test.ts packages/model/src/materialEditorMeta.test.ts apps/web/src/render/video/interpolacao.test.ts apps/web/src/ui/render/panel/materials-tab.test.ts apps/web/src/ui/render/panel/panel.test.ts apps/web/src/ui/render/panel/sidebar-memo.test.ts apps/web/src/ui/render/cenas-video.test.ts apps/web/src/ui/dialogs/OptionalComponentsDialog.test.ts`
  7. `node scripts/check-render-contracts.mjs --strict` e `eslint` nos arquivos alterados
  8. **Validação GPU (app fechado)**:
     - `video_bench --compare` (Rápido e Final, com e sem `--no-oidn`) + `--animated-hour` (confirmar hora suave sem piscada)
     - Re-renderização GPU em `integra-final-cena1` (prévia + captura) para confirmar itens (e) e (f) + prévia de materiais em estúdio (`light`/`neutral`/`dark`) e vidro colorido

### Benchmark `video_bench` (a preencher quando a máquina estiver livre)

| Modo / Preset | OIDN | Sequencial (s/quadro) | Pipeline Linha de Montagem (s/quadro) | Ganho | Resultado bit a bit |
|---|---:|---:|---:|---:|---|
| Rápido (720p) | Não | _pendente_ | _pendente_ | _pendente_ | _pendente_ |
| Final (1080p) | Sim | _pendente_ | _pendente_ | _pendente_ | _pendente_ |
| Final (1080p) | Não | _pendente_ | _pendente_ | _pendente_ | _pendente_ |
| `--animated-hour` | Sim | _salto luma max:_ _pendente_ | — | — | _pendente_ |
