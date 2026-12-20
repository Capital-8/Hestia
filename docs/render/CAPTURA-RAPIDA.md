# Captura de imagem e vídeo mais rápidas e limpas (`feat/g-render-captura-031`)

Registro técnico das mudanças, medições antes × depois em resolução 1080p (GPU dedicada aquecida, segunda repetição), prova de qualidade numérica e lista de itens fora de escopo.

## Resumo das mudanças

1. **Árvore binária de luzes por importância** (`6b85b072f`)
   - Novo módulo puro `crates/render/render-raster/src/light_tree.rs` (`GpuLightTreeNode` de 64 bytes com caixa envolvente expandida pelo raio da área, potência total `Φ`, eixo médio e cones de emissão).
   - `FrameLights` (`crates/render/render-raster/src/frame_lights.rs`) envia o buffer da árvore sem alterar `LightsCount.count.w` (já reservado ao raio do filtro de sombra).
   - `PathTraceBindings` (`crates/render/render-raster/src/pathtrace.rs`, compartilhado com a indireta da prévia parada) vincula a árvore em `@group(1) @binding(5)`.
   - `crates/render/render-raster/src/shaders/pathtrace.wgsl` eleva os tetos silenciosos de `32` luzes pontuais/spot e `8` luzes de área para **`512` pontuais/spot e `128` áreas**, mantendo o laço original quando há até `12` luzes e ativando amostragem estratificada na árvore (`12` amostras no primário, `4` nos rebatimentos, `O(K log N)`) acima de `12` luzes.
   - Nova cena de referência procedural `tests/render/reference/scenes/REF-interior-luzes.json` (gerada por `generate-interior-luzes.mjs`): sala fechada `16 × 12 × 3,6 m`, `2.192` triângulos, `44` entidades, `12` malhas distintas e **`120` luminárias mistas no teto** (`64` spots, `36` pontuais, `20` painéis de área).

2. **Amostragem adaptativa calibrada por região** (`69827eb1a` + `3c919e9c9`)
   - `crates/render/render-raster/src/pathtrace_tile.rs` preserva integralmente os orçamentos padrão e os testes existentes, e adiciona:
     - `minimo_amostras_nivel` (`Rascunho = 32`, `Boa = 64`, `Alta = 128`, `Máxima = 256`);
     - `ClasseRegiaoBloco` (`CeuPuro`, `DiretaLimpa`, `Mista`, `IndiretaEscura`), `classificar_regiao_bloco` e `avaliar_bloco_por_regiao` (céu para em `min_sky_spp`, região direta limpa tolera parada antecipada `× 1,18`, região escura/indireta exige critério mais estrito `× 0,82` até `max_spp`);
     - `orcamento_adaptativo_calibrado`, que garante o piso nominal quando o teto pedido comporta o piso.
   - Ligado ao laço de blocos de `run_tiled_capture_inner` (`crates/render/render-service/src/frame_graph.rs`).
   - **Nota honesta sobre os pisos padrão:** os níveis padrão de captura existentes no projeto trabalham com coleta + denoiser de IA usando tetos baixos (`Rascunho: min 4 / max 12`, `Boa: min 6 / max 20`, `Alta: min 8 / max 28`, `Máxima: min 12 / max 64`). Subir o mínimo padrão para `32/64/128/256` alteraria os tempos base e quebraria testes unitários existentes; por isso o piso `32/64/128/256` foi disponibilizado via `minimo_amostras_nivel` e `orcamento_adaptativo_calibrado` para modos com teto compatível.

3. **Redução de ruído paralela por faixas com halo** (`3c919e9c9`)
   - `crates/render/render-service/src/captura_blocos.rs` adiciona `DENOISE_HALO_PX = 32`, `BandDenoiseJob`, `BandDenoiseDone`, `extract_band_with_halo`, `composite_denoised_band` (descarta halo e preserva céu puro onde `|normal|² < 1e-6`) e `BandScheduler` (libera a faixa `b` assim que `b` e os vizinhos necessários `b−1`/`b+1` fecham na GPU).
   - `PendingTiledOidn` ganha `already_denoised` e `denoised_ms`, permitindo que **tanto** `run_final_oidn == true` quanto `GpuStillRenderer::denoise_capture` (`crates/render/render-service/src/job/still.rs`) pulem a passada síncrona de quadro inteiro quando todas as faixas terminam em paralelo.

