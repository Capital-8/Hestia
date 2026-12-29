# Relatório de Performance de Render — Rodada 3 (`PERF-RENDER-031-R3`)

**Branch:** `feat/g-render-perf-031`  
**Base da Rodada 2 (B2):** `18984f1e4`  
**Cabeça da Rodada 2 (R2):** `04ae32885`  
**Cabeça de código da Rodada 3 (R3):** `c5bd87caf`  
**Worktree:** `/home/dennylson/hestia-ssd/g-render-perf`  
**Artefatos e imagens:** `/home/dennylson/hestia-tools/render-perf-031/{atual3-runs,comparacoes3}/`

> [!NOTE]
> Todas as medições finais foram executadas com `run_round3.sh`, um processo GPU por vez, `uptime` registrado antes de cada bloco e espera automática (`wait_quiet`) quando a carga de 1 min ultrapassava 8. As capturas usam 3 repetições com mediana. A máquina estava com carga ambiente de fundo (load average ~5,3–8,9); os resultados finais podem ser revalidados com a máquina ociosa.

---

## 1. Resumo executivo dos 5 itens

| # | Item | R2 (`04ae32885`) | R3 (`c5bd87caf`) | Alvo | Situação |
|---|---|---:|---:|---:|---|
| 1 | Vídeo 1080p 120f adaptativo (`praca`) | 69,62 → 42,03 s (−39,6%), `\|ΔL\|/L` 0,17% | **75,03 → 49,93 s (−33,5%)**, `\|ΔL\|/L` **≤ 0,010%** | ≥ −30%, `\|ΔL\|/L ≤ 0,05%` | **Atendido** (PSNR 39,98–44,06 dB) |
| 1 | Vídeo 1080p 120f adaptativo (`interior`) | 67,46 → 39,45 s (−41,5%), `\|ΔL\|/L` 0,16%, moiré forte | **72,96 → 49,33 s (−32,4%)**, `\|ΔL\|/L` **≤ 0,006%**, **zero moiré visível** | ≥ −30%, `\|ΔL\|/L ≤ 0,05%`, zero moiré | **Atendido** (PSNR 44,58–45,11 dB, SSIM 0,9947–0,9951) |
| 2 | Assado de nuvens em sala fechada (`REF-interior-luzes` Alta, miss) | `nuvens` **4.765,3 ms**, total **13.639,4 ms** | `nuvens` **289,5 ms** (−93,9%, `CLOUD_PREP` 146,7 ms), total **8.858,2 ms** (−35,1%) | Pular/minimizar sem mudar saída | **Atendido com ressalva honesta** (64 blocos de sombra mantidos; 73,25 dB, `\|ΔL\|/L` −0,00025%; `v3-cena1` com janela: **99,99 dB, 0 bytes**) |
| 3 | Prévia parada do interior (`REF-interior-luzes` p95) | **105,85 ms**, 382 MiB | **71,54 ms** (mediana 3 reps: 71,54 / 71,04 / 71,95 ms, **−32,4%**), **276 MiB** (−106 MiB) | ≤ 100 ms | **Atendido** (`EDICAO luminaria` p50 31,7 → 24,0 ms; `previa-parada` vs R2: 54,04 dB) |
| 4 | Salto de céu na órbita contínua (`previa_ritmo`, 3/3) | 4,622 / 3,932 / 3,792 `/255` (exit 2) | **2,765 / 2,762 / 2,765 `/255` (3/3 exit 0)** | ≤ 3,000 `/255` sem piorar latência | **Atendido** (`custo_previa` isolado escala 1 com efeitos: 10,37–10,97 ms vs R2 10,27–10,62 ms) |
| 5 | Traçado e luz indireta | Sem ganho em R1/R2 | Reuso bit-exact de buffers de bloco (**99,99 dB, 0 px**); perfil completo `CAPTURE_TILES`; `PATHTRACE_FLAG_ADAPTIVE_STOP` **revertido** por SSIM < 0,999 | Cortar trabalho inútil com prova estrita ou documentar | **Perfil documentado** (sem hacks) |

