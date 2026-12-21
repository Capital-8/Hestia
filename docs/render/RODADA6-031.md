# Rodada 6 — Fechamento de qualidade e vento (R1–R7)

Ramo: `feat/g-qualidade-031` (base `28988bf7f`, sem push e sem alterações em `apps/web`).

## Resumo executivo

| Item | Situação | Resultado principal |
|---|---|---|
| R1 — Ripado central translúcido (`BR-01`) | Concluído (`7cb83d55c`) | Contraste ripa × fresta `p85−p15`: `19,0 → 22,3` (+17,4%) em 720p; `22,3` em 1080p Alta vs `16,5` na prévia |
| R2 — Reflexo de vidro e fachada iluminada | Concluído (`bebc8ae1d`) | Guia híbrida fundo/reflexo + piso adaptativo em pixels de vidro; nitidez recuperada na porta da cozinha e profundidade no vidro iluminado |
| R3 — Faixa clara, degrau e pontinhos em `AB-1` | Concluído (`3c4662fba`) | Faixa `band − above`: `(+9,9, +13,9, +9,4) → (−0,76, −0,75, −0,26)`; degrau `below − above`: `+6,0 → +1,48` no azul; `0` pontinhos na sombra; movimento `−5,0%` mais rápido |
| R4 — Custo do vento ligado (meta `<= +5%`) | Concluído (`27663188a`) | `+10,8%` (`221,9 → 249,6 ms/q`) → **`−0,23%`** mediana (`56,41 → 55,99 ms/q`, **4,0× mais rápido**) |
| R5 — Vento com vegetação real do catálogo | Concluído (`b34ab3784`) | 27 plantas, 8 espécies reais, 41 texturas; cache de materiais instanciados reduziu de `7.490 ms/q` para `83,6 ms/q`; custo do vento na cena real **`−2,43%`** (`88,34 → 86,19 ms/q`); laço 4 s fechado (`MAE(q0,q119)=0,7075`, vizinho `0,7152`, `MAE(q0,q120)=0,0481`) |
| R6 — Vídeo final 10 s `1920×1080 @ 30 fps` | Concluído | 300 quadros em `190,1 s` (`522,16 ms/q` em regime, `633,71 ms/q` com quadro 0); zero fantasma; arquitetura imóvel (`MAE=1,77/255` na parede vs `18,67/255` na copa) |
| R7 — Duas regressões de teste de GPU em nuvens | Concluído (`0f24674e4`) | Ambos passando (`ok`): defeito real no shader (`clouds.wgsl`) + expectativa defasada em sala fechada (`nuvens_captura_refinada.rs`) |

---

## R1 — Ripado central translúcido (`vitrine_c_rua_dia`, `BR-01`)

- **Causa raiz**: o redutor de ruído usava guias auxiliares geradas sem suavização de bordas e sem considerar vidro, fazendo com que no trecho central do ripado (ângulo mais frontal, frestas finas) as amostras da ripa fossem misturadas com o céu azulado das frestas. Além disso, superfícies foscas podiam manter caminho especular e gerar pontos brilhantes.
- **Correção (`7cb83d55c`)**: guias auxiliares com suavização de borda e consciência de vidro empacotadas no acumulador existente do traçador (sem vínculos extras), e encerramento do rótulo especular em superfícies rugosas (`r_eff >= 0,30`) com ajuste de `p_spec` (`0,12..0,45`).
- **Métrica**: contraste `p85−p15` em `centro_AB18` subiu de `19,0` para `22,3` (+17,4%) em 720p, e `22,3` na captura 1080p Alta contra `16,5` na prévia estabilizada.
- **Arquivos**:
  - `crates/render/render-raster/src/pathtrace.rs`
  - `crates/render/render-raster/src/shaders/pathtrace.wgsl`
  - `crates/render/render-service/src/frame_graph.rs`
- **Imagens**:
  - `/home/dennylson/hestia-tools/render-qualidade-031/R6/R1/r1_ripado_captura_antes_depois.png`
  - `/home/dennylson/hestia-tools/render-qualidade-031/R6/R1/r1_ripado_prev_vs_capt_1080p.png`
  - `/home/dennylson/hestia-tools/render-qualidade-031/R6/R1/r1_ripado_previa_antes_depois.png`

---

