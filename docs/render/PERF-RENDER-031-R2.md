# Relatório de Desempenho de Render — Rodada 2 (`feat/g-render-perf-031`)

Base original (B1): `cc7b1def7` · Base 2 (B2, fim da rodada 1): `18984f1e4` · Cabeça final (antes deste commit de documentação): `437997f68`  
Pasta de trabalho: `/home/dennylson/hestia-ssd/g-render-perf`  
Artefatos de medição (fora do repositório): `~/hestia-tools/render-perf-031/`

## 1. Ambiente, controle de carga e prova de binários distintos

- **Hardware de teste**: GPU dedicada de 8 GiB, CPU com 28 threads lógicas e 23 GiB de memória principal compartilhada.
- **Isolamento**: um único processo de GPU por vez; compilação com `nice -n 15 ionice -c3`, `CARGO_BUILD_JOBS=8` e diretório de build externo `$HOME/.cache/hestia-render-target-perf`.
- **Cenas medidas (4)**:
  1. `tests/render/reference/scenes/REF-praca-v1.json` (exterior, 0 luzes artificiais, nuvens ativas);
  2. `tests/render/reference/scenes/REF-interior-luzes.json` (sala fechada 16×12×3,6 m, 120 luzes artificiais: 64 spots, 36 pontuais e 20 áreas);
  3. `tests/render/reference/scenes/REF-praca-heavy.json` (exterior com geometria maior);
  4. `/home/dennylson/hestia-tools/banco/cena8/` (projeto de móveis com `cena.json`, `settings.json` e `camera.json`).
- **Comparação com duas bases**: `base/` e `base-runs/` (B1, `cc7b1def7`, repetição 2 de `PERF-RENDER-031.md`); `base2/` e `base2-runs/` (B2, `18984f1e4`, repetição 2 congelada no início da rodada 2); `atual2-runs/` (A2, `437997f68`, mediana de 3 repetições para capturas frias, `previa_ritmo` e `estresse_previa`).

### Conferência `md5sum` (`base` × `base2` × `atual2`)

Todos os 7 binários de medição são distintos entre B1, B2 e A2:

| Exemplo | `md5sum` base (B1) | `md5sum` base 2 (B2) | `md5sum` atual 2 (A2) |
|---|---|---|---|
| `captura_perfil` | `130aee18a3cb6b1adabfe5c6dfd2de41` | `e71709b6e4400d069f15e4c7941336ad` | `c6a0d755eb4a9e0db100f760687ce38f` |
| `custo_previa` | `1552c4bfee85c46b93ca064de2d4e90f` | `c418446289299e60b6531a6c30bbcd35` | `39ef2c3454964b2b583e1144411e930e` |
| `estresse_previa` | `e3862297531b755776d720dcecebb0d1` | `05f4da88a25ba0ca011b208539b8c2db` | `25d821eb0c89bc4134fa456b3865e771` |
| `gpu_uso_probe` | `71f25def86d69cea7a5c720037b28d4e` | `4e2780a88b36c4690a7d9a072e56df38` | `dd70f28918a2c82ce0d8ddd0cca759e` |
| `perf_edicao_video` | `4543c7d1b1a3862b63ea2b6a5fdebe41` | `4e403b567ffd59fe85aa9b7437cda457` | `cae295824b625eb3856c368a6381edbb` |
| `previa_ritmo` | `22acd3879215efb8e4dd9a0ce661f6c6` | `ae15d249a2d2ceeaa5dc9280180b356f` | `2d441ffcef98e6b144035438254f4fc1` |
| `video_bench` | `a5b2d8f3d1605ee20ecb6ec2bd07115d` | `46e0c786af15ae6a832380ac6905189e` | `e96cf401560dc2e7441b04592f8c9a58` |

### Registro de `uptime` e carga de CPU por bloco (`atual2-runs/run_log.txt`)

A execução completa de 32 blocos levou ~16 min (`18:08:29`–`18:24:34`). Na maior parte dos blocos a carga de 1 min ficou entre `2,75` e `7,70`; em 6 blocos houve pico transitório acima de `8,0` devido a outros processos da máquina (`cap_miss_interior_Alta` `9,17`, `cap_miss_heavy_Alta` `10,03`, `perf_heavy` `8,70`, `perf_cena8` `9,77`, `video1080_praca_off` `9,34`, `video1080_interior_off` `9,60`). Todos os tempos abaixo devem ser reconfirmados com a máquina quieta para a decisão final.

