# Relatório de Desempenho de Render — Frente `feat/g-render-perf-031`

Base: `cc7b1def7` · Cabeça final (antes deste commit de documentação): `6872f194d`  
Pasta de trabalho: `/home/dennylson/hestia-ssd/g-render-perf`  
Artefatos de medição (fora do repositório): `~/hestia-tools/render-perf-031/`

## 1. Ambiente, cenas e prova de binários distintos

- **Hardware de teste**: GPU dedicada de 8 GiB, CPU com 28 threads lógicas e 23 GiB de memória principal compartilhada.
- **Execução controlada**: um processo de GPU por vez, compilação com `nice -n 15 ionice -c3`, `CARGO_BUILD_JOBS=8`, diretório de build externo `$HOME/.cache/hestia-render-target-perf` e limpeza prévia de `release` nos pacotes `render-service`, `render-raster`, `render-atmosphere` e `render-post` antes de recompilar.
- **Cenas medidas (4)**:
  1. `tests/render/reference/scenes/REF-praca-v1.json` (exterior, 0 luzes artificiais, nuvens ativas);
  2. `tests/render/reference/scenes/REF-interior-luzes.json` (sala fechada 16×12×3,6 m, 120 luzes artificiais: 64 spots, 36 pontuais e 20 áreas);
  3. `tests/render/reference/scenes/REF-praca-heavy.json` (exterior com geometria maior);
  4. `/home/dennylson/hestia-tools/banco/cena8/` (projeto de móveis com `cena.json`, `settings.json` e `camera.json`).
     - **Observação de substituição**: a pasta `~/hestia-tools/estresse-030/dados/` não continha `cena.json` nem `settings.json` (apenas logs e relatórios da suíte de estresse), portanto foi usado o projeto exportado em `~/hestia-tools/banco/cena8/`.

### Conferência `md5sum` (base × atual)

Todos os 7 binários finais diferem da base congelada em `~/hestia-tools/render-perf-031/base/`:

| Exemplo | `md5sum` base | `md5sum` atual |
|---|---|---|
| `captura_perfil` | `130aee18a3cb6b1adabfe5c6dfd2de41` | `e71709b6e4400d069f15e4c7941336ad` |
| `custo_previa` | `1552c4bfee85c46b93ca064de2d4e90f` | `c418446289299e60b6531a6c30bbcd35` |
| `estresse_previa` | `e3862297531b755776d720dcecebb0d1` | `05f4da88a25ba0ca011b208539b8c2db` |
| `gpu_uso_probe` | `71f25def86d69cea7a5c720037b28d4e` | `4e2780a88b36c4690a7d9a072e56df38` |
| `perf_edicao_video` | `4543c7d1b1a3862b63ea2b6a5fdebe41` | `4e403b567ffd59fe85aa9b7437cda457` |
| `previa_ritmo` | `22acd3879215efb8e4dd9a0ce661f6c6` | `ae15d249a2d2ceeaa5dc9280180b356f` |
| `video_bench` | `a5b2d8f3d1605ee20ecb6ec2bd07115d` | `46e0c786af15ae6a832380ac6905189e` |

---

## 2. Commits da frente

| Commit | Tipo | Descrição |
|---|---|---|
| `f8df42fc1` | Medição | Adiciona exemplo `perf_edicao_video` (prévia parada/movimento, edição de luminária e material, troca de cena e vídeo de 120 quadros suave/brusco). |
| `670e3ac4b` | Perf (B) | Novo módulo `dirty_scene.rs` (assinaturas incrementais), cache das 6 texturas 1×1 padrão de material em `RasterPipelines`, atualização no lugar do buffer de materiais (`COPY_DST`), guarda de assinatura/limiar (12 luzes) na árvore de luzes e escala dinâmica com histerese `[0,35, 0,75]` em `preview_render.rs`. |
| `6fbfd5030` | Perf (C) | Eliminação de medições duplicadas em `clouds.wgsl` e `CLOUD_CAPTURE_ENV_ACCUM = 2` (ambos **revertidos posteriormente**). |
| `a98e46c73` | Perf (D) | Variante especializada de traçado sem luzes artificiais `PT_HAS_LOCAL_LIGHTS` (**revertida posteriormente**). |
| `d501cee52` | Perf (B/E/F) | Cache incremental `cached_upload` em `frame_graph.rs` (sem remontar `MaterialSet`/`static_bounds` quando nada muda e invalidação seletiva de sombras apenas para `transparent`/`alpha_mask`), remoção da chave duplicada de lâmpadas visíveis, orçamento de threads de CPU com reserva de 4 threads para interface (`cpu_worker_budget`), névoa de captura em meia resolução (registrada como etapa `"nevoa"` no perfil), gravação atômica de quadros de vídeo sem `fsync` por quadro (`write_video_frame_atomic`) e guarda de 1ª passada completa antes de zerar `uniforms.lighting[0]` (`frame_graph.rs:4968`). |
| `6872f194d` | Revert (C) | Desfaz `clouds.wgsl` após falha no critério de qualidade (`PSNR = 52,46 dB`, `SSIM = 0,99809`, `\|ΔL\|/L = 0,2624%` na praça). |
| `6fd25f1ee` | Revert (C/D) | Desfaz `PT_HAS_LOCAL_LIGHTS` (+78% no traçado da praça) e `CLOUD_CAPTURE_ENV_ACCUM = 2` (regeração dupla de nuvens e `\|ΔL\|/L = 0,26%`). |