## R2 — Reflexo de vidro em `vitrine_b_estar_noite` e vidro iluminado em `vitrine_d_piscina_lua`

- **Causa raiz**: no reflexo da porta de vidro à direita, a guia do redutor tratava o pixel como superfície sem detalhe refletido e o piso adaptativo encerrava cedo demais, borrando as bordas da cozinha refletida e deixando o vidro iluminado chapado.
- **Correção (`bebc8ae1d`)**: guia híbrida no traçador (geometria de fundo para transmissão, reflexo ponderado por luminância `>= 0,008` com peso `1,0`, e céu analítico) e elevação do piso adaptativo em pixels de vidro (`req_n = max(base_req, 48u)`, `eff_thr = px_rse_thr * 0,70`).
- **Resultado visual (1080p Alta, 64 amostras, 60 quadros de aquecimento)**: ilha, banquetas, janela e pendentes refletidos na porta de vidro com bordas nítidas e sem aspecto borrado; interior atrás da fachada iluminada em `vitrine_d_piscina_lua` recuperou profundidade e contraste, mantendo céu e lua limpos.
- **Arquivo**: `crates/render/render-raster/src/shaders/pathtrace.wgsl`
- **Imagens**:
  - `/home/dennylson/hestia-tools/render-qualidade-031/R6/R2/r2_estar_alta_1080p_crop.png`
  - `/home/dennylson/hestia-tools/render-qualidade-031/R6/R2/r2_piscina_lua_alta_1080p_crop.png`

---

## R3 — Faixa clara esverdeada, degrau e pontinhos em `AB-1` (`vitrine_c_rua_dia` QHD)

- **Causa raiz**: em superfícies foscas escuras (`AB-1`, rugosidade `0,85`), cerca de 40–50% dos raios amostrados refletiam abaixo do horizonte. O desvio antigo repetia a amostragem com a mesma entrada e, ao falhar de novo, caía para reflexão especular perfeita (`reflect(-v, geom_n)`), transformando ~17% dos raios foscos em espelho perfeito que refletia a faixa verde do gramado e a laje de acesso.
- **Correção (`3c4662fba`)**: encerrar raios refletidos abaixo do horizonte com `break;` (`G2 = 0`) em `crates/render/render-raster/src/shaders/pathtrace.wgsl` (3 inserções, 13 remoções).
- **Métricas antes × depois (`vitrine_c_rua_dia` QHD `2560×1440`, repouso)**:
  - Faixa horizontal `band − above` (`y=938` vs `y=920`): `(+9,9, +13,9, +9,4)` → **`(−0,76, −0,75, −0,26)`**
  - Degrau inferior `below − above` (`y=960` vs `y=920`): `+6,0` → **`+1,48`** no canal azul
  - Pontinhos (`>12`) dentro da sombra: **`0`**
  - O degrau residual da borda da sombra é geometria real (beiral `L-SUP` vs `BR-01`).
  - Banco de repouso (`vitrine_c_rua_dia`): movimento `15,08 ms → 14,33 ms` (**`−5,0%`**, `69,8` quadros/s), estágio 4 mediana `61,69 ms`, erro médio absoluto em 5 s contra referência `6,25 → 5,45/255` (**`−12,8%`**).
- **Imagens**:
  - `/home/dennylson/hestia-tools/render-qualidade-031/R6/R3/r3_qhd_captura_antes_depois.png`
  - `/home/dennylson/hestia-tools/render-qualidade-031/R6/R3/r3_qhd_prev_vs_capt_depois.png`
  - `/home/dennylson/hestia-tools/render-qualidade-031/R6/R3/r3_qhd_previa_antes_depois.png`

---

## R4 — Redução do custo do vento ligado em vídeo (`+10,8%` → `<= +5%`)