| Bloco | Hora | `load average` (1m / 5m / 15m) |
|---|---|---|
| `cap_miss_praca_Alta` | `18:08:29` | `6,95 / 8,45 / 10,25` |
| `cap_miss_interior_Alta` | `18:09:01` | `9,17 / 8,86 / 10,32` |
| `cap_miss_heavy_Alta` | `18:09:47` | `10,03 / 9,17 / 10,36` |
| `cap_miss_cena8_Alta` | `18:10:21` | `7,23 / 8,53 / 10,10` |
| `cap_hit_praca_Alta` | `18:11:01` | `5,69 / 7,94 / 9,83` |
| `cap_hit_interior_Alta` | `18:11:36` | `5,34 / 7,55 / 9,62` |
| `cap_hit_heavy_Alta` | `18:12:21` | `3,60 / 6,74 / 9,25` |
| `cap_hit_cena8_Alta` | `18:12:52` | `4,55 / 6,66 / 9,14` |
| `cap_hit_praca_Rascunho` | `18:13:09` | `4,30 / 6,50 / 9,05` |
| `cap_hit_praca_Boa` | `18:13:24` | `4,82 / 6,51 / 9,01` |
| `cap_hit_praca_Maxima` | `18:13:42` | `4,33 / 6,29 / 8,89` |
| `cap_fast_praca_Alta` | `18:14:00` | `4,01 / 6,09 / 8,76` |
| `cap_app_praca_Alta` | `18:14:25` | `4,06 / 5,94 / 8,64` |
| `cap_app_interior_Alta` | `18:14:38` | `3,66 / 5,79 / 8,56` |
| `cap_app_heavy_Alta` | `18:15:00` | `3,19 / 5,51 / 8,39` |
| `cap_app_cena8_Alta` | `18:15:14` | `3,08 / 5,41 / 8,33` |
| `previa_ritmo_r1` / `r2` / `r3` | `18:15:25`–`18:15:37` | `3,55` / `3,47` / `3,28` |
| `custo_previa` | `18:15:43` | `3,09 / 5,20 / 8,17` |
| `estresse_previa_r1` / `r2` / `r3` | `18:15:59`–`18:17:03` | `3,48` / `3,18` / `2,75` |
| `gpu_uso_probe` | `18:17:34` | `2,95 / 4,52 / 7,59` |
| `perf_praca` | `18:18:37` | `6,24 / 5,18 / 7,61` |
| `perf_interior` | `18:19:42` | `4,45 / 4,84 / 7,33` |
| `perf_heavy` | `18:20:39` | `8,70 / 5,92 / 7,55` |
| `perf_cena8` | `18:20:44` | `9,77 / 6,18 / 7,63` |
| `video1080_praca_off` / `on` | `18:20:50` / `18:22:02` | `9,34` / `7,70` |
| `video1080_interior_off` / `on` | `18:22:45` / `18:23:54` | `9,60` / `7,66` |

---

## 2. Commits da rodada 2 e experimentos isolados/revertidos

| Commit | Tipo | Descrição |
|---|---|---|
| `9e707c88e` | Perf (Item 1) | Novo módulo `cloud_cache_disk.rs` (cabeçalho `HESTCC01`, integridade por FNV-1a, hash do shader `clouds.wgsl`, gravação atômica `.part`→`rename`, limite LRU de 8 arquivos, chave incluindo `visible_mask_hash`, controle `HESTIA_CLOUD_DISK_CACHE=0`). Reúso entre os 4 níveis de qualidade (`Rascunho`–`Máxima`) e entre sessões. |
| `b47cd57b2` | Perf (Item 1) | Variante A em `clouds.wgsl` (`density_cheap_w` e `density_at_filtered_w` reaproveitando `weather(p)`): bit a bit igual e `−16,3%` no assado frio de nuvens. |
| `c91074fd7` | Perf opcional (Item 1) | Variante separada `HESTIA_CLOUDS_FAST=1` (desligada por padrão): 2 passadas de nuvens na captura em vez de 4, propagada também para `encode_sky` (evitando assado duplo). |
| `d34ecb73b` | Medição (Item 7) | Flag `--congelar-nuvens` em `perf_edicao_video.rs` + `set_freeze_preview_cloud_clock` em `AtmosphereLink` e `FrameGraph` (padrão `false`; não altera o app). |
| `fc9871069` | Medição (Item 8) | Janela de controle de 10 s zero-submissão (`controle_sem_app`, antes de abrir contexto gráfico) e janelas ociosas de 10 s em `gpu_uso_probe.rs`. |
| `0fb7b9ae9` | Medição (Item 3) | Limitação da órbita de vídeo aos `cameraBounds` da sala (margem `0,55 m`) e flags `--video-w`, `--video-h`, `--video-final`, `--so-video` em `perf_edicao_video.rs`. |
| `b9eb5b3df` | Perf (Item 3) | `adaptive_video_frame_samples` em `video_reuse.rs` e integração em `video_pipeline.rs` (`HESTIA_VIDEO_ADAPTIVE_SPP=0` desativa; padrão ligado). |
| `b594ef516` | Perf (Item 4) | `FrameGraph::warm_preview_resources` + métricas `quadro 0` e `p99` em `estresse_previa.rs`. |
| `403108f5f` | Perf (Item 5) | Limite da rajada DDGI no aquecimento da prévia parada (`preview_stationary_ddgi_budget`). |
| `437997f68` | Perf (Item 5) | Ajuste do orçamento DDGI da prévia parada com `> 12` luzes para `(32, 64)`. |

### Isolamento das 3 otimizações de `clouds.wgsl` revertidas na rodada 1

Cada alteração de `6fbfd5030` foi isolada individualmente (com `HESTIA_CLOUD_DISK_CACHE=0`):

| Variante | Descrição | Qualidade (`praca`, 1080p) | `CLOUD_PREP poll_ms` | Decisão |
|---|---|---|---|---|
| **A** | Reuso de `weather(p)` (`density_cheap_w` / `density_at_filtered_w`) | Bit a bit igual (`99,99 dB`, `SSIM = 1,00000`, `\|ΔL\|/L = 0,0000%`) | `5537,1 → 4632,1 ms` (**−16,3%**) | **Mantida (`b47cd57b2`)** |
| **B** | Reuso de `prev_density` em `light_tau` | Bit a bit igual (`99,99 dB`, `SSIM = 1,00000`, `\|ΔL\|/L = 0,0000%`) | `5537,1 → 5537,9 ms` (**sem ganho**) | **Descartada** |
| **C** | Saída antecipada em `cloud_shadow_at` (`tau * CLOUD_SHADOW_STRENGTH > 7.5`) | `PSNR = 52,47 dB`, `SSIM = 0,99809`, `\|ΔL\|/L = 0,2624%` | — | **Rejeitada (causa única do desvio de `0,2624%` da rodada 1)** |

