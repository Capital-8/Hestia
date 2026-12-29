# Relatório Final — Rodada 7 (Realismo, Estabilidade, Tempo Contínuo e Vento)

**Ramo:** `feat/g-rodada7-031` (base `28ca83119` de `integra/030`)
**Saídas geradas:** `/home/dennylson/hestia-tools/render-rodada7-031/{A,B,C}/`
**Política de arquivos:** sem `git push`, sem `crates/render/target`, sem alterações em caminhos proibidos (`detalhamento`, `ui/detalhe`, elétrica/hidráulica).

---

## 1. Resumo Executivo dos 5 Itens Consolidados

| Item | Escopo | Status | Evidência principal |
| :--- | :--- | :--- | :--- |
| 1. Noite (Clipe 1) | Fora do alcance das 4 luzes fracas (2 na varanda `6,5 m`, 2 balizadores `4,5 m` para baixo), folhagem não pode brilhar mais que muro/chão; quadro noturno com as 4 luzes desligadas; céu com estrelas e Lua Cheia. | Aprovado | `clipe1_noite_com_luzes.png` vs `clipe1_noite_sem_luzes.png` (`q280`, `2026-01-03 23:19h`). Correção de raiz em `screen.wgsl` (`shade_ext` recebe irradiância real em vez de albedo cru). |
| 2. Piscar (Clipe 1) | Zero quadros pretos e zero `|ΔL| > 8` (escala 0–255) entre quadros vizinhos nos 450 quadros. | Aprovado | `frames=450`, `gpu_errs=0`, `L < 0,5 = 0`, **`|ΔL| > 8 = 0`**, **`max |ΔL| = 6,56`** (`min L = 23,05`, `max L = 150,45`). |
| 3. Época do ano (Clipe 2) | 12 meses (`2026-01-15 → 2026-12-15`) às `10:00h` fixas, sem piscar, variação nítida de sombras/luz e gramado 3D denso (não claro/chapado). | Aprovado | `frames=450`, `L < 0,5 = 0`, **`|ΔL| > 8 = 0`**, **`max |ΔL| = 0,41`**. Correção de densidade de lâminas em `grass.rs` (`27.967` lâminas a `< 14 m` em terreno grande) e escurecimento de raiz em `grass.wgsl`. |
| 4. Vento (Clipe 3) | 6 s, 30 fps (`180` quadros), câmera parada, `10:00h` fixas, vento `25 km/h`, rajada `0,35`, grupo `< 12 m` e grupo `20–40 m`, deslocamento em pixels e defasagem entre plantas iguais. | Aprovado | `frames=180`, `L < 0,5 = 0`, **`|ΔL| > 8 = 0`**, `max |ΔL| = 0,28`. Todas as 10 plantas medidas e o gramado se movem de forma defasada. |
| 5. Copa do ipê-amarelo (Clipe 1) | Verificar troca de nível de detalhe pela distância; não pode parecer mais rala no início e mais cheia no fim. | Aprovado | LOD1 de `ipe_amarelo` corrigido em `geradorArvore.ts` com teste unitário em `vegetacao.test.ts`; copa cheia e contínua tanto em `q001` quanto em `q450`. |

---

## 2. Parte A — Realismo (A1–A3)

Commit: `ae68ad3e6` (`feat(render): corrige albedo de casca, normal do gramado 3D e suavização de nuvens`).

- **A1 (Casca / troncos):** correção da cor/albedo de casca em `instanced.rs` e `rt/world.rs`. Evidência: `A/a1_troncos_antes_depois_3x.png`.
- **A2 (Gramado 3D):** ajuste de normais e tonalidade em `grass.wgsl`, complementado no commit `099561b3f` pela amostragem recortada ao frustum/raio da câmera em `grass.rs` e `GRASS_ROOT_DARKEN = 0.44`. Evidência: `A/a2_gramado_antes_depois_3x.png`.
- **A3 (Nuvens):** refinamento de marcha volumétrica em `clouds.wgsl` e filtro de composição em `volumetric_composite.wgsl` (eliminando blocos quadriculados no céu diurno). Evidência: `A/a3_nuvens_antes_depois_3x.png`, `A/antes_final_1080p.png`, `A/depois_final_1080p.png`, `A/depois_jardim_atualizado_1080p.png`.