- **Causa raiz principal**: no modo vídeo rápido (`fast_plan = true`), o grafo ainda marcava `cloud_capture_mode = still` e chamava o traçado em resolução cheia das nuvens vivas (`clouds.encode_live`) em **toda sub-amostra de todo quadro** (`63,70 ms` desligado vs `69,70 ms` ligado = **88%** do tempo da amostra). Além disso, havia reconstrução desnecessária do TLAS, do buffer de instâncias e avaliação duplicada de trigonometria no shader quando `prev_wind == wind`.
- **Correções (`27663188a`)**:
  - `atmosphere_link.rs`: cache `still_live_key` para reutilizar o alvo de nuvens em resolução cheia enquanto câmera, sol e nuvens não mudarem (`sky_ms`: `69,70 → 0,68 ms`, **102×** mais rápido).
  - `rt/tlas.rs`: refit O(N) em posição (`refit_dynamic_tlas_in_place` + `last_eval_key`), refit de nós BLAS reaproveitando a árvore base (`pose_idx == 0`), `TLAS_WIND_POSE_COUNT = 4` e `TLAS_WIND_LOD_FULL_DIST_M = 12,0 m`.
  - `instanced.rs`: cache e reutilização de buffer de instâncias e `BindGroup` via hash.
  - `grass.wgsl` e `gbuffer_instanced.wgsl`: atalho quando `all(prev_wind == wind)`.
  - `frame_graph.rs`: invalidação de `shadow_cache_key` apenas em `rt_frame <= 1`, chave estática do BVH de gramado preservada em vídeo, e `prev_wind = wind` quando não há desfoque de movimento.

### Evolução das tentativas (`bench-parque`, 200 árvores + gramado, `960×540 @ 30 fps`)

| Etapa | Quadros | Desligado (ms/q) | Ligado (ms/q) | Delta (%) |
|---|---:|---:|---:|---:|
| Base rodada 5 | 300 | 221,90 | 249,60 | +10,80% |
| Tentativa 1 (refit TLAS + cache de buffer de instâncias, mediana 3 reps) | 300 | 225,69 | 250,34 | +10,92% (reps: +13,01%, +10,92%, +11,72%) |
| Tentativa 2 (refit BLAS + `wind_stagger`, mediana 3 reps) | 300 | 226,50 | 247,75 | +9,43% (reps: +9,43%, +9,04%, +11,36%) |
| Tentativa 3 (`TLAS_WIND_POSE_COUNT = 4` + `prev_wind` skip, diagnóstico) | 30 | 253,69 | 282,32 | +11,29% |
| Split diagnóstico (sem invalidação extra) | 30 | 253,63 | 272,25 | +7,34% |
| **Final (`still_live_key` em nuvens + todas as anteriores, mediana 3 reps)** | **300** | **56,41** | **55,99** | **`−0,23%`** |

Repetições finais (`bench-parque`, 300 quadros):
- Rep 1: desligado `56,12 ms/q`, ligado `55,99 ms/q` (`−0,23%`)
- Rep 2: desligado `56,41 ms/q`, ligado `57,13 ms/q` (`+1,27%`)
- Rep 3: desligado `57,71 ms/q`, ligado `55,89 ms/q` (`−3,14%`)
- Movimento visual confirmado: `MAE(q1, q16) = 3,494/255` em `/home/dennylson/hestia-tools/render-vento-031/R6/r4_parque_movimento_q1_q16.png` (céu estável e copas/gramado com deslocamento nítido).

### Referência `REF-praca-v1.json` (`1280×720 @ 30 fps`, 90 quadros, sem redutor de IA, 3 reps)

| Modo | Rep 1 | Rep 2 | Rep 3 | Mediana | `salto_luma_max` |
|---|---|---|---|---|---:|
| `rapido` (2 spp) | 26,16 s (0,291 s/q) | 21,99 s (0,244 s/q) | 21,74 s (0,242 s/q) | **21,99 s (0,244 s/q)** | 11,46 |
| `final` (16 spp) | 59,52 s (0,661 s/q) | 60,29 s (0,670 s/q) | 60,44 s (0,672 s/q) | **60,29 s (0,670 s/q)** | 15,80 |

---

## R5 — Vento com vegetação real do catálogo do Hestia

- **Cena real**: `tests/render/reference/generate-jardim-real.mjs` → `/home/dennylson/hestia-tools/render-vento-031/R6/cena_jardim_real.json` (65,2 MB, **27 plantas**, **8 espécies reais**, **41 texturas botânicas**, gramado 3D `TER-GRAMA` e pavilhão de referência).
  - Espécies: `ipe_amarelo`, `oiti`, `quaresmeira`, `palmeira_imperial`, `jeriva`, `clusia`, `ixora` e cerca viva de `buxinho`.