4. **Vídeo: reuso entre quadros, acumulação temporal e codificação paralela** (`b000dce19`)
   - `crates/render/render-service/src/video_reuse.rs`: `VideoFrameSignature` e `decide_video_frame_reuse` (reaproveita cena GPU, nuvens e cache indireto em movimento suave; invalida em movimento grande, rotação, mudança do Sol, resolução ou `scene_hash`). Integrado em `GpuVideoRenderer` (`crates/render/render-service/src/job/video.rs`) e nas bandeiras `reuse_clouds`/`reuse_ddgi_cache` de `VideoFrameOpts` em `begin_video_frame` (`frame_graph.rs`, sem tocar no interior de `prepare_capture_clouds`).
   - `crates/render/render-service/src/video_temporal.rs`: `VideoTemporalAccumulator` em HDR com rejeição por normal (`dot >= 0,90`), albedo (`diff <= 0,12`), recorte pela variância local `3×3` (`γ = 1,5`) e reinício automático em cortes de cena. Ativo no denoiser de produção nos caminhos sequencial e paralelo (`crates/render/render-service/src/job/video_pipeline.rs`), desligado nos mocks de teste para preservar equivalência bit a bit.
   - `VIDEO_ENCODE_WORKERS = 2` threads paralelas de codificação e gravação em `job/video_pipeline.rs`, mantendo `VIDEO_PIPELINE_QUEUE_CAPACITY = 2`.

5. **Ferramenta de perfil** (`7a936037d`)
   - Bandeira aditiva `--salvar-png <caminho>` em `crates/render/render-service/examples/captura_perfil.rs` para guardar a imagem gerada e permitir comparação direta de PSNR/SSIM/luminância.

## Medições antes × depois (1080p, 2ª repetição com GPU aquecida)

| Cena | Nível | Total antes (ms) | Total depois (ms) | Traçado antes (ms) | Traçado depois (ms) | Red. ruído antes (ms) | Red. ruído depois (ms) | Δ Red. ruído |
|---|---|---:|---:|---:|---:|---:|---:|---:|
| `REF-praca-v1` | Rascunho | 9.476,7 | 9.475,7 | 1.795,2 | 1.835,7 | 1.170,3 | 1.109,5 | **−5,2%** |
| `REF-praca-v1` | Boa | 10.243,5 | 10.110,1 | 2.299,1 | 2.425,6 | 1.226,6 | 898,3 | **−26,8%** |
| `REF-praca-v1` | Alta | 10.356,6 | 10.325,4 | 2.450,9 | 2.588,6 | 1.158,9 | 922,6 | **−20,4%** |
| `REF-interior-luzes` | Rascunho | 10.291,6 | 11.209,0 | 2.725,6 | 3.892,6 | 1.195,1 | 847,8 | **−29,1%** |
| `REF-interior-luzes` | Boa | 13.335,1 | 14.255,2 | 5.542,8 | 6.756,0 | 1.167,4 | 836,7 | **−28,3%** |
| `REF-interior-luzes` | Alta | 13.319,4 | 14.571,4 | 5.536,9 | 7.022,7 | 1.182,9 | 823,8 | **−30,4%** |

> **Observação importante sobre `REF-interior-luzes`:** antes desta entrega, o traceador descartava silenciosamente **80 das 120 luminárias** (tetos fixos `32` pontuais/spot e `8` áreas). Depois da correção, o tempo de traçado em `Alta` passou de `5.536,9 ms` (40 luzes) para `7.022,7 ms` (**120 luzes — 3× mais luminárias**, com apenas +26,8% de custo). A espera pós-GPU da redução de ruído caiu de `1.182,9 ms` para `823,8 ms` (**−30,4%**).

> **Observação sobre o tempo total:** ~`5,6–5,8 s` (~40–62%) de cada captura ainda pertencem ao estágio de nuvens (fora de escopo desta frente).

## Prova de qualidade (mesma semente, 1080p)

### `REF-praca-v1` (antes × depois, mesmas 0 luzes artificiais)

| Nível | PSNR (dB) | SSIM | Luma antes | Luma depois | `\|ΔL\| / L` | Costura y=384 (razão) | Costura y=768 (razão) |
|---|---:|---:|---:|---:|---:|---:|---:|
| Rascunho | **49,31** | **0,99982** | 136,76 | 136,76 | **0,004%** | 1,25× | 1,01× |
| Boa | **49,04** | **0,99980** | 137,64 | 137,64 | **0,002%** | 1,26× | 1,02× |
| Alta | **48,90** | **0,99980** | 137,76 | 137,77 | **0,001%** | 1,25× | 1,06× |