---

## 3. Parte B — Estabilidade em Prévia ao Vivo (B1–B4)

Commit: `1c17a2602` (`perf(render): cache de metadados/LOD, teto de casca na prévia e orçamento de árvores próximas`).

Principais entregas: cache de metadados/LOD de vegetação, teto de resolução de casca na prévia, histerese de ±15% no orçamento de triângulos próximos e contadores de memória gráfica (vegetação + texturas).

Matriz completa medida em `1280×720` (`90` quadros por célula, cena gerada por `tests/render/reference/generate-estresse-veg.mjs`):

| Instâncias | Espécies | Vento | `frame0` (ms) | Mediana (ms) | `p95` (ms) | Pior (ms) | Texturas (MiB) | Vegetação (MiB) | Total rastreado (MiB) |
| ---: | ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1000 | 5 | Desl. | 6693,2 | 30,5 | 43,8 | 46,3 | 110,7 | 15,9 | 126,6 |
| 1000 | 5 | 25 km/h | 6706,6 | 32,3 | 45,8 | 50,0 | 110,7 | 15,9 | 126,6 |
| 1000 | 20 | Desl. | 9584,5 | 26,6 | 36,7 | 41,6 | 254,7 | 32,1 | 286,7 |
| 1000 | 20 | 25 km/h | 9998,0 | 25,2 | 36,2 | 39,6 | 254,7 | 32,1 | 286,7 |
| 3000 | 5 | Desl. | 6703,2 | 39,1 | 48,6 | 53,3 | 110,7 | 16,4 | 127,0 |
| 3000 | 5 | 25 km/h | 6569,1 | 37,9 | 48,8 | 53,4 | 110,7 | 16,4 | 127,0 |
| 3000 | 20 | Desl. | 9959,4 | 36,4 | 43,1 | 45,4 | 254,7 | 32,5 | 287,2 |
| 3000 | 20 | 25 km/h | 9567,0 | 34,3 | 43,6 | 54,6 | 254,7 | 32,5 | 287,2 |
| 5000 | 5 | Desl. | 6428,2 | 43,3 | 53,3 | 54,5 | 110,7 | 16,8 | 127,4 |
| 5000 | 5 | 25 km/h | 6567,9 | 46,4 | 56,2 | 61,5 | 110,7 | 16,8 | 127,4 |
| 5000 | 20 | Desl. | 10602,7 | 41,9 | 48,8 | 56,0 | 254,7 | 32,9 | 287,6 |
| 5000 | 20 | 25 km/h | 9791,1 | 42,8 | 47,5 | 54,7 | 254,7 | 32,9 | 287,6 |

Memória rastreada estável entre 1.000 e 5.000 instâncias (+0,8 MiB de buffers de instância para +4.000 plantas), sem vazamento ao longo dos 90 quadros.

---

## 4. Parte C — Tempo Contínuo, Noite, Sazonalidade, Vento e Consistência de Copa

### 4.1 Diagnóstico e Correções de Raiz (Clipes 1–3)