- **Correção de desempenho descoberta no R5 (`b34ab3784`)**: as 41 texturas botânicas somam **413,8 MB** em cadeias de mips (acima do orçamento de 256 MB do cache LRU de texturas). `InstancedRenderer::prepare()` reconstruía entradas de material e `MaterialSet` a cada amostra de cada quadro, gerando thrashing completo (`7.490 ms/q` em 98,6% CPU). Cachear `Arc<MaterialSet>` e o mapa de metadados por chave de cena/materiais/malhas/texturas eliminou o reupload por quadro: **`7.490 ms/q → 83,56 ms/q` (~90× mais rápido)**.
- **Modo `cena` no `vento_bench`**: adicionado em `crates/render/render-service/examples/vento_bench.rs` para renderizar cenas completas JSON com controle de vento, rajadas, laço, horário solar e modo final.

### Custo na cena real (1280×720 @ 30 fps, 120 quadros, `--no-save`, 3 reps)

| Repetição | Desligado `steady_avg_ms` | Ligado 50 km/h `steady_avg_ms` | Delta (%) | Desligado `ms/q` total | Ligado `ms/q` total |
|---|---:|---:|---:|---:|---:|
| Rep 1 | 88,99 | 86,11 | −3,23% | 162,55 | 161,93 |
| Rep 2 | 88,34 | 86,19 | −2,43% | 161,06 | 163,11 |
| Rep 3 | 83,17 | 86,37 | +3,85% | 154,78 | 160,32 |
| **Mediana** | **88,34** | **86,19** | **`−2,43%`** | **161,06** | **161,93** |

*(Observação: o tempo total inclui `frame0` de ~8,8–9,3 s de aquecimento/upload inicial das 41 texturas; em regime contínuo, 119 quadros ficam em ~86 ms/q.)*

### Fechamento do laço e amplitudes de movimento (MAE, 0–255)

- Vento desligado: `MAE(q1, q60) = 0,8966`, `MAE(q1, q120) = 0,8021` (céu `q1` vs `q2`: `0,0000`).
- Fraco (8 km/h) vs forte (50 km/h): `MAE(q15) = 16,9998`, `MAE(q55) = 16,5491` (região de vegetação `q55`: `23,9800`).
- Rajadas (38 km/h, `gust = 0,90`, 5 s): `MAE` vs `q1` = `[0,000 (q1), 6,664 (q30), 7,868 (q60), 8,154 (q90), 7,912 (q120), 7,358 (q150)]`.
- Laço de 4 s (30 km/h, `gust = 0,35`, `loop = 4,0`):
  - **`MAE(q0, q119) = 0,7075/255`** (abaixo do passo médio entre quadros vizinhos)
  - **`mean_neighbor_MAE(q[i], q[i+1]) = 0,7152/255`** (119 pares)
  - **`MAE(q0, q120) = 0,0481/255`** (`frame_00001.png` vs `frame_loop_end.png` em `t = 4,0 s`)

### Notas honestas dos vídeos do R5 (0–10)

| Sequência | Nota | Leitura visual |
|---|---:|---|
| Desligado (0 km/h, 4 s) | 8,5/10 | Referência limpa e estável; arquitetura, nuvens e gramado firmes |
| Fraco (8 km/h, 4 s) | 8,0/10 | Brisa sutil e natural nas folhas, sem trepidação |
| Forte (50 km/h, 4 s) | 8,0/10 | Inclinação e balanço claros nas copas e frondes, troncos e pavilhão estáveis |
| Rajadas (38 km/h, `gust = 0,90`, 5 s) | 8,0/10 | Pulsos viajantes visíveis no conjunto; leitura boa em 720p |
| Laço de 4 s (30 km/h) | 8,5/10 | Fechamento imperceptível (`MAE(q0, q120) = 0,0481/255`) |

### Crítica sincera por espécie (limitações do modelo, sem alteração dos modelos)