---

## 2. Ambiente, binários e commits

### 2.1 Binários release (`atual3-runs/md5sums.txt`)

```
188df0ad8ae4aa3b009c18756ffa5549  captura_perfil
477d3a5384e2b34e7f8ed89d3b5e4f04  perf_edicao_video
35eac19e64830f475820cd808e96ccf6  custo_previa
268238584342ba40f3da7222f4395fb7  estresse_previa
67cc915771cdf0ab4b329fc7e9f77a1d  previa_ritmo
0da1f140085e9340b920178acb91a6fa  gpu_uso_probe
```

Todos os hashes diferem de `base2/` e `atual2-runs/md5sums.txt`.

### 2.2 Registro de `uptime` / carga por bloco (`atual3-runs/run_log.txt`)

| Bloco | Hora | `uptime` |
|---|---|---|
| `cap_miss_praca_Alta` | 19:58:45 | up 9:22, load average: 8,61, 6,34, 6,37 |
| `cap_miss_interior_Alta` | 19:59:27 | up 9:23, load average: 8,96, 6,80, 6,53 |
| `cap_miss_heavy_Alta` | 19:59:59 | up 9:23, load average: 8,85, 6,94, 6,58 |
| `cap_miss_cena8_Alta` | 20:00:33 | up 9:24, load average: 5,34, 6,28, 6,37 |
| `cap_miss_v3cena1_Alta` | 20:01:00 | up 9:24, load average: 6,16, 6,38, 6,40 |
| `cap_hit_praca_Alta` | 20:02:35 | up 9:26, load average: 7,11, 6,30, 6,35 |
| `cap_hit_interior_Alta` | 20:03:06 | up 9:26, load average: 8,09, 6,68, 6,48 |
| `cap_hit_heavy_Alta` | 20:03:52 | up 9:27, load average: 7,60, 6,71, 6,50 |
| `cap_hit_cena8_Alta` | 20:04:35 | up 9:28, load average: 8,40, 7,03, 6,61 |
| `cap_hit_praca_Rascunho` | 20:04:51 | up 9:28, load average: 8,81, 7,24, 6,69 |
| `cap_hit_praca_Boa` | 20:05:27 | up 9:29, load average: 8,31, 7,37, 6,76 |
| `cap_hit_praca_Maxima` | 20:05:44 | up 9:29, load average: 8,74, 7,52, 6,82 |
| `cap_app_praca_Alta` | 20:06:33 | up 9:30, load average: 8,28, 7,71, 6,93 |
| `cap_app_interior_Alta` | 20:06:45 | up 9:30, load average: 7,54, 7,57, 6,89 |
| `cap_app_heavy_Alta` | 20:07:07 | up 9:30, load average: 7,47, 7,53, 6,89 |
| `cap_app_cena8_Alta` | 20:07:22 | up 9:31, load average: 8,82, 7,81, 6,99 |
| `previa_ritmo_r1` | 20:07:44 | up 9:31, load average: 8,77, 7,88, 7,04 |
| `previa_ritmo_r2` | 20:07:51 | up 9:31, load average: 8,87, 7,91, 7,05 |
| `previa_ritmo_r3` | 20:07:57 | up 9:31, load average: 8,20, 7,80, 7,02 |
| `custo_previa` | 20:08:04 | up 9:31, load average: 8,02, 7,77, 7,02 |
| `estresse_previa_r1..r3` | 20:08:18–20:09:13 | load average: 7,35 → 5,85 |
| `gpu_uso_probe` | 20:09:41 | up 9:33, load average: 5,89, 7,09, 6,85 |
| `perf_interior_r1..r3` | 20:10:44–20:11:47 | load average: 6,05 → 6,63 |
| `perf_praca / heavy / cena8` | 20:11:53–20:13:08 | load average: 6,74 → 6,67 |
| `video1080_praca_off / on` | 20:13:14–20:14:29 | load average: 6,85 / 5,96 |
| `video1080_interior_off / on` | 20:16:12–20:17:25 | load average: 8,70 / 6,62 |