---

## 3. Resultados antes × depois (B1 × B2 × A2)

### 3.1 Captura fria (1080p — parede e perfil; B1/B2 rep 2, A2 mediana de 3 repetições)

| Cena | Nível | Modo A2 | Parede B1 → B2 → A2 (ms) | Δ A2 vs B1 / B2 | Perfil B1 → B2 → A2 (ms) | `nuvens` B1 → B2 → A2 (ms) | `traçado` B1 → B2 → A2 (ms) |
|---|---|---|---|---:|---|---|---|
| `REF-praca-v1` | Alta | `miss` | 11445,5 → 10540,8 → **9375,2** | **−18,1% / −11,1%** | 12462,7 → 12602,9 → **8949,6** | 7920,3 → 8084,1 → **4966,3** | 2686,4 → 2762,6 → **2481,1** |
| `REF-praca-v1` | Alta | `hit` | 11445,5 → 10540,8 → **4681,8** | **−59,1% / −55,6%** | 12462,7 → 12602,9 → **4350,1** | 7920,3 → 8084,1 → **321,2** | 2686,4 → 2762,6 → **2529,5** |
| `REF-interior-luzes` | Alta | `miss` | 15378,6 → 14821,9 → **14059,3** | **−8,6% / −5,1%** | 16844,1 → 16591,8 → **13639,4** | 7747,2 → 7708,8 → **4765,3** | 6987,5 → 7085,3 → 7098,4 |
| `REF-interior-luzes` | Alta | `hit` | 15378,6 → 14821,9 → **9339,8** | **−39,3% / −37,0%** | 16844,1 → 16591,8 → **9010,7** | 7747,2 → 7708,8 → **328,6** | 6987,5 → 7085,3 → 7122,5 |
| `REF-praca-heavy` | Alta | `miss` | 11861,7 → 11040,6 → **10169,4** | **−14,3% / −7,9%** | 13007,6 → 12805,8 → **9794,2** | 7596,2 → 7589,2 → **4612,7** | 3587,3 → 3725,1 → **3556,3** |
| `REF-praca-heavy` | Alta | `hit` | 11861,7 → 11040,6 → **5648,4** | **−52,4% / −48,8%** | 13007,6 → 12805,8 → **5319,3** | 7596,2 → 7589,2 → **321,1** | 3587,3 → 3725,1 → **3538,9** |
| `cena8` | Alta | `miss` | 9227,0 → 8543,1 → **7751,9** | **−16,0% / −9,3%** | 9955,1 → 9732,3 → **6896,8** | 6805,5 → 6785,4 → **3966,4** | 1730,2 → 1718,6 → 1827,0 |
| `cena8` | Alta | `hit` | 9227,0 → 8543,1 → **4344,7** | **−52,9% / −49,1%** | 9955,1 → 9732,3 → **3893,2** | 6805,5 → 6785,4 → **795,4** | 1730,2 → 1718,6 → 1733,5 |
| `REF-praca-v1` | Rascunho | `hit` | 11217,9 → 9814,2 → **3791,0** | **−66,2% / −61,4%** | 12799,1 → 11462,3 → **3481,2** | 8270,7 → 7991,3 → **402,3** | 1967,9 → 2002,9 → **1848,4** |
| `REF-praca-v1` | Boa | `hit` | 11297,5 → 10423,1 → **4499,6** | **−60,2% / −56,8%** | 12454,5 → 12255,9 → **4070,5** | 8036,9 → 8004,3 → **320,2** | 2503,2 → 2486,3 → **2265,8** |
| `REF-praca-v1` | Máxima | `hit` | 11601,7 → 10630,5 → **4705,3** | **−59,4% / −55,7%** | 12327,9 → 12346,6 → **4356,0** | 7911,7 → 8001,3 → **407,0** | 2627,9 → 2668,2 → **2502,8** |
| `REF-praca-v1` | Alta | `fast`* | 11445,5 → 10540,8 → **7034,3** | **−38,5% / −33,3%** | 12462,7 → 12602,9 → **6693,5** | 7920,3 → 8084,1 → **2692,3** | 2686,4 → 2762,6 → **2534,2** |

*\*Nota: na linha `fast`, `HESTIA_CLOUDS_FAST=1` (commit `c91074fd7`, desligada por padrão) foi medida sem cache em disco para isolar o efeito das 2 passadas em vez de 4 (`nuvens` −66,0% vs perfil B1 / −66,7% vs B2). O tempo de parede de B1/B2 corresponde ao `execução 2/2` de `PERF-RENDER-031.md`, enquanto a coluna `Perfil` usa a repetição 1 (que inclui o assado frio inicial de `nuvens` no JSON); os números de `CLOUD_PREP` isolados em A2 confirmam o mesmo corte: `miss` `poll_ms = 4640,4 ms` (`praca`), `4467,3 ms` (`interior`), `4298,8 ms` (`heavy`), `3706,5 ms` (`cena8`); `hit` `steps = 0`, `ms = 172,5 / 158,7 / 157,8 / 160,4 ms`.*

### 3.2 Detalhamento por etapa — A2 (Alta 1080p, mediana de 3 repetições)