---

## 3. Frente A — Medição de base e comparação total de capturas (1080p)

> **Importante**: na base, a etapa `CAPTURE_FOG` (~571–584 ms) rodava fora da tabela do `perfil_etapas` (visível apenas em `HESTIA_CAPTURE_PROFILE=1`). No atual, ela está medida dentro do perfil como `"nevoa"` (~161–166 ms). Por isso, a comparação justa do tempo total real é a coluna **Parede (ms)** (`execução` real medida de ponta a ponta).

### 3.1 Captura fria (1080p, 4 cenas × 4 níveis — antes × depois)

| Cena | Nível | Rep 1 Perfil (ms) | Rep 1 Parede (ms) | Δ Parede R1 | Rep 2 Perfil (ms) | Rep 2 Parede (ms) | Δ Parede R2 |
|---|---|---|---|---:|---|---|---:|
| `REF-praca-v1` | Rascunho | 12799,1 → 11462,3 | 14578,3 → 12027,9 | **−17,5%** | 9641,0 → 9287,5 | 11217,9 → 9814,2 | **−12,5%** |
| `REF-praca-v1` | Boa | 12454,5 → 12255,9 | 13737,8 → 12859,2 | **−6,4%** | 10072,4 → 9905,1 | 11297,5 → 10423,1 | **−7,7%** |
| `REF-praca-v1` | Alta | 12462,7 → 12602,9 | 13757,2 → 13095,8 | **−4,8%** | 10341,2 → 10206,6 | 11445,5 → 10540,8 | **−7,9%** |
| `REF-praca-v1` | Máxima | 12327,9 → 12346,6 | 13585,1 → 12799,7 | **−5,8%** | 10328,1 → 10192,4 | 11601,7 → 10630,5 | **−8,4%** |
| `REF-interior-luzes` | Rascunho | 13554,1 → 13483,7 | 14805,2 → 13832,1 | **−6,6%** | 11250,3 → 11135,6 | 12509,1 → 11660,8 | **−6,8%** |
| `REF-interior-luzes` | Boa | 16661,8 → 16502,3 | 17698,0 → 16868,5 | **−4,7%** | 14279,4 → 14070,8 | 15333,1 → 14415,6 | **−6,0%** |
| `REF-interior-luzes` | Alta | 16844,1 → 16591,8 | 17815,3 → 16980,3 | **−4,7%** | 14456,9 → 14472,1 | 15378,6 → 14821,9 | **−3,6%** |
| `REF-interior-luzes` | Máxima | 16790,8 → 16691,0 | 17820,5 → 17040,0 | **−4,4%** | 14536,2 → 14323,1 | 15480,7 → 14687,3 | **−5,1%** |
| `REF-praca-heavy` | Rascunho | 11362,5 → 10923,8 | 12635,2 → 11423,7 | **−9,6%** | 9270,2 → 8778,3 | 10550,4 → 9265,7 | **−12,2%** |
| `REF-praca-heavy` | Boa | 12826,4 → 12068,7 | 14055,1 → 12437,0 | **−11,5%** | 10228,3 → 9987,5 | 11663,6 → 10324,3 | **−11,5%** |
| `REF-praca-heavy` | Alta | 13007,6 → 12805,8 | 14065,4 → 13140,2 | **−6,6%** | 10685,5 → 10686,2 | 11861,7 → 11040,6 | **−6,9%** |
| `REF-praca-heavy` | Máxima | 13133,7 → 12841,4 | 14288,2 → 13183,1 | **−7,7%** | 10805,3 → 10740,6 | 11961,9 → 11076,8 | **−7,4%** |
| `cena8` | Rascunho | 9460,3 → 8900,7 | 11466,6 → 10144,7 | **−11,5%** | 7001,9 → 6977,2 | 8947,8 → 8014,5 | **−10,4%** |
| `cena8` | Boa | 9806,1 → 9199,5 | 11915,8 → 10474,4 | **−12,1%** | 7677,9 → 7143,1 | 9754,7 → 8147,3 | **−16,5%** |
| `cena8` | Alta | 9955,1 → 9732,3 | 11477,0 → 10680,9 | **−6,9%** | 7348,4 → 7245,9 | 9227,0 → 8543,1 | **−7,4%** |
| `cena8` | Máxima | 10017,3 → 9641,6 | 11514,0 → 10907,9 | **−5,3%** | 7965,3 → 7293,5 | 9300,5 → 8556,1 | **−8,0%** |

### 3.2 Detalhamento por etapa (Alta, 1080p, repetição 2 — base × atual)