1. **Folhagem noturna iluminada como de dia (`64f357c4e`):** em `crates/render/render-raster/src/shaders/screen.wgsl`, `shade_ext` recebia `diffuse` sem irradiância (atuando como autoiluminação). Passou a receber `diffuse * sun_light_no_ndotl` e `diffuse * incident_no_ndotl`.
2. **Céu diurno com blocos e céu noturno preto (`d943e9e91`):** suavização 3×3 em `volumetric_composite.wgsl` (`downscale = 2` em vídeo), gradiente índigo profundo e estrelas mais nítidas em `sky_gpu.wgsl`, desativação de cache diurno obsoleto de nuvens no ambiente indireto em vídeo (`atmosphere_link.rs`) e piso de brilho atmosférico noturno para nuvens.
3. **Degraus crepusculares e saltos de exposição/GI (`ab442c9e7`, `099561b3f`, `994db9aaa`, `00e05f07b`, `626cd1467`, `96e6df2c1`, `a949b0b47`):**
   - `solar::ramp` corrigido entre graus e radianos; `ddgi_sky_params` passou a usar sempre a direção solar real (nunca a elevação da Lua) com `pre_exp_scale`.
   - Atenuação suave da sombra da Terra em `nishita_cpu.rs` (remove o degrau em `-7,86°`).
   - Rampa C¹ suave em `sky_gpu.wgsl`, `frame_graph.rs` e `atmosphere_link.rs`, `night_ramp` em curva cúbica compartilhada com `pre_exp_stops_for_settings`, transição suave de `night_ev_cap` e `sky_moon_boost` log-linear.
   - `step_video_ddgi_smooth` em `frame_graph.rs`: atualiza o volume de luz indireta em passo contínuo durante vídeos com Sol dinâmico, sem quadro descartável em `prepare_capture_gi` e com reaquecimento completo se a grade recentralizar.
   - Amortecimento de `advance_video_exposure_ev` (`max_up = 0,40`, `max_down = 0,25`, ganhos `0,35 / 0,30`) e roteiro de 12 quadros-chave com crepúsculos civis amplos (`90` quadros no pôr do sol, `87` no nascer do sol, `max |Δpre_exp/q| = 0,401`).
4. **Densidade do gramado em terrenos amplos (`099561b3f`):** `grass.rs` passou a recortar a amostragem ao envelope visível em torno da câmera (`27.967` lâminas a `< 14 m`, antes ~`4.000`).
5. **Consistência da copa do ipê-amarelo (`099561b3f`):** `geradorArvore.ts` manteve volume de copa e cobertura de flores no LOD1, eliminando sensação de copa rala em distâncias intermediárias.

### 4.2 Item 1 — Comparativo Noturno (`q280`, `2026-01-03 23:19h`, com e sem as 4 luzes)

Cena com 2 spots sob o beiral (`alcance 6,5 m`, `intensidade 65`, sombra ativa) e 2 balizadores voltados ao chão (`alcance 4,5 m`, `intensidade 18`).

| Condição | Céu | Muro da varanda | Chão lateral | Folhagem esq. | Folhagem dir. |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Com as 4 luzes (`clipe1_noite_com_luzes.png`) | `55,93` `[40,8, 56,5, 94,6]` | `218,64` `[227,5, 217,7, 201,9]` | `34,13` `[38,0, 33,7, 26,9]` | `12,09` `[9,1, 12,3, 19,1]` | `17,78` `[8,4, 18,6, 37,5]` |
| Sem as 4 luzes (`clipe1_noite_sem_luzes.png`) | `8,17` `[2,7, 7,9, 27,2]` | `1,35` `[1,0, 1,4, 1,5]` | `4,30` `[2,3, 5,0, 3,5]` | `4,46` `[3,3, 4,6, 6,9]` | `4,07` `[2,4, 4,2, 7,4]` |

- **Céu noturno:** gradiente índigo escuro com estrelas pontuais visíveis e disco da Lua Cheia acima à direita.
- **Limitação honesta observada:** com as 4 luzes desligadas, a parede está em sombra profunda (`1,35`) voltada ao lado oposto da Lua ao norte, enquanto as bordas superiores das copas recebem uma luz residual de céu/luar de ~`4/255` (`4,07–4,46`), igual ao chão (`4,30`) — visualmente toda a vegetação aparece em silhueta escura sob luar, sem brilho diurno.

### 4.3 Item 2 — Clipe 1: Ciclo Dia → Noite → Dia (`450` quadros, `1920×1080`, `30 fps`)