| Etapa | `praca` miss / hit (ms) | `interior` miss / hit (ms) | `heavy` miss / hit (ms) | `cena8` miss / hit (ms) | `praca` `fast` (ms) |
|---|---:|---:|---:|---:|---:|
| `cena` | 0,11 / 0,11 | 0,08 / 0,08 | 0,08 / 0,10 | 0,13 / 0,13 | 0,11 |
| `pipelines` | 242,78 / 199,67 | 222,66 / 183,65 | 211,98 / 191,37 | 184,48 / 217,68 | 188,22 |
| `nuvens` | 4966,26 / **321,22** | 4765,28 / **328,62** | 4612,70 / **321,07** | 3966,41 / **795,36** | **2692,28** |
| `luz indireta` | 474,23 / 407,96 | 551,19 / 444,90 | 485,87 / 401,43 | 412,09 / 366,42 | 466,12 |
| `prévia granulada` | 140,76 / 131,92 | 260,28 / 236,94 | 145,18 / 136,22 | 94,23 / 73,51 | 135,18 |
| `texturas e malhas` | 0,19 / 0,17 | 0,54 / 0,50 | 0,47 / 0,41 | 0,30 / 0,28 | 0,18 |
| `bvh` | 0,17 / 0,15 | 0,19 / 0,17 | 9,50 / 7,93 | 0,72 / 0,62 | 0,17 |
| `nevoa` | 162,52 / 131,78 | 166,01 / 143,09 | 163,41 / 138,40 | 163,01 / 141,46 | 163,12 |
| `traçado` | 2481,08 / 2529,51 | 7098,38 / 7122,53 | 3556,30 / 3538,86 | 1827,03 / 1733,54 | 2534,22 |
| `reducao_ruido` | 452,65 / 463,93 | 535,52 / 491,43 | 498,60 / 522,23 | 200,40 / 464,64 | 479,68 |
| `pos_processamento` | 32,42 / 31,70 | 30,82 / 33,05 | 31,95 / 32,06 | 30,84 / 32,12 | 31,95 |
| `codificacao` | 22,66 / 22,67 | 23,77 / 23,78 | 22,78 / 22,37 | 23,02 / 23,26 | 22,77 |
| `gravacao` | 1,60 / 1,59 | 1,49 / 1,48 | 1,58 / 1,58 | 1,47 / 1,46 | 1,62 |
| `miniatura` | 5,29 / 5,18 | 5,20 / 5,30 | 5,26 / 5,25 | 5,17 / 5,19 | 5,30 |
| **Total perfil** | 8949,64 / **4350,12** | 13639,40 / **9010,67** | 9794,19 / **5319,31** | 6896,76 / **3893,16** | **6693,53** |

*(Os valores individuais de `execução` 1/2/3 em `miss` mostram a diferença entre a 1ª execução a frio de sessão e as 2 seguintes: `praca` `[11828,0, 9314,8, 9375,2]`, `interior` `[16303,5, 14059,3, 13944,4]`, `heavy` `[12292,7, 10047,2, 10169,4]`, `cena8` `[10137,7, 7640,2, 7751,9]`.)*

### 3.3 Captura modo app (`--modo app`, Alta 1080p)

| Cena | Aquecimento B1 → B2 → A2 (ms) | Cap 1 B1 → B2 → A2 (ms) | Δ Cap 1 vs B1 / B2 | Cap 2 B1 → B2 → A2 (ms) | Δ Cap 2 vs B1 / B2 |
|---|---|---|---:|---|---:|
| `REF-praca-v1` | 6395,0 → 6430,7 → **833,2 (−87,0%)** | 5579,7 → 4469,9 → **3886,9** | **−30,3% / −13,0%** | 4794,6 → 3972,8 → **3607,4** | **−24,8% / −9,2%** |
| `REF-interior-luzes` | 6166,6 → 6167,5 → **844,5 (−86,3%)** | 9478,8 → 9029,4 → **8528,0** | **−10,0% / −5,6%** | 9135,8 → 8571,4 → **8199,5** | **−10,2% / −4,3%** |
| `REF-praca-heavy` | 5968,4 → 6138,7 → **858,0 (−86,0%)** | 6043,5 → 5315,7 → **4812,5** | **−20,4% / −9,5%** | 5548,3 → 4905,9 → **4491,8** | **−19,0% / −8,4%** |
| `cena8` | 5261,0 → 5349,2 → **831,0 (−84,5%)** | 4396,7 → 3386,6 → **3011,2** | **−31,5% / −11,1%** | 4001,9 → 3196,6 → **2912,5** | **−27,2% / −8,9%** |

### 3.4 Prévia interativa (`previa_ritmo`, `custo_previa`, `perf_edicao_video`)

#### `previa_ritmo` (1920×1080, 240 quadros + 60 aquecimento; A2 em 3 repetições)

| Métrica | B1 | B2 | A2 (r1 / r2 / r3) | Mediana A2 vs B1 / B2 |
|---|---:|---:|---|---:|
| FPS mediano | 166,5 | 187,4 | 241,1 / 253,6 / **250,4** | **+50,4% / +33,6%** |
| Quadro p50 (ms) | 6,01 | 5,34 | 4,15 / 3,94 / **3,99** | **−33,6% / −25,3%** |
| Quadro p95 (ms) | 41,90 | 41,49 | 39,26 / 39,82 / **39,78** | **−5,1% / −4,1%** |
| Pior quadro (ms) | 47,08 | 47,22 | 46,26 / 45,96 / **46,48** | −1,3% / −1,6% |
| Maior salto do céu (limite 3,0) | 9,999 | 5,749 | 4,622 / 3,932 / **3,792** | Ainda FALHA (ver seção 5) |

#### `custo_previa` (`cena8`, 1280×720, sem efeitos)