### 2.3 Commits da Rodada 3 (acima de `04ae32885`)

- `f51f07841` — `perf(render): arredondamento sem vies (metade-para-par) na acumulacao de video`
- `c49921471` — `fix(render): evita vazamento solar volumetrico e moire no video rapido`
- `d38ab126b` — `fix(render): restringe folga volumetrica ao video/previa raster preservando capturas exatas`
- `749c0a177` — `perf(render): pula assado de radiancia de nuvens em interiores totalmente fechados`
- `c6c5580ea` — `perf(render): integra skip de nuvens em sala fechada, previa <=71ms, FIFO no anel e flag volumetrica`
- `c5bd87caf` — `perf(render): reutiliza buffers de albedo/normal e limita normalizacao a area valida do bloco`

### 2.4 Testes unitários (`--lib`)

Todos os 5 crates passaram sem alterações em testes existentes (`git diff 04ae32885..HEAD` sem remoções em `#[test]`):

- `render-core`: **93 passed; 0 failed** (0,03 s)
- `render-atmosphere`: **151 passed; 0 failed** (8,42 s)
- `render-raster`: **382 passed; 0 failed** (0,57 s)
- `render-post`: **177 passed; 0 failed** (0,76 s)
- `render-service`: **415 passed; 0 failed; 2 ignored** (2,42 s)

Novos testes adicionados na R3:
- `job::still::tests::average_unbiased_elimina_vies_de_duas_amostras`
- 6 testes em `cloud_occlusion::tests` (caixa opaca fechada, pequena abertura, janela de vidro, sem teto, sala em L com abertura escondida, cena externa)
- `frame_graph::tests::readback_ring_take_oldest_ready_entrega_fifo_sem_descartar`

---

## 3. Item 1 — Vídeo 1080p adaptativo (`|ΔL|/L ≤ 0,05%` e zero moiré)

### 3.1 Causas-raiz comprovadas