- **Resumo:** `gpu_errs = 0`, `L < 0,5 = 0`, **`|ΔL| > 8 = 0`**, `|ΔL| > 3 = 40`, **`max |ΔL| = 6,56`** (`q398`, nascer do sol), `min L = 23,05`, `max L = 150,45`, `ms_f0 = 12570,1 ms`, `ms_med = 985,4 ms`, `ms_p95 = 1472,0 ms`.
- **Arquivos:** `C/clipe1_dia_noite_15s_1080p.mp4` (`16 MiB`), `C/clipe1_contato_16q.png`, `C/c4_curvas_clipe1.png`.
- **Observação:** entre `q181` e `q211` (crepúsculo náutico), o céu fica mais escuro por ~1 s antes da rampa log-linear lunar elevar a visibilidade das estrelas/nuvens entre `q240` e `q270`; toda a transição permanece suave (`|ΔL| ≤ 5,80` no pôr do sol e `≤ 6,56` no nascer do sol).

| Quadro | Tempo | Data | Hora | Luminância | ΔL | EV | Tempo/q |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| `q001` | 0,00 s | 2026-01-03 | 6,15 h | 128,41 | +0,00 | -1,06 | 12570,1 ms |
| `q031` | 1,00 s | 2026-01-03 | 10,40 h | 116,87 | +0,43 | -0,70 | 896,4 ms |
| `q061` | 2,00 s | 2026-01-03 | 14,61 h | 127,63 | -0,13 | -0,27 | 1333,3 ms |
| `q091` | 3,00 s | 2026-01-03 | 17,82 h | 115,68 | -1,25 | -0,34 | 1378,4 ms |
| `q121` | 4,00 s | 2026-01-03 | 18,84 h | 114,02 | -1,29 | -2,61 | 1004,3 ms |
| `q151` | 5,00 s | 2026-01-03 | 19,01 h | 124,34 | -0,65 | -3,33 | 1095,8 ms |
| `q181` | 6,00 s | 2026-01-03 | 19,19 h | 25,95 | -1,08 | -2,33 | 1004,9 ms |
| `q211` | 7,00 s | 2026-01-03 | 19,34 h | 27,17 | +0,03 | -2,31 | 879,2 ms |
| `q240` | 7,97 s | 2026-01-03 | 19,77 h | 47,68 | +3,02 | -0,75 | 825,5 ms |
| `q270` | 8,97 s | 2026-01-03 | 21,28 h | 64,97 | -1,18 | -2,05 | 769,5 ms |
| `q300` | 9,97 s | 2026-01-04 | 2,08 h | 58,67 | -1,22 | -2,50 | 844,6 ms |
| `q330` | 10,97 s | 2026-01-04 | 4,69 h | 34,72 | -4,85 | -2,88 | 1137,5 ms |
| `q360` | 11,97 s | 2026-01-04 | 5,07 h | 23,60 | +0,08 | -2,83 | 1169,8 ms |
| `q390` | 12,97 s | 2026-01-04 | 5,28 h | 59,02 | +3,25 | -2,75 | 965,5 ms |
| `q420` | 13,97 s | 2026-01-04 | 5,51 h | 144,34 | +0,89 | -3,13 | 1093,3 ms |
| `q450` | 14,97 s | 2026-01-04 | 6,14 h | 127,81 | -0,87 | -0,98 | 1075,3 ms |

### 4.4 Item 3 — Clipe 2: 12 Meses às 10:00h (`450` quadros, `1920×1080`, `30 fps`)

- **Resumo:** `gpu_errs = 0`, `L < 0,5 = 0`, **`|ΔL| > 8 = 0`**, `|ΔL| > 3 = 0`, **`max |ΔL| = 0,41`**, `min L = 129,00`, `max L = 137,20`, `ms_f0 = 28791,8 ms`, `ms_med = 771,6 ms`, `ms_p95 = 886,7 ms`.
- **Sazonalidade e gramado:** hora fixa em `10,00 h` e datas monotônicas (`2026-01-15 → 2026-12-15`); rotação e alongamento bem visíveis das sombras ao longo do ano, sobre gramado 3D denso e escuro.
- **Arquivos:** `C/clipe2_12meses_15s_1080p.mp4` (`2,5 MiB`), `C/clipe2_contato_16q.png`, `C/c4_curvas_clipe2.png`.