| Escala | Quadro p50 / p95 (B1 → B2 → A2) | Isolado até o pixel p50 (B1 → B2 → A2) | Δ Isolado vs B1 / B2 |
|---|---|---|---:|
| `0,5` | 2,65/14,01 → 2,76/13,66 → **2,36**/13,72 ms | 7,12 → 6,91 → **3,88 ms** | **−45,5% / −43,8%** |
| `1,0` | 5,74/36,90 → 5,34/36,50 → **4,77/35,55 ms** | 16,15 → 13,99 → **10,43 ms** | **−35,4% / −25,4%** |

*(Com efeitos em escala `1,0`: `lente 0,15` p50 `4,71 ms` / isolado `10,49 ms`; `raios 0,8` p50 `4,67 ms` / isolado `10,27 ms`; `lente + raios` p50 `4,69 ms` / isolado `10,62 ms`.)*

#### `perf_edicao_video` (prévia 1280×720, movimento 640×360, `--congelar-nuvens`)

| Cena | Parada p50/p95 (B1 → B2 → A2, ms) | Movimento p50/p95 (ms) | Edição luz p50/p95 (ms) | Edição material p50/p95 (ms) | Troca de cena (MiB) |
|---|---|---|---|---|---|
| `REF-praca-v1` | 5,71/100,18 → 4,36/101,13 → **3,78/74,65** | 3,24/4,42 → 2,64/9,27 → **2,23/8,66** | 31,79/34,53 → 30,27/33,37 → **22,02/24,20** | 14,31/33,93 → 13,43/30,83 → **10,82/22,71** | `[307,328]×3` |
| `REF-interior-luzes` | 4,53/132,28 → 4,61/134,37 → 5,38/**105,85** | 3,35/21,56 → 3,48/21,21 → **3,38/20,05** | 39,08/40,79 → 39,94/41,74 → **34,44/35,47** | 28,50/42,00 → 29,00/40,75 → **27,14/37,66** | `[360,381]×3` |
| `REF-praca-heavy` | 4,01/65,62 → 3,89/65,60 → 4,40/**51,25** | 2,74/10,47 → 2,29/10,68 → 3,28/**4,16** | 21,18/23,17 → 20,05/22,67 → **17,74/20,67** | 15,49/23,85 → 14,81/22,49 → **14,17/19,71** | `[307,329]×3` |
| `cena8` | 6,02/44,73 → 4,18/47,87 → 4,47/**44,06** | 3,20/13,83 → 3,15/13,63 → **2,85**/13,76 | 17,17/23,73 → 17,44/23,28 → **16,85/22,98** | 19,48/20,80 → 18,46/20,05 → **17,30/19,21** | `[360,381]×3` |

### 3.5 Vídeo: 720p (120 quadros) e 1080p em movimento (120 quadros)

#### `perf_edicao_video` — 720p, 120 quadros (`suave-120` e `brusco-120`)

| Cena / Trajetória | Tempo total B1 → B2 → A2 (s) | Δ vs B1 / B2 | FPS A2 | Gravação total (B1 → B2 → A2, ms) | `salto_max` (B1 → B2 → A2) | `salto_corte` / `pos_corte` (A2) |
|---|---|---:|---:|---|---|---|
| `praca` `suave-120` | 60,16 → 57,07 → **26,01** | **−56,8% / −54,4%** | 4,61 | 41408,1 → 961,6 → 938,2 | 12,11 → 0,09 → 0,23 | 0,00 / 0,00 |
| `praca` `brusco-120` | 59,26 → 58,27 → **30,96** | **−47,8% / −46,9%** | 3,88 | 43118,5 → 75,6 → 605,4 | 12,12 → 0,44 → 0,69 | 0,69 / 0,03 |
| `interior` `suave-120` | 60,67 → 56,53 → **25,56** | **−57,9% / −54,8%** | 4,70 | 26345,8 → 85,9 → 764,3 | 54,61 → 58,88 → **0,25** | 0,00 / 0,02 |
| `interior` `brusco-120` | 56,45 → 54,86 → **21,76** | **−61,5% / −60,3%** | 5,51 | 29405,1 → 174,7 → 593,3 | 98,25 → 58,44 → **10,11** | 10,11 / 0,16 |

*(No `interior`, a limitação da órbita aos `cameraBounds` da sala com margem `0,55 m` impediu a câmera de atravessar paredes/teto e derrubou `salto_max` em `suave-120` de `54,61 / 58,88` para **`0,25`**.)*

#### Vídeo 1080p, 120 quadros em movimento (`HESTIA_VIDEO_ADAPTIVE_SPP=0` vs `=1`, meta −20%)

| Cena | Desligado (`=0`, 2 spp fixo) | Ligado (`=1`, adaptativo) | Variação | `gpu_ociosa` (`=0 → =1`, ms) | `salto_max` (`=0 → =1`) |
|---|---|---|---|---|---|
| `REF-praca-v1` | 69,62 s (1,72 fps, 0,580 s/q) | **42,03 s (2,85 fps, 0,350 s/q)** | **−39,6%** | 47,9 → 37,7 | 0,10 → 0,24 |
| `REF-interior-luzes` | 67,46 s (1,78 fps, 0,562 s/q) | **39,45 s (3,04 fps, 0,329 s/q)** | **−41,5%** | 52,4 → 52,1 | 0,19 → 0,24 |

### 3.6 Estresse da prévia (`estresse_previa`, 30 min simulados, 300 luzes, 1280×720)