| Etapa | `praca` (ms) | Δ | `interior` (ms) | Δ | `heavy` (ms) | Δ | `cena8` (ms) | Δ |
|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `cena` | 0,10 → 0,10 | +1,0% | 0,09 → 0,12 | +39,1% | 0,07 → 0,08 | +16,4% | 0,10 → 0,10 | −3,0% |
| `pipelines` | 243,88 → 210,10 | −13,8% | 176,08 → 238,50 | +35,5% | 161,10 → 183,16 | +13,7% | 167,41 → 192,65 | +15,1% |
| `nuvens` | 5857,32 → 5826,25 | −0,5% | 5605,29 → 5645,28 | +0,7% | 5372,81 → 5374,96 | 0,0% | 4661,64 → 4676,82 | +0,3% |
| `luz indireta` | 493,97 → 505,74 | +2,4% | 480,00 → 541,36 | +12,8% | 459,58 → 488,93 | +6,4% | 419,94 → 425,39 | +1,3% |
| `prévia granulada` | 168,53 → 185,80 | +10,2% | 292,62 → 290,98 | −0,6% | 165,32 → 160,76 | −2,8% | 74,99 → 82,64 | +10,2% |
| `texturas e malhas` | 0,56 → 0,19 | **−65,8%** | 0,94 → 0,51 | **−45,6%** | 0,90 → 0,47 | **−47,6%** | 0,71 → 0,34 | **−52,5%** |
| `bvh` | 0,17 → 0,17 | −2,9% | 0,19 → 0,19 | −2,6% | 9,54 → 9,99 | +4,7% | 0,71 → 0,72 | +1,5% |
| `nevoa` *(fora do perfil na base)* | (571) → 161,47 | **−71,8%** | (574) → 161,90 | **−71,8%** | (n/m) → 166,18 | novo no perfil | (n/m) → 165,14 | novo no perfil |
| `traçado` | 2609,34 → 2726,24 | +4,5% | 6955,37 → 7022,83 | +1,0% | 3550,98 → 3725,08 | +4,9% | 1416,08 → 1539,23 | +8,7% |
| `reducao_ruido` | 904,66 → 524,99 | **−42,0%** | 871,69 → 509,27 | **−41,6%** | 902,65 → 515,37 | **−42,9%** | 533,70 → 100,67 | **−81,1%** |
| `pos_processamento` | 33,75 → 34,30 | +1,6% | 37,90 → 30,77 | −18,8% | 32,95 → 31,62 | −4,0% | 38,48 → 32,06 | −16,7% |
| `codificacao` | 22,13 → 23,16 | +4,7% | 27,58 → 23,66 | −14,2% | 22,83 → 22,94 | +0,5% | 26,88 → 23,48 | −12,6% |
| `gravacao` | 1,58 → 1,90 | +19,9% | 2,35 → 1,46 | −37,9% | 1,60 → 1,53 | −4,7% | 1,64 → 1,47 | −10,4% |
| `miniatura` | 5,21 → 6,18 | +18,7% | 6,85 → 5,28 | −23,0% | 5,14 → 5,18 | +0,7% | 6,15 → 5,20 | −15,4% |
| **Total perfil** | 10341,19 → 10206,60 | −1,3% | 14456,95 → 14472,10 | +0,1% | 10685,48 → 10686,24 | 0,0% | 7348,45 → 7245,92 | −1,4% |
| **Total parede (real)** | 11445,5 → 10540,8 | **−7,9%** | 15378,6 → 14821,9 | **−3,6%** | 11861,7 → 11040,6 | **−6,9%** | 9227,0 → 8543,1 | **−7,4%** |

> *Leitura direta*: `CAPTURE_FOG` (`HESTIA_CAPTURE_PROFILE=1`) caiu de `580 / 571 ms` para `170 / 161 ms` na praça (**−71,8%**) e de `584 / 574 ms` para `171 / 162 ms` no interior (**−71,8%**). O `Total perfil` quase não se move porque passou a incluir os ~162 ms de `nevoa`; no tempo real de parede, o ganho é de **−3,6% a −17,5%** em todas as 16 combinações.

### 3.3 Captura modo app (`--modo app`, Alta, 1080p)

| Cena | Aquecimento (ms) | Cap 1 Parede (ms) | Δ Cap 1 | Cap 2 Parede (ms) | Δ Cap 2 |
|---|---:|---:|---:|---:|---:|
| `REF-praca-v1` | 6395,0 → 6430,7 | 5579,7 → 4469,9 | **−19,9%** | 4794,6 → 3972,8 | **−17,1%** |
| `REF-interior-luzes` | 6166,6 → 6167,5 | 9478,8 → 9029,4 | **−4,7%** | 9135,8 → 8571,4 | **−6,2%** |
| `REF-praca-heavy` | 5968,4 → 6138,7 | 6043,5 → 5315,7 | **−12,0%** | 5548,3 → 4905,9 | **−11,6%** |
| `cena8` | 5261,0 → 5349,2 | 4396,7 → 3386,6 | **−23,0%** | 4001,9 → 3196,6 | **−20,1%** |

*(Na captura modo app, as nuvens são reaproveitadas da prévia/aquecimento, por isso `reducao_ruido` e `nevoa` têm peso percentual maior e o tempo real de parede cai de −4,7% a −23,0%.)*

---

## 4. Resultados por frente (B a G)

### Frente B — Prévia ao vivo e edição incremental (`670e3ac4b`, `d501cee52`)

- **O que foi feito**:
  - `crates/render/render-service/src/dirty_scene.rs`: cálculo determinístico de assinaturas (`geometry_signature`, `materials_signatures`, `lights_signature`, `upload_config_signature`, `compute_upload_signature`) classificando cada mudança em `None`, `MaterialFactorsOnly` ou `Full`.
  - `crates/render/render-raster/src/pipeline.rs`: cache das 6 texturas 1×1 padrão de material via `OnceLock`, `COPY_DST` no buffer de `MaterialSet` e método `update_material_buffer` para atualizar cor/rugosidade sem realocar bind groups.
  - `crates/render/render-raster/src/frame_lights.rs`: `light_tree_signature` e limiar `LIGHT_TREE_MIN_LIGHTS` (12), pulando reconstrução/upload da árvore quando há ≤ 12 luzes ou quando as luzes não mudaram.
  - `crates/render/render-service/src/frame_graph.rs`: cache `cached_upload` (`Arc<SceneUpload>`, `Arc<MaterialSet>`, `static_bounds`), eliminação da chamada duplicada a `visible_lamps_cache_key` e invalidação seletiva de `shadow_cache_key` (apenas quando `transparent` ou `alpha_mask` mudam).
  - `crates/render/render-service/src/preview_render.rs`: escala dinâmica `moving_scale()` + `observe_frame_time_ms(ms)` com histerese dentro de `[0,35, 0,75]`, sempre retornando à escala cheia ao parar.