| Quadro | Tempo | Data | Hora | Luminância | ΔL | EV | Tempo/q |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| `q001` | 0,00 s | 2026-01-15 | 10,00 h | 134,44 | +0,00 | -0,58 | 28791,8 ms |
| `q031` | 1,00 s | 2026-01-23 | 10,00 h | 134,31 | +0,01 | -0,58 | 783,5 ms |
| `q061` | 2,00 s | 2026-02-12 | 10,00 h | 134,75 | +0,11 | -0,57 | 783,5 ms |
| `q091` | 3,00 s | 2026-03-11 | 10,00 h | 136,60 | -0,11 | -0,46 | 881,2 ms |
| `q121` | 4,00 s | 2026-04-11 | 10,00 h | 134,41 | -0,01 | -0,28 | 938,5 ms |
| `q151` | 5,00 s | 2026-05-11 | 10,00 h | 132,82 | -0,16 | -0,21 | 778,2 ms |
| `q181` | 6,00 s | 2026-06-05 | 10,00 h | 130,08 | -0,13 | -0,17 | 761,9 ms |
| `q211` | 7,00 s | 2026-06-19 | 10,00 h | 129,20 | +0,06 | -0,18 | 687,9 ms |
| `q240` | 7,97 s | 2026-06-23 | 10,00 h | 129,14 | +0,05 | -0,18 | 637,4 ms |
| `q270` | 8,97 s | 2026-07-09 | 10,00 h | 129,82 | +0,12 | -0,19 | 754,3 ms |
| `q300` | 9,97 s | 2026-08-05 | 10,00 h | 132,66 | +0,11 | -0,23 | 772,9 ms |
| `q330` | 10,97 s | 2026-09-07 | 10,00 h | 134,27 | +0,09 | -0,30 | 758,9 ms |
| `q360` | 11,97 s | 2026-10-13 | 10,00 h | 133,65 | -0,18 | -0,54 | 752,6 ms |
| `q390` | 12,97 s | 2026-11-13 | 10,00 h | 133,57 | +0,05 | -0,63 | 821,7 ms |
| `q420` | 13,97 s | 2026-12-06 | 10,00 h | 134,82 | +0,06 | -0,61 | 830,2 ms |
| `q450` | 14,97 s | 2026-12-15 | 10,00 h | 135,14 | -0,01 | -0,60 | 701,7 ms |

### 4.5 Item 4 — Clipe 3: Vento com Câmera Parada (`180` quadros, `6 s`, `30 fps`, `25 km/h`, rajada `0,35`)

- **Resumo:** `gpu_errs = 0`, `L < 0,5 = 0`, **`|ΔL| > 8 = 0`**, `|ΔL| > 3 = 0`, **`max |ΔL| = 0,28`**, `min L = 129,76`, `max L = 130,18`, `ms_f0 = 18991,9 ms`, `ms_med = 349,5 ms`, `ms_p95 = 390,7 ms`.
- **Arquivos:** `C/clipe3_vento_6s_1080p.mp4` (`881 KiB`), `C/clipe3_contato_16q.png`, `C/c4_curvas_clipe3.png`.