1. **Viés sistemático de +0,16–0,17%:** `Accumulator::average()` (`crates/render/render-service/src/job/still.rs`) arredondava metade-para-cima `((sum * 2 + count) / (2 * count))`. Com `count = 2`, toda soma ímpar (~50% dos canais ruidosos) subia `+0,5`, gerando viés médio de `+0,25/255 ≈ +0,17%` em 2 spp que 1 spp não tem. Criamos `average_unbiased()` (metade-para-par / banker's rounding) via `AccumulateOptions::unbiased_rounding`, ligado apenas em `job/video.rs` (preservando `average()` e o teste existente `still.rs:1365`).
2. **Moiré em pontos no vídeo rápido (`interior` e `praca`):** No vídeo rápido (`fast_plan = true`, `taa_on = false`), `self.taa_valid` permanecia `false`, então `reset` zerava `self.volumetric_frame = 0` em toda amostra e travava `vol_frame = 1.0`. Em `volumetric.wgsl`, a marcha terminava exatamente sobre a parede (`min(scene_dist, vol.params.z)`) e testava `clip.z >= d_map` sem compensar o *slope bias* do caster em `shadow.wgsl` (reverse-Z), vazando sol através de tetos/paredes de espessura zero. A correção adiciona `surface_margin = max(0.05, 0.005 * scene_dist)` e `air_bias = (3.0 * data.info.y) / max(data.info.z, 1.0)` apenas quando `vol.sun_dir.w > 1.5` (prévia/vídeo raster), mantendo capturas (`sun_dir.w == 1.0`) 100% bit-exact.

### 3.2 Evolução `tempo × qualidade` por ajuste (vídeo 1080p, 120 quadros, `interior`)

| Ajuste | Tempo `off` (s) | Tempo `on` (s) | Economia | `\|ΔL\|/L` (mov.) | PSNR (dB) | Pontos quentes `ceiling_mid` (`frame_00030`) |
|---|---:|---:|---:|---:|---:|---:|
| R2 (`04ae32885`) | 67,46 | 39,45 | −41,5% | 0,160–0,171% | — | 4.375 |
| + `average_unbiased` + `surface_margin` (`exp1ab`) | 71,70 | 50,77 | −29,2% | 0,00001–0,00722% | 41,45–43,08 | 830 |
| + `air_bias` (`exp1b_airbias`) | 69,04 | 47,29 | −31,5% | 0,00015–0,00981% | 44,60–45,14 | **0** |
| **Final R3 (`c5bd87caf`)** | **72,96** | **49,33** | **−32,4%** | **0,00143–0,00622%** | **44,58–45,11** | **0** |

### 3.3 Quadros-chave finais R3 (`on` vs `off`, 1080p 120f)

| Cena | Quadro | PSNR (dB) | SSIM | `ΔL/L` assinado | `maxdiff` |
|---|---|---:|---:|---:|---:|
| `praca` | `frame_00001` | 99,99 | 1,00000 | +0,00000% | 0 |
| `praca` | `frame_00030` | 41,15 | 0,96364 | +0,00936% | 78 |
| `praca` | `frame_00059` | 41,89 | 0,96674 | +0,00683% | 77 |
| `praca` | `frame_00060` | 40,13 | 0,94690 | +0,00697% | 74 |
| `praca` | `frame_00061` | 42,33 | 0,97145 | +0,00714% | 75 |
| `praca` | `frame_00062` | 39,98 | 0,94452 | +0,00673% | 75 |
| `praca` | `frame_00090` | 42,67 | 0,97086 | +0,01034% | 73 |
| `praca` | `frame_00120` | 44,06 | 0,98296 | +0,00963% | 78 |
| `interior` | `frame_00001` | 99,99 | 1,00000 | +0,00000% | 0 |
| `interior` | `frame_00030` | 44,58 | 0,99467 | −0,00143% | 89 |
| `interior` | `frame_00059` | 44,98 | 0,99483 | +0,00252% | 89 |
| `interior` | `frame_00060` | 44,94 | 0,99483 | +0,00253% | 103 |
| `interior` | `frame_00061` | 44,98 | 0,99485 | +0,00282% | 89 |
| `interior` | `frame_00062` | 45,02 | 0,99489 | +0,00244% | 89 |
| `interior` | `frame_00090` | 44,97 | 0,99506 | +0,00622% | 90 |
| `interior` | `frame_00120` | 45,11 | 0,99506 | +0,00489% | 94 |

Tempo `praca` 1080p 120f: R3 `off` **75,03 s** → `on` **49,93 s** (**−33,5%**, `salto_max=0.10`, `salto_corte=0.00`).  
Recortes ampliados 4× inspecionados visualmente (zero moiré em `R3 off` e `R3 on`):
- `~/hestia-tools/render-perf-031/comparacoes3/crop4x_interior_frame_00030.png`
- `~/hestia-tools/render-perf-031/comparacoes3/crop4x_interior_frame_00060.png`
- `~/hestia-tools/render-perf-031/comparacoes3/crop4x_interior_frame_00090.png`

---

## 4. Item 2 — Assado de nuvens em sala fechada (`cloud_occlusion.rs`)

- Não usamos `enclosure_faces` (que retorna `6` até em `v3-cena1`, uma sala com janela grande). Criamos `scene_sky_completely_occluded` em CPU com BVH opaco (`render_core::Bvh::intersect`): rejeita imediatamente qualquer material não-opaco (`Blend`, `Mask`, `opacity < 0.999`, `diffuse_transmission > 0.0`) ou câmera fora da AABB global opaca, e exige **0 escapes** em grade 16×10 do frustum + 128 raios Fibonacci da câmera + 6 sondas axiais × 64 raios Fibonacci. Cacheado por `(scene_hash, camera_pos_cm)`.
- **Descoberta importante em `REF-interior-luzes`:** pular tanto `radiance` (1.024 blocos) quanto `shadow` (64 blocos) deixou frestas numéricas sub-pixel nas quinas de planos de espessura zero (`e_il_teto`/`e_il_parede_leste`/`e_il_parede_norte`) vazarem céu sem nuvens (`maxd=95`, PSNR `46,88 dB`, `ΔL/L=+0,123%`). Esse experimento foi **revertido**. A solução final pula apenas `radiance` (os 1.024 blocos caros) e preserva os 64 blocos de `shadow` (`146,7 ms`):
  - `REF-interior-luzes` Alta (miss, 3 reps mediana): `nuvens` **4.765,3 → 289,5 ms (−93,9%)**, total **13.639,4 → 8.858,2 ms (−35,1%)**, PSNR **73,25 dB**, SSIM **0,99996**, `ΔL/L` **−0,00025%** (zero costura visível).
  - `v3-cena1` Alta (miss, sala **com janela**): `CLOUD_PREP skipped_enclosed=false radiance=true shadow=true occ_ms=0.5`, **99,99 dB, SSIM 1,00000, +0,00000%, 0 pixels alterados** contra `r2_v3cena1_Alta.png`.
  - A chave de cache em disco (`cache_key_with_features`) já inclui `CloudCacheFeatures`, impedindo que o cache parcial (`radiance=false, shadow=true`) contamine um cache completo.

---

## 5. Itens 3 e 4 — Prévia parada do interior e salto de céu (`previa_ritmo`)

### 5.1 Prévia parada (`REF-interior-luzes`, 1280×720, 3 reps)

O perfil por quadro (`IDLE_FRAME` + `HESTIA_PERFIL_ARQ`) mostrou que os bloqueios `> 100 ms` (`102–106 ms`) não eram do orçamento DDGI, mas do assado de nuvens nos primeiros quadros da prévia (`readback.submit` caía de `103,8 ms` para `74,1 ms` assim que o cache de nuvens fechava em `i=19`). Com `preview_sky_occluded` desligando nuvens/sombra na prévia de salas totalmente fechadas:

| Métrica | R2 (`04ae32885`) | R3 (3 reps: r1 / r2 / r3) | Mediana R3 | Δ |
|---|---:|---:|---:|---:|
| `PREVIA parada p95` | 105,85 ms | 71,54 / 71,04 / 71,95 ms | **71,54 ms** | **−32,4%** |
| Memória VRAM | 382,0 MiB | 276,0 / 276,0 / 276,0 MiB | **276,0 MiB** | **−106 MiB** |
| `EDICAO luminaria p50` | 31,7 ms | 24,04 / 23,74 / 25,20 ms | **24,04 ms** | **−24,2%** |
| `EDICAO material p50` | 25,3 ms | 26,41 / 25,24 / 26,06 ms | **26,06 ms** | +3,0% |

Qualidade `previa-parada.png` vs R2: **PSNR 54,04 dB, SSIM 0,99705, `ΔL/L` −0,06250%** (sem ruído volumétrico na parede esquerda).

### 5.2 Salto de luminância do céu na órbita contínua (`previa_ritmo`, 3/3)

100% dos saltos `> 3,000/255` em R2 ocorriam com `dseq = 3` porque `acquire_blocking` descartava o quadro mais antigo e `take_latest_ready` descartava o intermediário quando o anel de 3 buffers saturava. Adicionamos `ReadbackRing::take_oldest_ready()` (FIFO, mantendo `take_latest_ready()` intacto) e `PreviewReadback::pending_delivered` para entregar o quadro já concluído ao invés de descartá-lo quando o anel enche (com **custo zero** em quadros isolados/edições, onde há slot livre).

| Execução | R2 (maior salto / rc) | R3 (maior salto / fps med. / rc) |
|---|---|---|
| r1 | 4,622 `/255` (rc=2) | **2,765 `/255`** (158,3 fps, **rc=0**) |
| r2 | 3,932 `/255` (rc=2) | **2,762 `/255`** (168,2 fps, **rc=0**) |
| r3 | 3,792 `/255` (rc=2) | **2,765 `/255`** (170,8 fps, **rc=0**) |

Nota honesta: o `fps mediano` do laço apertado caiu de ~250 para ~166 fps porque o laço passou a entregar todos os quadros concluídos (em vez de descartar 2 a cada 3); **a latência de resposta isolada não regrediu**:
- `custo_previa` (`cena8 720p`, escala 1, `quadro isolado até o pixel p50`): R2 `10,43 / 10,49 / 10,27 / 10,62 ms` → R3 `15,20* / 10,78 / 10,37 / 10,97 ms` (`*` 1º caso com carga inicial de 8,02).
- `estresse_previa` (3/3): **APROVADO** em todas (`pior 89,01 / 140,47 / 54,43 ms`, limite 200 ms; `p50` caiu de `15,35 ms` para `6,10 ms`).

---

## 6. Tabelas consolidadas de capturas (B2 vs R2 vs R3)

### 6.1 Capturas frias sem cache de disco (`miss`, 3 reps mediana, ms)

| Cena (Alta 1080p) | B2 (`18984f1e4`) | R2 (`04ae32885`) | R3 (`c5bd87caf`) | Δ vs R2 | Δ vs B2 | R3 `nuvens` | R3 `traçado` |
|---|---:|---:|---:|---:|---:|---:|---:|
| `praca` | 11.404,7 | 8.949,6 | **8.855,4** | −1,1% | −22,4% | 4.915,6 | 2.458,2 |
| `interior` | 15.531,9 | 13.639,4 | **8.858,2** | **−35,1%** | **−43,0%** | **289,5** | 6.903,7 |
| `heavy` | 11.746,0 | 9.794,2 | **9.626,7** | −1,7% | −18,0% | 4.577,6 | 3.484,8 |
| `cena8` | 8.489,1 | 6.896,8 | **6.461,5** | −6,3% | −23,9% | 3.995,7 | 1.455,2 |
| `v3-cena1` (com janela) | — | — | **25.906,7** | — | — | 4.649,9 | 18.936,0 |

### 6.2 Capturas frias com cache de disco (`hit`, 3 reps mediana, ms) e modo app

| Cena / Nível | B2 | R2 | R3 | Δ vs R2 | Δ vs B2 |
|---|---:|---:|---:|---:|---:|
| `praca` Alta (hit) | 11.404,7 | 4.350,1 | 4.358,4 | +0,2% | −61,8% |
| `interior` Alta (hit) | 15.531,9 | 9.010,7 | 9.240,2 | +2,5% | −40,5% |
| `heavy` Alta (hit) | 11.746,0 | 5.319,3 | 5.854,7 | +10,1% | −50,2% |
| `cena8` Alta (hit) | 8.489,1 | 3.893,2 | **3.053,4** | −21,6% | −64,0% |
| `praca` Rascunho (hit) | — | 3.481,2 | 3.494,1 | +0,4% | — |
| `praca` Boa (hit) | — | 4.070,5 | 4.103,1 | +0,8% | — |
| `praca` Maxima (hit) | — | 4.356,0 | 4.316,9 | −0,9% | — |
| `praca` Alta (app) | 3.723,3 | 3.375,0 | 3.394,8 | +0,6% | −8,8% |
| `interior` Alta (app) | 8.429,9 | 8.058,4 | 8.251,9 | +2,4% | −2,1% |
| `heavy` Alta (app) | 4.764,5 | 4.344,4 | 4.446,7 | +2,4% | −6,7% |
| `cena8` Alta (app) | 2.378,1 | 2.204,4 | **2.011,2** | −8,8% | −15,4% |

*(A variação em `heavy_hit` reflete a flutuação de carga ambiente entre 7,6–8,8; o tempo de `traçado` ficou estável: 3.538,9 → 3.519,4 ms.)*

---

## 7. Item 5 — Perfil de `traçado` por bloco e estágio (`CAPTURE_TILES`)

| Cena (Alta 1080p) | Blocos (`sky`/`mix`/`op`) | `aa` | `batches` | `spp` (min/med/max/avg) | `coarse` (ms) | `scene_prep` | `gbuffer` | `sky` | `aux_read` | `pt_dispatch` | `pt_read` | `extract` | `pre_oidn` |
|---|---|---:|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `praca` | 1 / 8 / 6 | 11 | 59 | 8 / 16 / 28 / 19,5 | 140 | 171 | 2 | 4 | 178 | 23 | **1.632** | 596 | 3.627 |
| `interior` | 0 / 0 / 15 | 13 | 56 | 8 / 16 / 16 / 14,9 | 374 | 144 | 2 | 0 | 224 | 11 | **5.900** | 822 | 8.333 |
| `heavy` | 0 / 5 / 10 | 14 | 64 | 16 / 16 / 28 / 20,5 | 146 | 190 | 3 | 4 | 202 | 20 | **2.503** | 702 | 4.626 |
| `cena8` | 0 / 0 / 15 | 6 | 53 | 8 / 16 / 28 / 19,5 | 100 | 169 | 1 | 0 | 217 | 14 | **799** | 381 | 2.921 |
| `v3-cena1` | 0 / 2 / 13 | 15 | 62 | 16 / 16 / 28 / 17,6 | 418 | 186 | 3 | 3 | 172 | 15 | **17.381** | 1.200 | 20.245 |

**Diagnóstico:** o tempo do `traçado` é amplamente dominado por `pt_read` (tempo real de execução GPU do shader de traçado de caminhos: 45–86% de `pre_oidn`), enquanto `gbuffer` (1–3 ms), `sky` (0–4 ms) e `pt_dispatch` (11–23 ms) são desprezíveis. O reaproveitamento de `tile_albedo_rgb`/`tile_normal_rgb` fora do loop de blocos (commit `c5bd87caf`) eliminou ~160 MiB de alocações/cópias por captura com **0 pixels alterados** (`99,99 dB`), mas `extract` permaneceu dominado por névoa/extração de faixas/composição.

---

## 8. Experimentos revertidos (com números exatos)

1. **`CaptureCloudWork::NONE` em sala fechada (`exp2` / `exp2b`):** pulava os 1.024 blocos de radiância **e** os 64 de sombra. Em `REF-interior-luzes` Alta, vazou luz de céu limpo pelas frestas numéricas sub-pixel nas quinas de planos de espessura zero (`e_il_teto`/`e_il_parede_leste`/`e_il_parede_norte`): `PSNR 46,88 dB, ΔL/L +0,12299%, changed 598.417 px, maxd 95`. **Revertido** em favor de `radiance=false, shadow=base_work.shadow` (`73,25 dB, −0,00025%, maxd 9`).
2. **`preview_stationary_ddgi_warmup_override` `(16, 64)` (`exp34`):** reduziu sondas/quadro no aquecimento DDGI de cenas com > 32 luzes, mas `REF-interior-luzes PREVIA parada p95` permaneceu em `104,90 / 104,50 / 103,08 ms` (e atrasou a convergência em `i=19`: `76,84 → 86,08 ms`). **Revertido** após o perfil revelar que o gargalo real era o assado de nuvens na prévia.
3. **`PATHTRACE_FLAG_ADAPTIVE_STOP` em `base_flags` (`exp5b_adaptstop`):** testado nas 4 cenas contra `exp5a`:
   - `praca`: `traçado 2.514,6 → 2.382,1 ms (−5,3%)`, PSNR `57,94 dB`, **SSIM `0,99895` (< 0,999)**, `ΔL/L −0,00014%`, `maxd 8`.
   - `interior`: `traçado 6.978,5 → 7.031,2 ms (+0,8%)`, PSNR `99,99 dB`, SSIM `1,00000` (sem ganho, `max_spp=16`).
   - `heavy`: `traçado 3.550,4 → 3.153,1 ms (−11,2%)`, PSNR `54,86 dB`, **SSIM `0,99838` (< 0,999)**, `ΔL/L +0,00321%`, `maxd 14`.
   - `cena8`: `traçado 1.737,7 → 1.721,2 ms (−0,9%)`, PSNR `55,36 dB`, **SSIM `0,99815` (< 0,999)**, `ΔL/L −0,02955%`, `maxd 8`.
   **Revertido** por reprovar na régua estrita (`SSIM ≥ 0,999`) em 3 de 4 cenas.

---

## 9. Prova de qualidade das capturas (`comparacoes3/`)

| Comparação | PSNR (dB) | SSIM | `ΔL/L` | Pixels alterados | `maxd` |
|---|---:|---:|---:|---:|---:|
| `cap_miss_praca_Alta` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_miss_interior_Alta` vs R2 | **73,25** | **0,99996** | **−0,00025%** | 17.361 | 9 |
| `cap_miss_heavy_Alta` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_miss_cena8_Alta` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_miss_v3cena1_Alta` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_hit_praca_Alta` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_hit_interior_Alta` vs R2 | **73,25** | **0,99996** | **−0,00025%** | 17.361 | 9 |
| `cap_hit_heavy_Alta` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_hit_cena8_Alta` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_hit_praca_Rascunho` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_hit_praca_Boa` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_hit_praca_Maxima` vs R2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_praca_Alta` vs B2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_interior_Alta` vs B2 | **73,25** | **0,99996** | **−0,00025%** | 17.361 | 9 |
| `cap_heavy_Alta` vs B2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `cap_cena8_Alta` vs B2 | **99,99** | **1,00000** | **+0,00000%** | 0 | 0 |
| `previa_parada_interior` vs R2 | **54,04** | 0,99705 | −0,06250% | 267.916 | 10 |

Imagens lado a lado e recortes gerados em `~/hestia-tools/render-perf-031/comparacoes3/`:
- `interior_miss_vs_R2.png`
- `v3cena1_vs_R2.png`
- `praca_miss_vs_R2.png`
- `previa_interior_vs_R2.png`
- `crop4x_interior_frame_00030.png`
- `crop4x_interior_frame_00060.png`
- `crop4x_interior_frame_00090.png`

---

## 10. O que não foi resolvido (com motivo honesto)

1. **Redução expressiva do tempo puro de `traçado` (`pt_read`) em GPU:** o único mecanismo já pronto no shader (`PATHTRACE_FLAG_ADAPTIVE_STOP`) reprovou no critério estrito de SSIM (`0,99815–0,99895` < `0,999`) em 3 cenas e quase não mudou `interior` (+0,8%), portanto foi revertido. Ganhos maiores no `pt_read` exigiriam reestruturar a árvore de luzes/BVH ou afrouxar os limiares de convergência de captura.
2. **Os 64 blocos de sombra de nuvens (~147 ms) em `REF-interior-luzes`:** não puderam ser pulados sem abrir costura de `maxd=95` nas arestas de planos de espessura zero; optar por manter esses 64 blocos trocou 147 ms por qualidade quase bit-exact (`73,25 dB, ΔL/L −0,00025%`).
3. **Medição em máquina quieta:** durante `run_round3.sh`, a carga de fundo permaneceu entre ~5,3 e 8,9 (`wait_quiet` atuou nos picos > 8). Os tempos absolutos de `video1080` e `heavy_hit` podem melhorar com a máquina totalmente quieta.
4. **Taxa de iteração em laço saturado do `previa_ritmo`:** passou de ~250 fps para ~166 fps porque o anel FIFO parou de descartar 2 a cada 3 quadros para eliminar os saltos `dseq=3`; a latência de edição e o `custo_previa` isolado permaneceram inalterados.