- **`ipe_amarelo`**: boa leitura em movimento; cachos floridos amarelos bem definidos e tronco ramificado convincente. Os ramos internos ficam um pouco escuros em contraluz.
- **`palmeira_imperial`**: ótima leitura geral; estipe anelado, palmito verde visível e frondes arqueadas bem separadas no vento. Em distância próxima, o palmito tem transição de cor ligeiramente brusca para o tronco.
- **`quaresmeira`**: boa silhueta e cor vibrante; flores agrupadas respondem bem ao vento. A copa ainda parece um pouco aberta na lateral esquerda.
- **`clusia`**: folhas densas com boa leitura no vento; ligeira abertura perto da base dos caules.
- **`ixora`**: flores vermelhas legíveis e bom porte em primeiro plano; base fina e relativamente rala.
- **`oiti`**: folhagem com aspecto levemente acinzentado/frio sob luz de fim de tarde e recorte um pouco duro em algumas folhas externas.
- **`buxinho`**: bastante esparso e pequeno quando usado como cerca viva contínua, deixando vãos largos entre mudas próximas.
- **`jeriva`**: ponto mais fraco do conjunto — poucas frondes rígidas apontando quase verticalmente para cima em forma de leque aberto, com aspecto esquemático comparado à `palmeira_imperial`.

### Entregáveis do R5

- `/home/dennylson/hestia-tools/render-vento-031/R6/cena_jardim_real.json`
- `/home/dennylson/hestia-tools/render-vento-031/R6/r5_desligado_contato.png`
- `/home/dennylson/hestia-tools/render-vento-031/R6/r5_fraco_contato.png`
- `/home/dennylson/hestia-tools/render-vento-031/R6/r5_forte_contato.png`
- `/home/dennylson/hestia-tools/render-vento-031/R6/r5_rajadas_contato.png`
- `/home/dennylson/hestia-tools/render-vento-031/R6/r5_loop4s_contato.png`
- `/home/dennylson/hestia-tools/render-vento-031/R6/r5_fraco_vs_forte_contato.png`
- `/home/dennylson/hestia-tools/render-vento-031/R6/r5_copa_zoom3x_fraco_vs_forte.png`
- `/home/dennylson/hestia-tools/render-vento-031/R6/r5_rajadas_5s.mp4` (11 MB, 5 s, 1280×720 @ 30 fps)

*Limite observado nas nuvens durante o modo rápido*: em sequências de vídeo diferentes com velocidade de vento diferente, o deslocamento horizontal das nuvens varia bastante entre fraco e forte (`sky MAE = 11,223` em `q55`), mas dentro de cada sequência a evolução é suave (`q1` vs `q2`: `0,105`).

---

## R6 — Vídeo final 10 s (`1920×1080 @ 30 fps`, modo Final, vento forte)

- **Configuração**: cena real do R5 (`cena_jardim_real.json`), modo Final (`--final`), 4 amostras/quadro, sem redutor por IA em CPU síncrono (`--no-oidn`), vento forte `48 km/h`, `gust = 0,45`, `hora = 16,0`, 300 quadros, `1920×1080 @ 30 fps`.
- **Desempenho**:
  - Tempo total: **`190,11 s`** (`3m10s`) para 300 quadros
  - Quadro 0 (aquecimento/upload): `20,24 s`
  - Média em regime (299 quadros): **`522,16 ms/q`** (`633,71 ms/q` total com quadro 0)
  - Sonda prévia de 10 quadros com redutor por IA em CPU síncrono: `3.891,60 ms/q` em 1080p (~3,37 s/q só no redutor em CPU; registrado como limite de tempo, pois a imagem sem redutor em 4 amostras já ficou limpa e nítida).
- **Verificação de fantasma e movimento (`q120` vs `q150`, 1,0 s de intervalo)**:
  - `ceu_canto` (estático): **`0,0000/255`**
  - `parede_pavilhao` (estática, com sombras móveis das árvores): **`1,7702/255`** (`q120` vs `q121`: `2,0138/255`)
  - `copa_ipe` (em movimento): **`18,6714/255`** (`q120` vs `q121`: `4,2103/255`)
  - `copa_palmeira` (em movimento): **`16,9490/255`** (`q120` vs `q121`: `2,7454/255`)
- **Inspeção visual**: no zoom 3× (`r6_final_zoom_folhas.png`), cada cacho amarelo do ipê e cada folíolo da palmeira permanecem nítidos, sem rastro/fantasma; a quina, o beiral e o pilar do pavilhão atrás do tronco permanecem travados no pixel.
- **Entregáveis do R6**:
  - `/home/dennylson/hestia-tools/render-vento-031/R6/r6_final_1080p_10s.mp4` (40 MB, 10 s, 1920×1080 @ 30 fps)
  - `/home/dennylson/hestia-tools/render-vento-031/R6/r6_final_contato.png`
  - `/home/dennylson/hestia-tools/render-vento-031/R6/r6_final_zoom_folhas.png`