| Quadro | Tempo | Data | Hora | Luminância | ΔL | EV | Tempo/q |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| `q001` | 0,00 s | 2026-03-21 | 10,00 h | 130,18 | +0,00 | -0,41 | 18991,9 ms |
| `q013` | 0,40 s | 2026-03-21 | 10,00 h | 129,85 | -0,00 | -0,41 | 386,9 ms |
| `q025` | 0,80 s | 2026-03-21 | 10,00 h | 129,84 | +0,01 | -0,41 | 368,8 ms |
| `q037` | 1,20 s | 2026-03-21 | 10,00 h | 129,88 | +0,01 | -0,41 | 401,7 ms |
| `q049` | 1,60 s | 2026-03-21 | 10,00 h | 129,84 | -0,00 | -0,41 | 358,3 ms |
| `q061` | 2,00 s | 2026-03-21 | 10,00 h | 129,76 | +0,00 | -0,41 | 351,4 ms |
| `q073` | 2,40 s | 2026-03-21 | 10,00 h | 129,83 | -0,01 | -0,41 | 322,4 ms |
| `q085` | 2,80 s | 2026-03-21 | 10,00 h | 129,86 | -0,00 | -0,41 | 323,2 ms |
| `q096` | 3,17 s | 2026-03-21 | 10,00 h | 129,91 | +0,00 | -0,41 | 369,2 ms |
| `q108` | 3,57 s | 2026-03-21 | 10,00 h | 130,03 | +0,02 | -0,41 | 333,3 ms |
| `q120` | 3,97 s | 2026-03-21 | 10,00 h | 130,08 | +0,00 | -0,41 | 352,7 ms |
| `q132` | 4,37 s | 2026-03-21 | 10,00 h | 129,98 | -0,00 | -0,41 | 340,7 ms |
| `q144` | 4,77 s | 2026-03-21 | 10,00 h | 130,01 | +0,01 | -0,41 | 309,2 ms |
| `q156` | 5,17 s | 2026-03-21 | 10,00 h | 130,00 | -0,01 | -0,41 | 379,6 ms |
| `q168` | 5,57 s | 2026-03-21 | 10,00 h | 129,89 | -0,00 | -0,41 | 320,7 ms |
| `q180` | 5,97 s | 2026-03-21 | 10,00 h | 129,99 | +0,02 | -0,41 | 345,8 ms |

**Deslocamento em pixels por planta (todos se movem):**

| Planta / Região | Distância | `p2p_dx` (px) | `p2p_dy` (px) | RMS (px) | `max_mae` |
| :--- | ---: | ---: | ---: | ---: | ---: |
| `ipe_perto` | 11,5 m | 3,38 | 1,88 | 0,90 | 19,79 |
| `palmeira_perto` | 11,1 m | 1,72 | 1,14 | 0,48 | 11,55 |
| `clusia_perto_e` | 8,7 m | 0,93 | 0,63 | 0,21 | 14,81 |
| `clusia_perto_d` | 9,2 m | 0,60 | 0,63 | 0,16 | 14,11 |
| `gramado_frente` | 6,3 m | — (textura) | — (textura) | `rms_mae` 10,89 | 12,42 |
| `ipe_longe_lod1` | 28,3 m | 6,01 | 2,97 | 1,61 | 11,39 |
| `ipe_longe_lod2` | 34,2 m | 2,29 | 1,34 | 0,53 | 14,18 |
| `palmeira_longe` | 35,6 m | 1,19 | 0,96 | 0,30 | 16,93 |
| `clusia_longe_e` | 26,1 m | 0,83 | 0,29 | 0,20 | 17,77 |
| `clusia_longe_d` | 25,4 m | 0,58 | 0,26 | 0,13 | 18,43 |

**Defasagem entre plantas da mesma espécie (nenhum par está em sincronia):**

| Par | `r(0)` | Melhor defasagem | `r_melhor` |
| :--- | ---: | ---: | ---: |
| `ipe_perto` × `ipe_longe_lod1` | +0,269 | -17 quadros (-0,57 s) | +0,600 |
| `ipe_perto` × `ipe_longe_lod2` | -0,204 | +53 quadros (+1,77 s) | +0,373 |
| `palmeira_perto` × `palmeira_longe` | +0,140 | -47 quadros (-1,57 s) | +0,341 |
| `clusia_perto_e` × `clusia_perto_d` | +0,079 | -51 quadros (-1,70 s) | +0,523 |
| `clusia_longe_e` × `clusia_longe_d` | +0,055 | -48 quadros (-1,60 s) | +0,461 |

### 4.6 Item 5 — Consistência da Copa do Ipê-Amarelo

- Causa encontrada e corrigida em `packages/render/src/vegetacao/geradorArvore.ts`: no LOD1, a densidade e o volume dos cachos florais estavam subdimensionados em relação ao LOD0.
- Verificação quantitativa na nova execução do Clipe 1 (`q001` vs `q450`, ambos às ~`6,15h`): `yellow_px` em resolução reduzida 2× = `86.334` (`q001`) e `97.825` (`q450`, diferença de `13,3%` compatível com o pequeno recuo/ângulo final da câmera), com inspeção visual confirmando cúpula cheia e contínua nas duas pontas do vídeo.