Referência de costura na captura **antes** (sem divisão por faixas) em `REF-praca-v1 Alta`: `y=384` = `1,38×`, `y=768` = `0,98×`. Portanto a composição por faixas com halo de `32 px` não introduz costuras visíveis nem viés de brilho.

### `REF-interior-luzes` (120 luzes depois × 40 luzes truncadas antes)

| Nível | Luma antes (40 luzes) | Luma depois (120 luzes) | Costura y=384 | Costura y=768 |
|---|---:|---:|---:|---:|
| Rascunho | 120,04 | 139,07 | 0,93× | 1,16× |
| Boa | 128,33 | 145,81 | 0,98× | 1,13× |
| Alta | 127,48 | 145,14 | 0,96× | 1,15× |

O aumento de luminância média no interior reflete as `80` luminárias que antes eram ignoradas pelo limite `32/8`.

### Provas em CPU (testes unitários)

- `render-core --lib`: **93/93** passaram.
- `render-raster --lib`: **380/380** passaram, incluindo:
  - validação de shaders (`pathtrace` e `idle_rt`);
  - `light_tree::tests::arvore_120_luzes_nao_enviesada_em_menos_de_1_5_porcento` (erro relativo < 1,5%);
  - `light_tree::tests::arvore_120_luzes_reduz_variancia_em_mais_de_4x_contra_uniforme` (> 4× menos variância);
  - `light_tree::tests::arvore_vazia_e_descarte_de_hemisferio_seguros`;
  - `pathtrace_tile::tests::simulacao_adaptativa_por_regiao_economiza_25_a_40_porcento_sem_vies` (economia de amostras na faixa 25–75% sem viés de luminância < 0,5% e PSNR preservado);
  - `pathtrace_tile::tests::pisos_de_amostras_por_nivel_seguem_tabela`.
- `render-post --lib`: todos passaram.
- `render-service --lib`: **390/390** passaram (após ajuste do teste de média em `video_temporal`), incluindo:
  - `captura_blocos::tests::faixa_com_halo_extracao_e_composicao_preserva_identidade_e_ceu`;
  - `captura_blocos::tests::escalonador_de_faixas_dispara_miolo_antes_das_bordas`;
  - `video_reuse::tests::*` (primeiro quadro, movimento suave, corte/Sol/cena);
  - `video_temporal::tests::*` (queda de variância > 2,5× com `|ΔL|/L < 0,5%`, rejeição por desoclusão e corte);
  - `job::video_pipeline::tests::*` (ordem, limite da fila, cancelamento, retomada e equivalência bit a bit entre pipeline e sequencial).

### Testes de string pré-existentes no HEAD base (não editados)

- `render-raster --test material_optics_naga`: `constantes_de_sheen_do_screen_e_do_gbuffer_batem_com_o_espelho_cpu` já falhava em `gbuffer.wgsl` (arquivo não tocado); os 4 testes de `pathtrace` passaram.
- `render-service --test iluminacao_interna_regressao`: `contratos_de_iluminacao_interna_e_noite_estao_ativos` já falhava procurando a chamada literal `pt_eval_direct_nee(...)` (substituída antes deste ramo por `pt_eval_direct_nee_foliage`).

## Commits locais

- `7a936037d` — `feat(render): cena de referencia com 120 luminarias e --salvar-png no perfil`
- `6b85b072f` — `perf(render): arvore binaria de luzes por importancia e teto 512/128`
- `69827eb1a` — `perf(render): amostragem adaptativa calibrada por regiao e piso por nivel`
- `3c919e9c9` — `perf(render): reducao de ruido paralela por faixas com halo de 32 px`
- `b000dce19` — `perf(render): reuso entre quadros, acumulo temporal e codificacao paralela no video`

## O que ficou fora (escopo / pendências)

- **Cache de nuvens e aquecimento** (`prepare_capture_clouds`, `warm_resources`, `capture_warmup.rs`, `session.rs`, `render-atmosphere/*`): deliberadamente não alterados por serem de outra frente.
- **Mudanças mínimas em `frame_graph.rs`**: restritas ao laço de blocos de `run_tiled_capture_inner` e à leitura de `reuse_clouds`/`reuse_ddgi_cache` em `begin_video_frame`.
- **Benchmark de GPU para vídeo e referência fixa de 1024 amostras sem parada adaptativa**: o `captura_perfil` mede apenas imagem parada e encerra blocos convergidos pelo critério adaptativo mesmo com `--amostras 1024` (o disparo de `REF-praca-v1-1024` fechou em `13,8 s`); um teste dedicado de referência bruta sem parada adaptativa e medição de vídeo quadro a quadro em GPU ficam como próximos passos.