| Execução | Aquecimento pré-laço (ms) | `quadro 0` (ms) | `p50` / `p95` / `p99` (ms) | `pior` / `pior após q0` (ms) | Memória GPU (crescimento) | Reinícios | Resultado |
|---|---:|---:|---|---|---:|---:|---|
| B1 (`cc7b1def7`) | — | — | 16,66 / 18,46 / — | 3365,97 / — | 321,0 MiB (`0,0%`) | 0 | FALHA (> 200 ms) |
| B2 (`18984f1e4`) | — | — | 15,98 / 17,74 / — | 2863,60 / — | 321,0 MiB (`0,0%`) | 0 | FALHA (> 200 ms) |
| A2 `r1` | 2564,86 | **8,74** | **15,33 / 16,76 / 18,05** | **24,87 / 24,87** | 321,0 MiB (`0,0%`) | 0 | **APROVADO** |
| A2 `r2` | 2566,39 | **8,63** | **15,35 / 16,64 / 17,37** | **22,98 / 22,98** | 321,0 MiB (`0,0%`) | 0 | **APROVADO** |
| A2 `r3` | 2541,67 | **8,51** | **15,37 / 16,78 / 17,60** | **31,28 / 31,28** | 321,0 MiB (`0,0%`) | 0 | **APROVADO** |

Mediana do pior quadro caiu de `3365,97 ms` (B1) / `2863,60 ms` (B2) para **`24,87 ms`** (**−99,3% vs B1, −99,1% vs B2**), bem abaixo do limite de `200 ms`.

### 3.7 Ocupação de GPU parada com controle zero-submissão (`gpu_uso_probe`, `cena8`)

| Estado | Duração (s) | `ticks` | `frames_rendered` | `gpu_avg` / `med` / `max` (A2) | B1 `gpu_avg` | B2 `gpu_avg` |
|---|---:|---:|---:|---|---:|---:|
| `controle_sem_app` *(zero contexto gráfico)* | 10,0 | 0 | **0** | 5,9% / 0% / 55% | — | — |
| `visivel_convergindo` | 4,0 | 72 | 25 | 29,4% / 1% / 100% | 23,4% | 29,1% |
| `render_convergido` | 10,0 | 622 | **0** | 11,2% / 0% / 79% | 0,0% | 6,3% |
| `aba_fechada_ou_inativa` | 10,0 | 333 | **0** | 8,5% / 0% / 69% | 0,0% | 1,1% |
| `app_minimizado_ou_oculto` | 10,0 | 333 | **0** | 11,8% / 1% / 65% | 0,0% | 4,6% |
| `retomada_apos_pausa` | 1,0 | 52 | 13 | 55,7% / 100% / 100% | 45,7% | 48,0% |

`CONVERGE_WAIT`: `elapsed_s=15,79`, `warm_frames=232`, `converged=true`, `aguardando_leitura=false`. Como `controle_sem_app` (rodado antes de abrir qualquer contexto gráfico) já registrou `gpu_avg=5,9%` / `gpu_max=55%` (`med=0%`) e todos os estados ociosos mantiveram `frames_rendered = 0`, a atividade residual medida nos contadores de sistema decorre do compositor/outros processos gráficos da sessão, e não de submissões do renderizador.

---

## 4. Provas de qualidade (`comparar.py` e `comparacoes2/`)

Critério estrito de captura parada (1080p, mesma semente): `PSNR ≥ 45 dB`, `SSIM ≥ 0,999`, `|ΔL|/L ≤ 0,05%`, variância regional sem aumento, costura `y=384` / `y=768 ≤ 1,30×`.  
Exceção opcional só para nuvens (`HESTIA_CLOUDS_FAST=1`, desligada por padrão): `PSNR ≥ 50 dB`, `SSIM ≥ 0,998`, `|ΔL|/L ≤ 0,3%`.

### 4.1 Capturas estáticas (14/14 aprovadas no critério estrito)

| Comparação | PSNR (dB) | SSIM | \|ΔL\|/L | Costura 384 / 768 | `var_sky` (ref → A2) | `var_dark` (ref → A2) | `var_edge` (ref → A2) | Status |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `praca_miss_Alta` vs B2 | 99,99 | 1,00000 | 0,0000% | 0,96× / 1,04× | 851,97 → 851,97 | 1,04 → 1,04 | 746,69 → 746,69 | **OK** |
| `praca_hit_Alta` vs B2 | 99,99 | 1,00000 | 0,0000% | 0,96× / 1,04× | 851,97 → 851,97 | 1,04 → 1,04 | 746,69 → 746,69 | **OK** |
| `praca_hit_Alta` vs B1 | 70,65 | 0,99996 | 0,0000% | 0,96× / 1,04× | 851,98 → 851,97 | 1,00 → 1,04 | 747,34 → 747,44 | **OK** |
| `praca_hit_Rascunho` vs B2 | 99,99 | 1,00000 | 0,0000% | 0,96× / 1,00× | 857,30 → 857,30 | 3,27 → 3,27 | 748,58 → 748,58 | **OK** |
| `praca_hit_Boa` vs B2 | 99,99 | 1,00000 | 0,0000% | 0,96× / 1,02× | 852,20 → 852,20 | 7,18 → 7,18 | 758,62 → 758,62 | **OK** |
| `praca_hit_Maxima` vs B2 | 99,99 | 1,00000 | 0,0000% | 0,96× / 1,04× | 851,97 → 851,97 | 1,00 → 1,00 | 748,95 → 748,95 | **OK** |
| `praca_fast_Alta` vs B2 *(opcional)* | 63,44 | 0,99972 | 0,0002% | 0,96× / 1,04× | 851,97 → 851,63 | 1,04 → 1,00 | 746,69 → 746,20 | **OK** |
| `interior_hit_Alta` vs B2 | 99,99 | 1,00000 | 0,0000% | 0,98× / 1,15× | 625,39 → 625,39 | 8,20 → 8,20 | 1878,73 → 1878,73 | **OK** |
| `interior_hit_Alta` vs B1 | 60,56 | 0,99961 | 0,0018% | 0,98× / 1,15× | 625,17 → 625,39 | 8,17 → 8,21 | 1847,01 → 1856,45 | **OK** |
| `heavy_hit_Alta` vs B2 | 99,99 | 1,00000 | 0,0000% | 1,06× / 1,00× | 544,02 → 544,02 | 12,26 → 12,26 | 2014,26 → 2014,26 | **OK** |
| `cena8_hit_Alta` vs B2 | 99,99 | 1,00000 | 0,0000% | 1,07× / 1,00× | 3,83 → 3,83 | 94,45 → 94,45 | 1843,53 → 1843,53 | **OK** |
| `cena8_hit_Alta` recorte `(720,360,1200,700)` | 99,99 | 1,00000 | 0,0000% | 1,00× / 1,00× | 789,01 → 789,01 | 94,45 → 94,45 | 1718,47 → 1718,47 | **OK** |
| `app_praca_Alta` vs B2 | 71,66 | 0,99996 | 0,0038% | 0,97× / 1,07× | 1179,90 → 1179,88 | 19,84 → 20,37 | 673,39 → 673,28 | **OK** |
| `app_interior_Alta` vs B2 | 60,63 | 0,99954 | 0,0383% | 0,98× / 1,15× | 625,39 → 625,93 | 8,20 → 8,09 | 1878,73 → 1879,40 | **OK** |