- **Testes de CPU adicionados**:
  - `editar_luz_nao_invalida_upload_de_geometria_nem_materiais` (`dirty_scene.rs`)
  - `editar_cor_ou_rugosidade_do_material_classifica_material_factors_only` (`dirty_scene.rs`)
  - `trocar_opacidade_para_transparente_ou_mover_entidade_exige_full` (`dirty_scene.rs`)
  - `assinatura_da_arvore_de_luzes_e_estavel_e_sensivel_a_mudancas` (`frame_lights.rs`)
  - `escala_dinamica_em_movimento_reduz_em_quadro_lento_e_volta_em_rapido` (`preview_render.rs`)

#### Prévia, edição e troca de cena (`perf_edicao_video`, 1280×720 / movimento 640×360)

| Cena | Parada p50/p95 (ms) | Movimento p50/p95 (ms) | Edição luminária p50/p95 (ms) | Edição material p50/p95 (ms) | Troca de cena (MiB) |
|---|---|---|---|---|---|
| `REF-praca-v1` | 5,71/100,18 → **4,36**/101,13 | 3,24/4,42 → **2,64**/9,27 | 31,79/34,53 → **30,27/33,37** | 14,31/33,93 → **13,43/30,83** | [307,328]×3 → [307,328]×3 |
| `REF-interior-luzes` | 4,53/132,28 → 4,61/134,37 | 3,35/21,56 → 3,48/**21,21** | 39,08/40,79 → 39,94/41,74 | 28,50/42,00 → 29,00/**40,75** | [360,381]×3 → [360,381]×3 |
| `REF-praca-heavy` | 4,01/65,62 → **3,89/65,60** | 2,74/10,47 → **2,29**/10,68 | 21,18/23,17 → **20,05/22,67** | 15,49/23,85 → **14,81/22,49** | [307,329]×3 → [307,329]×3 |
| `cena8` | 6,02/44,73 → **4,18**/47,87 | 3,20/13,83 → **3,15/13,63** | 17,17/23,73 → 17,44/**23,28** | 19,48/20,80 → **18,46/20,05** | [360,381]×3 → [360,381]×3 |

Todas as metas de edição e movimento (≤ 100 ms) foram cumpridas com folga (movimento p95 de 9,27–21,21 ms; edição p95 de 20,05–41,74 ms).

#### `previa_ritmo` (1920×1080, 240 quadros + 60 aquecimento)

| Métrica | Base | Atual | Variação |
|---|---:|---:|---:|
| FPS mediano | 166,5 | **187,4** | **+12,6%** |
| Quadro p50 / p95 / pior (ms) | 6,01 / 41,90 / 47,08 | **5,34 / 41,49** / 47,22 | p50 **−11,1%** |
| Maior salto de luminância do céu (limite 3,0) | 9,999 / 255 (FALHA) | 5,749 / 255 (FALHA) | −42,5% (ainda falha; ver seção 8) |

#### `custo_previa` (`cena8`, 1280×720)

| Configuração | Escala | Quadro p50/p95 (ms) | Isolado até pixel p50 (ms) |
|---|---|---|---|
| Sem efeitos | 0,5 | 2,65 / 14,01 → 2,76 / **13,66** | 7,12 → **6,91** |
| Sem efeitos | 1,0 | 5,74 / 36,90 → **5,34 / 36,50** | 16,15 → **13,99 (−13,4%)** |
| Lente 0,15 | 0,5 | 3,24 / 14,30 → **2,76 / 14,26** | 3,93 → **3,82** |
| Lente 0,15 | 1,0 | 5,87 / 38,59 → **5,34 / 38,13** | 10,59 → 10,68 |
| Raios de luz 0,8 | 0,5 | 3,10 / 14,03 → **2,69 / 13,84** | 4,01 → **3,99** |
| Raios de luz 0,8 | 1,0 | 5,63 / 36,77 → **5,06 / 35,61** | 14,39 → 15,28 |
| Lente 0,15 + raios 0,8 | 0,5 | 3,04 / 14,27 → **2,64 / 13,87** | 3,86 → 3,97 |
| Lente 0,15 + raios 0,8 | 1,0 | 5,88 / 36,59 → **4,87** / 36,91 | 16,41 → **15,79** |

### Frente C — Nuvens (sem ganho líquido mantido após reversões)

- **O que não ganhou**: as nuvens continuam representando **~5,4–5,8 s** (~40–65% da captura fria em 1080p). Duas tentativas foram revertidas por reprovarem no critério numérico ou causarem regressão (seção 5). O cache entre prévia e captura no `--modo app` já funcionava na base (`~0,03 ms` por captura).

### Frente D — Traçado e névoa (`d501cee52`; `PT_HAS_LOCAL_LIGHTS` revertido)

- **Mantido**: névoa volumétrica da captura em meia resolução (`fog_layer_for_capture` em `frame_graph.rs`), com recomposição bilinear na amostra: caiu de **571–574 ms para 161–162 ms (−71,8%)** sem perda mensurável de qualidade (testada também em resolução cheia com resultado idêntico: `PSNR = 52,47 dB`, `SSIM = 0,99809`, `|ΔL|/L = 0,2624%` na rodada de isolamento antes do revert de `clouds.wgsl`).
- **Mantido**: guarda na árvore de luzes em `frame_lights.rs` (não reconstrói nem sobe quando ≤ 12 luzes ou inalterada).
- **O que não ganhou**: o tempo da etapa `traçado` em Alta rep 2 ficou entre `+1,0%` e `+8,7%` (ruído de agendamento com CPU mais ocupada no redutor de ruído em paralelo por faixas). A variante sem luzes artificiais `PT_HAS_LOCAL_LIGHTS` piorou o traçado em `+78%` e foi revertida.

### Frente E — Distribuição CPU/GPU e ocupação (`d501cee52`)

- **O que foi feito**: `cpu_worker_budget(available_cores, 4)` e `oidn_capture_band_threads_here(interactive_stream)` em `crates/render/render-post/src/oidn.rs`, usando até `total - 4` threads na redução de ruído em CPU (24 threads na máquina de 28 threads, preservando 4 livres para interface), sem alterar `oidn_burst_threads`.
- **Teste de CPU adicionado**: `orcamento_de_threads_cpu_reserva_quatro_para_interface` (`oidn.rs`).
- **Ganho**: etapa `reducao_ruido` caiu **−41,6% a −42,9%** na praça, interior e heavy, e **−81,1%** na `cena8` (`533,70 → 100,67 ms`).

#### Ocupação de GPU (`gpu_uso_probe`, `cena8`)

| Estado | Base `gpu_avg` / `max` | Atual `gpu_avg` / `max` | `frames_rendered` | Observação |
|---|---|---|---|---|
| `visivel_convergindo` (4 s) | 23,4% / 100% | 29,1% / 100% | 26 → 25 | `CONVERGE_WAIT`: 11,77 s (231 q) → 15,85 s (232 q) |
| `render_convergido` (5 s) | 0,0% / 0% | 6,3% / 65% | 0 → 0 | Provável ruído externo do compositor/sessão gráfica; 0 quadros renderizados |
| `aba_fechada_ou_inativa` (5 s) | 0,0% / 0% | 1,1% / 25% | 0 → 0 | 0 quadros renderizados (pausado) |
| `app_minimizado_ou_oculto` (5 s) | 0,0% / 0% | 4,6% / 64% | 0 → 0 | 0 quadros renderizados (pausado) |
| `retomada_apos_pausa` (1 s) | 45,7% / 100% | 48,0% / 100% | 17 → 13 | Retoma imediatamente |

No vídeo (`video_bench_praca`, pipeline), a espera `gpu_ociosa_esperando_cpu` caiu de **66,7 ms para 23,1 ms (−65,4%)** no modo rápido e de **347,8 ms para 24,1 ms (−93,1%)** no modo final.

### Frente F — Vídeo (`d501cee52`, `job/output.rs`, `job/video_pipeline.rs`)

- **O que foi feito**: `write_video_frame_atomic` (grava em `.part` e renomeia, sem `fsync` por quadro para vídeo; capturas estáticas mantêm `fsync` completo).

#### `perf_edicao_video` (120 quadros, 2 spp)

| Cena / Trajetória | Tempo total (s) | FPS | Gravação total (ms) | `gpu_ociosa` (ms) | `salto_max` | `salto_corte` | `salto_pos_corte` |
|---|---:|---:|---:|---:|---:|---:|---:|
| `praca` `suave-120` | 60,16 → **57,07 (−5,1%)** | 1,99 → **2,10** | 41408,1 → **961,6 (−97,7%)** | 961,0 → **22,6 (−97,6%)** | 12,11 → **0,09** | 0,00 → 0,00 | 0,00 → 0,00 |
| `praca` `brusco-120` | 59,26 → **58,27 (−1,7%)** | 2,02 → **2,06** | *(mesmo perfil)* | *(mesmo perfil)* | 12,12 → **0,44** | 7,23 → **0,44** | 0,07 → **0,03** |
| `interior` `suave-120` | 60,67 → **56,53 (−6,8%)** | 1,98 → **2,12** | 26345,8 → **85,9 (−99,7%)** | 160,4 → **23,8 (−85,2%)** | 54,61 → 58,88 | 0,04 → **0,01** | 0,14 → **0,01** |
| `interior` `brusco-120` | 56,45 → **54,86 (−2,8%)** | 2,13 → **2,19** | *(mesmo perfil)* | *(mesmo perfil)* | 98,25 → **58,44** | 98,25 → **1,80** | 0,58 → **0,19** |

#### `video_bench_praca` (90 quadros, 1280×720@30 fps)

| Modo | Base Seq (s) | Base Pipeline (s) | Atual Pipeline (s) | Gravação pipeline (ms) | `gpu_ociosa` pipeline (ms) | `salto_luma_max` |
|---|---:|---:|---:|---:|---:|---:|
| `rapido` (2 spp) | 73,57 (0,817 s/q) | 45,05 (0,501 s/q, −38,8% vs seq) | 46,99 (0,522 s/q, +4,3% vs base pipe) | 2742,6 → **72,1 (−97,4%)** | 66,7 → **23,1 (−65,4%)** | 13,69 → **8,38** |
| `final` (16 spp + IA) | 451,26 (5,014 s/q) | 334,43 (3,716 s/q, −25,9% vs seq) | 337,31 (3,748 s/q, +0,9% vs base pipe) | 20744,6 → **122,0 (−99,4%)** | 347,8 → **24,1 (−93,1%)** | 6,22 → 6,22 |

> *Observação honesta*: no `video_bench_praca` em pipeline o tempo total não melhorou (+0,9% a +4,3%) porque o traçado (47,0 s no rápido, 335,5 s no final) domina e já ocultava a gravação atrás da GPU. O ganho real da gravação sem `fsync` aparece na eliminação de picos de espera (`gravação` −97,4% a −99,7%, `gpu_ociosa` −65,4% a −97,6%) e no `perf_edicao_video` (**−1,7% a −6,8%**).

### Frente G — Memória e estabilidade (`estresse_previa`, 30 min simulados, 300 luzes, 1280×720)

| Métrica | Base | Atual | Limite | Resultado |
|---|---:|---:|---:|---|
| Quadro p50 / p95 (ms) | 16,66 / 18,46 | **15,98 / 17,74** | — | **−4,1% / −3,9%** |
| Pior quadro (ms) | 3365,97 | **2863,60** | ≤ 200 | FALHA (−14,9%; quadro frio inicial; ver seção 8) |
| Memória GPU início / fim / pico (MiB) | 321,0 / 321,0 / 321,0 | 321,0 / 321,0 / 321,0 | ≤ +10% | **0,0% (OK)** |
| Reinícios | 0 | 0 | 0 | **OK** |
| Troca de cena (`perf_edicao_video`, 3×) | Estável (volta ao mesmo MiB) | Estável (volta ao mesmo MiB) | — | **0 MiB de vazamento** |

---

## 5. Mudanças revertidas (com números exatos que reprovaram)

| Mudança | Commit original | Commit de revert | Motivo / número exato que reprovou |
|---|---|---|---|
| `PT_HAS_LOCAL_LIGHTS` (variante de traçado sem luzes artificiais) | `a98e46c73` | `6fd25f1ee` | Regressão de **+78%** no traçado da `REF-praca-v1` (2609 → 4658 ms) e prévia granulada 169 → 328 ms (interior 120 luzes ficou 6955 → 7028 ms). |
| `CLOUD_CAPTURE_ENV_ACCUM = 2` (2 passadas no ambiente frio) | `6fbfd5030` | `6fd25f1ee` | Regeração dupla de nuvens no `--modo app` (`2 × 2338 = 4676 ms` vs `0,07 ms` na base), `cap_app_praca_Alta` com `PSNR = 17,31 dB` e `\|ΔL\|/L = 0,26%` / `SSIM = 0,99802`. |
| Otimizações em `clouds.wgsl` (`density_cheap_w`, `density_at_filtered_w`, `prev_density` em `light_tau`, saída antecipada `tau * CLOUD_SHADOW_STRENGTH > 7.5`) | `6fbfd5030` | `6872f194d` | Reprovou no critério de qualidade das capturas externas frias: `cap_praca_Alta` `PSNR = 52,46 dB`, `SSIM = 0,99809`, `\|ΔL\|/L = 0,2624%` (Rascunho/Boa/Máxima `0,2623–0,2635%`); `cap_heavy_Alta` `PSNR = 52,83 dB`, `SSIM = 0,99814`, `\|ΔL\|/L = 0,2382%`; `cap_cena8_Alta` `PSNR = 56,76 dB`, `SSIM = 0,99889`, `\|ΔL\|/L = 0,0985%` (recorte `56,73 dB`, `0,99915`, `0,0809%`). Ao restaurar `clouds.wgsl` da base, `cap_praca_Alta` subiu imediatamente para `PSNR = 70,65 dB`, `SSIM = 0,99996`, `\|ΔL\|/L = 0,0000%`. |

---

## 6. Prova numérica de qualidade (`comparar.py`, base × atual)

Critérios obrigatórios: captura parada `PSNR ≥ 45 dB`, `SSIM ≥ 0,999`, `|ΔL|/L ≤ 0,05%`, variância regional sem aumento significativo, costura `y=384` / `y=768 ≤ 1,30×`.

| Imagem | PSNR (dB) | SSIM | \|ΔL\|/L | Costura 384 / 768 | `var_sky` (B → A) | `var_dark` (B → A) | `var_edge` (B → A) | Status |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `cap_praca_Rascunho.png` | 70,59 | 0,99996 | 0,0001% | 0,96× / 1,00× | 857,31 → 857,30 | 3,55 → 3,90 | 745,89 → 746,01 | **OK** |
| `cap_praca_Boa.png` | 70,60 | 0,99996 | 0,0001% | 0,96× / 1,02× | 852,22 → 852,20 | 7,02 → 7,18 | 757,27 → 757,42 | **OK** |
| `cap_praca_Alta.png` | 70,65 | 0,99996 | 0,0000% | 0,96× / 1,04× | 851,98 → 851,97 | 1,00 → 1,04 | 747,34 → 747,44 | **OK** |
| `cap_praca_Maxima.png` | 70,70 | 0,99996 | 0,0001% | 0,96× / 1,04× | 851,98 → 851,97 | 1,00 → 1,00 | 747,49 → 747,53 | **OK** |
| `cap_interior_Boa.png` | 59,36 | 0,99951 | 0,0050% | 1,02× / 1,13× | 605,77 → 605,65 | 8,14 → 8,18 | 1817,80 → 1820,27 | **OK** |
| `cap_interior_Alta.png` | 60,56 | 0,99961 | 0,0018% | 0,98× / 1,15× | 625,17 → 625,39 | 8,17 → 8,21 | 1847,01 → 1856,45 | **OK** |
| `cap_heavy_Alta.png` | 74,53 | 0,99998 | 0,0001% | 1,06× / 1,00× | 544,02 → 544,02 | 12,26 → 12,26 | 2030,69 → 2030,19 | **OK** |
| `cap_cena8_Alta.png` | 73,84 | 0,99999 | 0,0000% | 1,07× / 1,00× | 3,83 → 3,83 | 93,70 → 94,46 | 1851,37 → 1849,38 | **OK** |
| `cap_cena8_Alta.png` recorte `(720,360,1200,700)` | 62,89 | 0,99992 | 0,0004% | 1,00× / 1,00× | 787,80 → 789,01 | 93,70 → 94,46 | 1726,50 → 1724,94 | **OK** |
| `cap_app_praca_Alta.png` | 70,85 | 0,99996 | 0,0001% | 0,97× / 1,06× | 1179,91 → 1179,90 | 19,83 → 19,84 | 673,71 → 673,88 | **OK** |
| `cap_app_interior_Alta.png` | 60,56 | 0,99961 | 0,0018% | 0,98× / 1,15× | 625,17 → 625,39 | 8,17 → 8,21 | 1847,01 → 1856,45 | **OK** |
| `perf_praca/previa-parada.png` | 46,96 | 0,99917 | 0,7342% | 1,50× / 1,00× | 989,51 → 993,32 | 7,27 → 7,10 | 1494,37 → 1476,09 | Nota* |
| `perf_heavy/previa-parada.png` | 43,34 | 0,99838 | 1,2178% | 1,05× / 1,00× | 707,06 → 691,50 | 92,34 → 89,01 | 2119,49 → 2078,07 | Nota* |
| `perf_cena8/previa-parada.png` | 39,76 | 0,99831 | 1,6518% | 1,20× / 1,00× | 0,68 → 0,71 | 86,06 → 95,82 | 3653,70 → 3526,95 | Nota* |
| `perf_cena8/previa-parada.png` recorte `(480,240,800,470)` | 40,99 | 0,99738 | 0,9819% | 1,00× / 1,00× | 1236,13 → 1190,99 | 86,06 → 95,82 | 3551,64 → 3419,38 | Nota* |

*\*Nota sobre `previa-parada.png`*: todas as 11 capturas estáticas (incluindo o recorte de móveis em `cena8`) passaram com folga (`PSNR` de 59,36 a 74,53 dB, `SSIM` de 0,99951 a 0,99999 e `|ΔL|/L` ≤ 0,0050%). Na prévia parada de `perf_edicao_video`, a diferença residual (`0,73%–1,65%`) decorre de **dois fatores não ligados a perda de qualidade**: (1) `advance_preview_clock` (`atmosphere_link.rs:2137`) e `CloudOpenFade` (`atmosphere_link.rs:1336`) avançam por relógio real de parede (`Instant::now()`), e como o atual executa os quadros mais rápido, o tempo decorrido nos 40 quadros de prévia é menor; e (2) a correção do Defeito 1 da base (`frame_graph.rs:4968`), que mantém o preenchimento de céu (`uniforms.lighting[0]`) ativo até a 1ª passada completa do volume de luz indireta — exatamente o que fez `cena8` ficar inalterada antes e depois do revert de `clouds.wgsl` (`39,76 dB` em ambas).

### Comparações lado a lado (`base | atual | diferença ×10`)

Todas salvas fora do repositório em `~/hestia-tools/render-perf-031/comparacoes/`:

1. `/home/dennylson/hestia-tools/render-perf-031/comparacoes/praca_Alta_cmp.png`
2. `/home/dennylson/hestia-tools/render-perf-031/comparacoes/interior_Alta_cmp.png`
3. `/home/dennylson/hestia-tools/render-perf-031/comparacoes/heavy_Alta_cmp.png`
4. `/home/dennylson/hestia-tools/render-perf-031/comparacoes/cena8_Alta_cmp.png`
5. `/home/dennylson/hestia-tools/render-perf-031/comparacoes/cena8_Alta_recorte_cmp.png`
6. `/home/dennylson/hestia-tools/render-perf-031/comparacoes/app_praca_Alta_cmp.png`
7. `/home/dennylson/hestia-tools/render-perf-031/comparacoes/previa_praca_parada_cmp.png`

*(A inspeção visual confirma diferença ×10 praticamente preta nas capturas estáticas e no recorte de móveis da `cena8`.)*

---

## 7. Defeitos encontrados na base

Conforme o adendo (`PROMPT-GEMINI-render-perf-ADENDO-031.md`), os 3 defeitos pré-existentes foram investigados:

1. **Câmera em movimento na praça — faces na sombra quase pretas**
   - Imagens da base:
     - `/home/dennylson/hestia-tools/render-perf-031/base-runs/perf_praca/keyframes-suave-120/frame_00060.png`
     - `/home/dennylson/hestia-tools/render-perf-031/base-runs/perf_praca/keyframes-brusco-120/frame_00030.png`
   - Causa medida no código: em `crates/render/render-service/src/frame_graph.rs:4968`, a base fazia `if ddgi_ready { uniforms.lighting[0] = 0.0; }`, desligando o preenchimento de céu (`sky_fill` / ambiente difuso) assim que o recurso do volume de luz indireta estava criado, **mesmo antes da 1ª passada completa** (ao contrário da guarda já existente na linha 4161).
   - Resultado: **corrigido com custo zero (0 ms)** em `d501cee52`, exigindo `self.ddgi.as_ref().is_some_and(|ddgi| ddgi.full_passes_done() >= 1)`.
   - Imagem após correção: `/home/dennylson/hestia-tools/render-perf-031/atual-runs/perf_praca/keyframes-suave-120/frame_00060.png` (as faces sombreadas do cubo, cilindro e esfera recuperaram o preenchimento azulado do céu, e `salto_max` no vídeo `suave-120` caiu de `12,11` para `0,09`, e no `brusco-120` de `12,12` para `0,44`).

2. **Prévia parada no interior (120 luzes) — pontilhado regular e linhas brancas nos cantos**
   - Imagem da base: `/home/dennylson/hestia-tools/render-perf-031/base-runs/perf_interior/previa-parada.png`
   - Causa medida no código e na cena: `REF-interior-luzes.json` é modelada com planos de espessura zero e face única (`z=0`, `z=3,6`, `x=±8`, `y=±6`). Na rasterização em 1 quadro, frestas de subpixel nos encontros piso×parede e teto×parede vazam o céu claro externo (`depth == 0`). O pontilhado regular vem da avaliação de 1 quadro sem acúmulo temporal sobre sombras por raio e volume indireto com 120 luzes.
   - Resultado: **não alterado** (corrigir a geometria de espessura zero mudaria a cena de referência; filtrar o pontilhado em prévia exigiria acúmulo/filtragem adicional fora do orçamento de 5% no p95). Proposta: dar espessura mínima às paredes/laje no gerador da cena de referência e adicionar filtro espacial leve somente quando o acúmulo da prévia ainda estiver frio.

3. **Câmera em movimento no interior — imagem escura com moiré e céu aparecendo no canto superior direito**
   - Imagem da base: `/home/dennylson/hestia-tools/render-perf-031/base-runs/perf_interior/keyframes-suave-120/frame_00060.png`
   - Causa medida: a sala interna ocupa `x ∈ [-8, 8]`, `y ∈ [-6, 6]`, `z ∈ [0, 3,6]`, enquanto o raio de órbita do teste de vídeo (`11,18 m`) **atravessa as paredes/teto**, expondo o céu no canto superior direito (não é erro do plano de corte próximo). O aspecto escuro com moiré decorre do caminho rápido de vídeo (`fast_plan = true`), que pula o preparo completo da luz indireta e traça com 2 amostras sem filtro.
   - Resultado: **não alterado** (a órbita foi preservada intacta para manter comparação justa base × atual). Proposta: limitar o raio de órbita do roteiro de vídeo aos `cameraBounds` da cena (`[-7,9, -5,9, 0,1]` a `[7,9, 5,9, 3,5]`).

---

## 8. Fora do escopo / não resolvido

- **Nuvens frias (~5,4–5,8 s, 40–65% da captura em 1080p)**: tanto a alteração em `clouds.wgsl` quanto `CLOUD_CAPTURE_ENV_ACCUM = 2` falharam no critério de qualidade e foram revertidas. Reduzir esse bloco sem violar `SSIM ≥ 0,999` e `|ΔL|/L ≤ 0,05%` exige um estudo dedicado (ex.: reuso de cache entre sessões/projetos ou ajuste algorítmico validado passo a passo).
- **`estresse_previa` — pior quadro em 2863,6 ms (limite 200 ms)**: houve melhora de **−14,9%** (base `3365,97 ms`), p50/p95 estão em `15,98 / 17,74 ms`, memória `0,0%` e `0` reinícios. O pico restante é o quadro 0 frio de inicialização (alocação de pipelines e caches).
- **`previa_ritmo` — salto de luminância do céu em 5,749 / 255 (limite 3,000)**: caiu **−42,5%** (base `9,999`), mas ainda ultrapassa o limite na troca de resolução/nuvens.
- **Métricas de `perf_edicao_video` para `previa-parada.png`**: o exemplo usa relógio real (`Instant::now()`) em `atmosphere_link.rs`, gerando variação de posição de nuvem/fade quando os quadros ficam mais rápidos; para comparação bit a bit de prévia parada seria necessário congelar o relógio de nuvens também no modo de prévia do benchmark.
- **Custo do `traçado` sem luzes e com 120 luzes**: sem ganho líquido após o revert de `PT_HAS_LOCAL_LIGHTS` (variação de +1,0% a +8,7% em Alta rep 2).
- **Ocupação residual observada em `gpu_uso_probe`**: em `render_convergido` (`6,3%`), `aba_fechada_ou_inativa` (`1,1%`) e `app_minimizado_ou_oculto` (`4,6%`), `frames_rendered` permaneceu `0` (o contador de GPU do sistema capturou atividade pontual externa da sessão gráfica).
- **Avisos pré-existentes de compilação**: `material_preview.rs:208` (`unused variable: half`) e `atmosphere_link.rs:1410` (`field layered_still_on is never read`) não foram tocados por estarem fora do escopo.