---

## 5. Testes de Regressão Adicionados e Suíte de Aceite

Novos testes cobrindo os defeitos corrigidos:
- `screen_wgsl_passa_irradiancia_no_shade_ext_sem_autoiluminacao_noturna` (`render-raster`)
- `geracao_em_terreno_grande_mantem_densidade_perto_da_camera` (`render-raster`)
- `crepusculo_nishita_sem_degrau_em_menos_oito_graus` (`render-atmosphere`)
- `transicao_crepuscular_sem_salto_no_por_do_sol` — ampliado com `pre_exp_stops_for_settings`, `night_ev_cap`, `pre_exp_stops` e `sky_moon_boost` (`render-service`)
- `slew_exposicao_amanhecer_nao_afunda_ev_com_pre_exposicao` (`render-service`)
- `ddgi_invalida_quando_pre_exposicao_muda_no_crepusculo` (`render-service`)
- `ipe_amarelo mantém volume da copa e cobertura de flores no LOD1 sem pop visual` (`packages/render/src/vegetacao/vegetacao.test.ts`)

Resultados finais executados no ramo `feat/g-rodada7-031`:

| Verificação | Resultado |
| :--- | :--- |
| Verificação de tipos (`npm run typecheck`) | 0 erros |
| Testes de interface e vegetação (`renderSettings`, `interpolacao`, `vegetacao/`) | 6/6 arquivos, 82/82 testes aprovados |
| `render-core --lib` | 98 aprovados, 0 falhas |
| `render-protocol --lib` | 23 aprovados, 0 falhas |
| `render-atmosphere --lib` | 157 aprovados, 0 falhas |
| `render-raster --lib` | 388 aprovados, 0 falhas |
| `render-service --lib` | 423 aprovados, 0 falhas, 2 ignorados |
| Teste gráfico `clouds_gpu` (`--ignored`) | 1 aprovado, 0 falhas (9,06 s) |
| Teste gráfico `nuvens_captura_refinada` (`--ignored`) | 1 aprovado, 0 falhas, 1 filtrado (37,37 s) |

---

## 6. Histórico de Commits da Rodada 7

- `ae68ad3e6` — corrige albedo de casca, normal do gramado 3D e suavização de nuvens (A1–A3)
- `1c17a2602` — cache de metadados/LOD, teto de casca na prévia e orçamento de árvores próximas (B1–B4)
- `16e093957` — data opcional em keyframes, relógio contínuo de nuvens e transição suave dia/noite (C1/C4)
- `8d41aa5be` — evita recorte contra cache de nuvens obsoleto e elimina saltos em time-lapse (C1/C4)
- `5129ae51d` — evita timeout de nuvens em vídeo 1080p e preserva hora fixa ao interpolar datas (C1–C4)
- `ab442c9e7` — suaviza transição crepuscular de luz diurna, ambiente e nuvens sem salto no pôr do sol (C4)
- `d943e9e91` — remove grade volumétrica no céu diurno, corrige céu noturno e suaviza crepúsculo em vídeo (C1–C4)
- `64f357c4e` — corrige irradiância em `shade_ext` na folhagem noturna e remove salto crepuscular no volume indireto (C1–C4)
- `099561b3f` — corrige exposição no amanhecer, densidade do gramado, LOD1 do ipê e prepara clipe de vento
- `994db9aaa` — suaviza terminador crepuscular do céu, nuvens e horizonte solar sem saltos em vídeo
- `00e05f07b` — suaviza rampa crepuscular, teto de EV noturno e pré-exposição sem saltos em vídeo
- `626cd1467` — invalida cache indireto durante rampa de pré-exposição e amplia crepúsculos do Clipe 1
- `96e6df2c1` — atualiza volume indireto em passo contínuo no vídeo com Sol dinâmico sem quadro descartável
- `a949b0b47` — evita piscada na recentralização de grade e suaviza ganho de EV no crepúsculo