### 4.2 Quadros-chave de vídeo 1080p (`HESTIA_VIDEO_ADAPTIVE_SPP=1` vs `=0`)

*(Os números abaixo são avaliados contra o próprio quadro `=0` em 2 spp pelo `comparar.py`, que aplica o limiar estrito de captura parada: `45 dB`, `0,999`, `0,05%`, costura `≤ 1,30×`.)*

| Cena / Quadro | PSNR (dB) | SSIM | \|ΔL\|/L | Costura 384 / 768 | `var_sky` (`=0 → =1`) | `var_dark` (`=0 → =1`) | `var_edge` (`=0 → =1`) | Critério estrito |
|---|---:|---:|---:|---:|---:|---:|---:|---|
| `praca` `f00001` | 99,99 | 1,00000 | 0,0000% | 0,98× / 1,41×* | 681,73 → 681,73 | 12,41 → 12,41 | 2434,99 → 2434,99 | Nota* |
| `praca` `f00030` | 46,17 | 0,99658 | 0,1718% | 1,00× / 1,01× | 684,07 → 684,82 | 24,49 → 29,42 | 2398,00 → 2414,62 | Acima de 0,05% |
| `praca` `f00060` | 46,55 | 0,99641 | 0,1746% | 1,01× / 1,08× | 718,62 → 719,01 | 8,37 → 18,47 | 2409,80 → 2418,80 | Acima de 0,05% |
| `praca` `f00090` | 47,17 | 0,99659 | 0,1724% | 0,99× / 1,06× | 802,15 → 802,25 | 8,22 → 17,11 | 2197,08 → 2211,91 | Acima de 0,05% |
| `praca` `f00120` | 46,29 | 0,99593 | 0,1727% | 0,96× / 1,35×* | 737,71 → 737,94 | 4,17 → 7,10 | 1717,23 → 1728,68 | Acima de 0,05% |
| `interior` `f00001` | 99,99 | 1,00000 | 0,0000% | 1,00× / 0,94× | 1843,60 → 1843,60 | 31,03 → 31,03 | 2264,12 → 2264,12 | **OK** |
| `interior` `f00030` | 43,37 | 0,99116 | 0,1706% | 0,98× / 1,02× | 1832,86 → 1832,61 | 27,44 → 29,07 | 2207,30 → 2221,20 | Acima de 0,05% |
| `interior` `f00060` | 43,58 | 0,99151 | 0,1661% | 1,02× / 1,01× | 1828,62 → 1827,98 | 25,24 → 25,33 | 2147,25 → 2154,54 | Acima de 0,05% |
| `interior` `f00090` | 43,59 | 0,99190 | 0,1618% | 1,00× / 1,02× | 1646,51 → 1646,16 | 27,48 → 27,58 | 1875,77 → 1881,03 | Acima de 0,05% |
| `interior` `f00120` | 43,74 | 0,99218 | 0,1599% | 1,01× / 1,02× | 1329,33 → 1328,86 | 32,90 → 32,81 | 1732,84 → 1739,14 | Acima de 0,05% |

*\*Observação honesta*: em `praca f00001`, as imagens `=0` e `=1` são **bit a bit idênticas** (`99,99 dB`, `1,00000`, `0,0000%`); o índice `seam768 = 1,41×` reflete apenas uma borda geométrica da cena sem filtro em `2 spp` na linha `y=768`. Nos quadros em movimento suave (`f00030`–`f00120`), `adaptive_video_frame_samples` reduz de `2` para `1` amostra, resultando em `−39,6%` (`praca`) e `−41,5%` (`interior`) no tempo total; a inspeção visual lado a lado (`video1080_praca_f00060_cmp.png`, `video1080_interior_f00060_cmp.png`) mostra imagem equivalente com leve diferença `×10` restrita a arestas e ruído sutil de moiré no caminho rápido de vídeo sem filtro. Caso seja exigido `2 spp` fixo em todos os quadros, basta definir `HESTIA_VIDEO_ADAPTIVE_SPP=0`.

### 4.3 Itens 6 e 7 — Sala com paredes de espessura e determinismo