---

## R7 — Duas regressões de teste de GPU em nuvens

1. **`render-atmosphere` — `cache_de_direcao_nao_tem_estrias_e_bate_com_a_cpu`**: **(b) defeito real no shader** (introduzido no commit `3a27226f7`, não em `ca9ab0705`, que só alterou o ramo `cloud_capture_detail`).
   - **Evidência**: em `crates/render/render-atmosphere/src/shaders/clouds.wgsl`, três simplificações divergiam da referência em CPU:
     1. `light_tau_with_reg` substituía `density_at_with_reg` por `density_cheap_wr` a partir de `k >= 2` (superestimando `tau` em bordas finas; só corrigir isto subiu `(128,16)` de `1,4796` / `72,6%` para `2,1936` / `59,3%`).
     2. `march_clouds_jitter` reutilizava `reg_cache` por até 250 m horizontais (`dot(dxy, dxy) > 62500.0`), enquanto a CPU recalcula o regime em cada passo.
     3. Quando `rho < 0,008`, `ls_lim` caía para `3u` em vez de `CLOUD_WISP_LOW_RHO_LIGHT_STEPS` (`5`).
   - **Correção (`0f24674e4`)**: removidas as três simplificações em `clouds.wgsl`, sem alterar tolerâncias nem o teste. Texel `(128,16)` passou de `1,4796` (`T=0,9373`) para **`5,1308` (`T=0,8240`)**, batendo com CPU 1 amostra (`5,3924`, erro `4,8%`) e CPU 4 amostras (`5,0829`, erro `0,9%`).
   - Saída do teste de GPU:
     ```text
     test cache_de_direcao_nao_tem_estrias_e_bate_com_a_cpu ... ok
     ```

2. **`render-service` — `captura_nuvens_coerente_mais_nitida_deterministica_e_interior_zero_custo`**: **(a) expectativa defasada do teste**.
   - **Evidência**: os dois casos externos passam (`padrao_tarde`: `corr=0,9992`, `hf_prev=368,47`, `hf_cap=411,19`; `camadas_poente`: `corr=0,9987`, `hf_prev=28,59`, `hf_cap=35,84`). A falha ocorria apenas na sala totalmente fechada (`closed`), porque a otimização de oclusão de céu (`c6c5580ea`, `frame_graph.rs`) pula nuvens também na prévia quando não há céu visível (`last_preview_cloud = None`).
   - **Correção (`0f24674e4`)**: adicionado `expect_preview_clouds: bool` em `crates/render/render-service/tests/nuvens_captura_refinada.rs`; para a sala fechada o teste agora exige `graph.cloud_preview_snapshot().is_none()` na prévia e mantém `assert_eq!(int_clouds, int_clear)` bit a bit na captura.
   - Saída do teste de GPU:
     ```text
     test captura_nuvens_coerente_mais_nitida_deterministica_e_interior_zero_custo ... ok
     ```

---

## Commits locais (`28988bf7f..HEAD`)

- `7cb83d55c` — `R1: gera guias auxiliares com AA e vidro no traçador para eliminar ripado translúcido`
- `bebc8ae1d` — `R2: usa guia híbrida fundo/reflexo e eleva piso adaptativo em pixels de vidro`
- `3c4662fba` — `R3: encerra raios GGX VNDF abaixo do horizonte em vez de refletir espelho falso`
- `27663188a` — `R4: cacheia nuvens em vídeo, faz refit O(N) do TLAS e reduz custo do vento para <= 5%`
- `b34ab3784` — `R5: cacheia MaterialSet instanciado, adiciona cena real de vegetação e modo cena no vento_bench`
- `0f24674e4` — `R7: corrige paridade GPU/CPU nas nuvens finas e alinha teste de sala fechada`

---

## Testes unitários finais (`--lib`)

- `render-core`: `ok. 98 passed; 0 failed; 0 ignored` (`0,02 s`)
- `render-atmosphere`: `ok. 155 passed; 0 failed; 0 ignored` (`7,53 s`)
- `render-raster`: `ok. 383 passed; 0 failed; 0 ignored` (`0,53 s`)
- `render-service`: `ok. 417 passed; 0 failed; 2 ignored` (`2,30 s`)