- **Item 6 (defeito do interior na prévia)**: reproduzido em ambiente fechado real com paredes de espessura (`/home/dennylson/hestia-tools/banco/g-027-final/juncoes-fechada-depois/`). Na inspeção visual de `previa-parada.png`, não há linhas brancas nos cantos nem pontilhado regular — confirmando que o vazamento branco nos cantos é exclusivo dos planos de espessura zero de `REF-interior-luzes.json`. A cena de referência foi mantida intacta nesta rodada para preservar a reprodutibilidade exata contra B1 e B2; o ponto de ajuste futuro para dar espessura mínima às paredes/laje está em `tests/render/reference/generate-interior-luzes.mjs`.
- **Item 7 (`--congelar-nuvens`)**: o relógio de nuvens/vento pode agora ser congelado em modo de benchmark (`d34ecb73b`, sem mudar o app). Duas execuções consecutivas da prévia parada passaram com comparação bit a bit (`PSNR = 99,99 dB`, `SSIM = 1,00000`, `|ΔL|/L = 0,0000%`), eliminando o ruído de `Instant::now()` que afetava `previa-parada.png` na rodada 1.

### 4.4 Imagens lado a lado (`ref | A2 | diferença ×10`) em `~/hestia-tools/render-perf-031/comparacoes2/`

Inspecionadas visualmente nesta rodada:

- `/home/dennylson/hestia-tools/render-perf-031/comparacoes2/praca_hit_Alta_vs_B2_cmp.png` (diferença ×10 totalmente preta)
- `/home/dennylson/hestia-tools/render-perf-031/comparacoes2/praca_fast_Alta_vs_B2_cmp.png` (diferença ×10 praticamente preta)
- `/home/dennylson/hestia-tools/render-perf-031/comparacoes2/interior_hit_Alta_vs_B2_cmp.png` (diferença ×10 totalmente preta)
- `/home/dennylson/hestia-tools/render-perf-031/comparacoes2/cena8_hit_Alta_recorte_vs_B2_cmp.png` (diferença ×10 totalmente preta)
- `/home/dennylson/hestia-tools/render-perf-031/comparacoes2/video1080_praca_f00060_cmp.png` (diferença ×10 leve em silhuetas e sombreado)
- `/home/dennylson/hestia-tools/render-perf-031/comparacoes2/video1080_interior_f00060_cmp.png` (diferença ×10 leve nos cantos e teto)

Demais pares gerados na mesma pasta: `praca_miss_Alta_vs_B2_cmp.png`, `praca_hit_Alta_vs_B1_cmp.png`, `praca_hit_Rascunho_vs_B2_cmp.png`, `praca_hit_Boa_vs_B2_cmp.png`, `praca_hit_Maxima_vs_B2_cmp.png`, `interior_hit_Alta_vs_B1_cmp.png`, `heavy_hit_Alta_vs_B2_cmp.png`, `cena8_hit_Alta_vs_B2_cmp.png`, `app_praca_Alta_vs_B2_cmp.png`, `app_interior_Alta_vs_B2_cmp.png` e quadros `f00001/f00030/f00090/f00120` de `video1080_praca` e `video1080_interior`.

---

## 5. Sem ganho / limitações / defeitos restantes

- **Item 2 (traçado e luz indireta) — sem ganho implementado**: o tempo da etapa `traçado` em Alta 1080p permaneceu na mesma faixa (`praca` `2686 → 2481/2530 ms`, `interior` `6988 → 7098/7123 ms`, `heavy` `3587 → 3556/3539 ms`, `cena8` `1730 → 1827/1734 ms`). Como a especialização de shader (`PT_HAS_LOCAL_LIGHTS`) havia regredido `+78%` na rodada 1, não foi mantida nenhuma alteração no shader de traçado. Um corte real em `traçado` (sobretudo no `interior` com 120 luzes, `7,1 s`) exige perfil por bloco/pixel dedicado e parada adaptativa por variância.
- **Prévia parada em `REF-interior-luzes` (`p95 = 105,85 ms`)**: caiu de `132,28` (B1) / `134,37` (B2) para `105,85 ms` (**−21,2% vs B2**), mas ainda fica `5,85 ms` acima do alvo de `100 ms` com 120 luzes ativas.
- **`previa_ritmo` — salto de luminância do céu (`3,792–4,622 / 255`, limite `3,000`)**: caiu de `9,999` (B1) e `5,749` (B2), porém ainda reprova. Os saltos ocorrem em quadros contínuos da órbita (não apenas nas trocas de resolução em `PARADAS`), por coalescência do anel de leitura em movimento rápido sobre o disco solar.
- **Assado de nuvens em cena fechada (`REF-interior-luzes`)**: no `miss` frio sem cache em disco, o ambiente totalmente fechado ainda gasta `4,77 s` em `nuvens` (`CLOUD_PREP poll_ms=4467,3 ms`). Com cache em disco (`hit`), esse custo cai para `~159 ms` (`328,6 ms` na etapa total), mas pular o assado quando o céu não é visível continua como oportunidade futura de alto retorno.
- **Qualidade de vídeo adaptativo (`HESTIA_VIDEO_ADAPTIVE_SPP=1`) vs referência `2 spp` estrita**: em movimento suave reduz `−39,6%` (`praca`) e `−41,5%` (`interior`), mas fica em `PSNR 43,37–47,17 dB`, `SSIM 0,99116–0,99659` e `|ΔL|/L 0,1599–0,1746%` quando comparado quadro a quadro com `2 spp` sem filtro; além disso, o `moiré` do caminho rápido de vídeo no interior (observado na rodada 1) continua visível na comparação `video1080_interior_f00060_cmp.png`.
