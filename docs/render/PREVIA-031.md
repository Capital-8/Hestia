# Otimização e correções da prévia ao vivo (ramo `feat/op-previa-031`)

Base de comparação: `575d6f23f` (`integra/030` após a correção de edição de vegetação).
Cena de referência: 5.000 plantas, 19 espécies, grama 3D, vento ativo (`cena_5000_19sp.json`, 80,3 MiB).
Fora do escopo (intocados): `packages/render/src/vegetacao`, gerador de casas e defeitos de dia/noite em vídeo.

## Resumo antes × depois

| Medida | Antes (`575d6f23f`) | Depois (`feat/op-previa-031`) |
| --- | ---: | ---: |
| Primeiro quadro (frio, sem cache de atmosfera em disco) | 10.519 ms | **2.580 ms** (−75%) |
| Primeiro quadro (quente, cache em disco) | 10.519 ms | **2.350 ms** (−78%) |
| Edição durante aquecimento (p50 / pior, nuvens sem cache) | 600 / 1.236 ms | **202 / 274 ms** |
| Edição em 15 min (179 edições, p50 / p95 / pior) | 174 / 223 / 497 ms (5 min) | **188 / 233 / 327 ms** |
| Intervalo entre quadros (p95 / p99 / pior) | 25,5 / 55,6 / 605 ms (5 min) | **29,6 / 56,8 / 221 ms** (15 min) |
| VRAM fim / pico | 2.885 / 2.885 MiB | **1.990 / 1.990 MiB** (−31%) |
| GTT fim / pico | 540 / 1.154 MiB | **403 / 403 MiB** (−65% no pico) |
| RSS fim / pico (`VmHWM`) | 2.328 / 2.335 MiB | **1.468 / 1.525 MiB** (−35%) |
| Erros / falhas / reinícios (15 min, 39.088 quadros) | 0 / 0 / 0 (5 min) | **0 / 0 / 0** |

## 1. Carregamento (`< 4 s`)

Aproveitou-se e corrigiu-se o commit em andamento `b7133ce4b` (removido `ByteLru::contains` duplicado em `material.rs` e adicionados `PartialOrd, Ord` a `NormalConvention` em `scene.rs`), além de adicionar cache em disco atômico das tabelas da atmosfera (`tables_disk_cache.rs`, desativável via `HESTIA_ATMOS_DISK_CACHE=0`).

Decomposição do primeiro quadro quente (`carga_quente2.log`):
- abrir prévia (dispositivo + grafo): `354 ms`
- aplicar snapshot (decodificar + validar): `627 ms`
- `render_snapshot` (cópia + hash de conteúdo): `31 ms`
- 1º tique com quadro (CPU): `1.275 ms` (`run_preview_frame`: `1.245 ms`)
- 1º quadro publicado: `1.335 ms` após o 1º tique
- **Total**: **2.350 ms** (quente 1: `2.379 ms`; frio sem cache de disco: **2.580 ms**).

## 2. Edição durante aquecimento, materiais estáticos e não regressão

### Aquecimento da captura
Dois defeitos reais foram encontrados e corrigidos:
1. **Inanição do prazo de aquecimento** (`capture_warmup.rs:191`): em `FaseAquecimento::Aguardando`, a comparação `atual == chave` incluía a revisão da cena, reiniciando o atraso de 1.500 ms indefinidamente quando o usuário editava plantas a menos de 1,5 s de intervalo. Corrigido para `atual.config == chave.config` (com teste unitário `edicao_de_cena_nao_adia_aquecimento_aguardando`).
2. **Saturação da fila da GPU** (`atmosphere_link.rs`, `frame_graph.rs`): `prepare_capture_clouds` enviava até 128 blocos de nuvem + 32 de sombra (8 passos seguidos) antes de fazer `poll`. O aquecimento em segundo plano passou a usar orçamento próprio (`encode_still_cloud_cache_step_with_budget`: 1 bloco de nuvem + 1 de sombra, `poll` a cada passo, pausa de 15 ms e checagem de cancelamento antes de gravar no disco) e o redutor de ruído em segundo plano passou a limitar as threads a `(cores / 2).clamp(1, 2)`. A captura interativa não foi alterada.
3. **Alvo sintético no aquecimento** (`frame_graph.rs`, `capture_warmup.rs`): `aquecer_pipelines_da_captura` passou a usar uma cena sintética mínima (1 triângulo opaco + 1 fino translúcido) em `64×36`, sem duplicar a cena de 5.000 plantas na GPU secundária.

Medição com `--aquecimento` (4 fases: `inicial`, `hora->10.5`, `nuvens->0.75`, `qualidade->high`, gerando nuvens sem acerto em cache):
- **Antes do cadenciamento** (`aquecimento_profile.log`): `hora->10.5` p50 `822` / pior `846 ms`; `nuvens->0.75` p50 `600` / pior `1.236 ms`; `qualidade->high` p50 `241` / pior `1.114 ms` (total durante aquecimento: p50 **600 ms**, p95 **1.114 ms**, pior **1.236 ms**).
- **Depois do cadenciamento** (`aquecimento_depois_quente.log`): `inicial` p50 `188` / pior `266 ms`; `hora->10.5` p50 `200` / pior `228 ms`; `nuvens->0.75` p50 `201` / pior `274 ms`; `qualidade->high` p50 `215` / pior `269 ms` (total durante aquecimento: n=55, p50 **202 ms**, p95 **266 ms**, pior **274 ms**; fora do aquecimento: n=9, p50 **183 ms**, p95 **264 ms**, pior **264 ms**).
- **Nota honesta**: o aquecimento deixou de adicionar +650 a +1.050 ms; o pior caso (274 ms) acompanha o regime estável (264 ms), que ainda fica um pouco acima de 200 ms sob carga de edição contínua (188 ms na mediana em 15 min). Com `HESTIA_CLOUD_DISK_CACHE=0`, uma pausa externa do sistema entre `t=25–34 s` gerou picos isolados de 3,9–4,5 s na fase `inicial` (atingindo também `oidn=2.087 ms`, `pipe=3.715 ms` e `fora_aq=2.431 ms`); nas três fases seguintes o pior caso foi 269–282 ms.

### Materiais estáticos
`dirty_scene.rs` e `material_signature` (`upload.rs`) fazem desestruturação exaustiva de `SceneMaterial` (`subsurface`, `optics`, `ior`, `anisotropy`, `height_scale`, `sheen`, `clearcoat`, `clearcoat_roughness`); `textures_signature` e o cache de texturas (`textures.rs`) incluem `normal_convention`; `mix_mat_state` (`rt/world.rs`) passou a incluir `subsurface`. Há testes unitários dedicados cobrindo os 6 campos.

### Não regressão
- `--parede` (1 min, `teste_parede.log`): primeiro quadro `2.415 ms`, 19 edições p50 `221 ms`, pior `324 ms` (antes `959 ms`), intervalo pior `230 ms`, VRAM `1.730 MiB`, RSS `1.525 MiB`, 0 erros/reinícios.
- `--especie-nova veg_jeriva`: `2-inserida-incremental.png` e `3-mesma-cena-grafo-novo.png` **idênticos byte a byte**.

## 3. Os 6 testes que já falhavam

| Teste | Veredito | Prova e estado |
| --- | --- | --- |
| `idle_superficie_naga` | Expectativa antiga | O commit `7372ad08d` alterou `IDLE_FILL_PIXELS_PER_RECORD` de 4 para 2 (QHD ~161,1 MiB). Comentários e teste atualizados. **6/6 passam.** |
| `material_optics_naga` | Expectativa antiga | O commit `b7fb19e98` ampliou `gbuffer.wgsl` de `96.0` para `127.0` (códigos foliares 100..127, ainda `< 0,5`). **5/5 passam.** |
| `rt_shadow_naga` | Expectativa antiga | O commit `b7fb19e98` adicionou `@group(2)` (TLAS de vegetação + atlas alfa). **3/3 passam.** |
| `shader_validate` | Expectativa antiga | O commit `b7fb19e98` adicionou `vs_shadow_masked`/`fs_shadow_masked` em `shadow.wgsl`. **28/28 passam.** |
| `captura_sidecar` (antisserrilhado em blocos) | Defeito real parcial + compressão de claros | Halo do `tonemap.wgsl` (`hl_compress`) junto a arestas escuras foi corrigido (`max_halo` caiu para `0,0031` na vertical e `0,0042` na diagonal; ainda resta `0,0782` em 5 px na horizontal). Costura excelente (`1,02 / 1,04 / 1,02`). Os 16 lotes subpixel com peso igual funcionam (`0/16..10/16` visíveis passo a passo na vertical), mas com limiar `0,012` o teste ainda mede **60,9%** (vertical), **48,4%** (horizontal) e **68,9%** (diagonal) porque `hl_compress = 0,90` comprime `10/16..15/16` de céu para `0,002..0,012` abaixo do céu plano (contando `0,002`, ficam `76,8% / 81,9% / 83,5%`). **Teste não afrouxado.** |
| `captura_sidecar` (interior só com céu) | Defeito real | A correção de halo no `tonemap.wgsl` reduziu a razão global de `1,299` para **1,172** (interior `1,597 → 1,299`; céu da janela `0,994`). O excesso restante vem de vazamento de luz indireta externa nas paredes ao lado da janela (`1,992 / 1,639`). Filtrar `probe_sky` direto em `idle_eval_ddgi_cache` piorou o teto (`1,185 → 2,934`) e a razão global (`1,304`), então foi revertido. **Pendente.** |

*Observação:* `render-atmosphere/tests/correcao_030_ceu.rs::estrelas_mantem_escalas_e_densidades_da_029` já falhava fora do escopo (estrelas) e não foi alterado.

## 4. Memória em 15 minutos (`estresse_15min.log`)

A causa do salto antigo de 1,2 → 2,3 GB de RSS e 0,9 → 2,9 GB de VRAM era o grafo de aquecimento duplicando a cena de 5.000 plantas. Com a cena sintética mínima em `64×36`, **não há vazamento**:

| t (s) | FPS | Intervalo p50 / pior (ms) | Edições p50 / pior (ms) | VRAM (MiB) | RSS (MiB) | Erros |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 30 | 44,5 | 20,1 / 179 | 223 / 233 | 1.990 | 1.491 | 0 |
| 120 | 44,5 | 21,9 / 116 | 161 / 187 | 1.990 | 1.507 | 0 |
| 300 | 42,9 | 21,5 / 125 | 169 / 229 | 1.990 | 1.506 | 0 |
| 480 | 39,9 | 23,6 / 139 | 200 / 251 | 1.990 | 1.508 | 0 |
| 600 | 47,0 | 19,8 / 125 | 157 / 176 | 1.990 | 1.464 | 0 |
| 780 | 44,4 | 21,0 / 172 | 201 / 214 | 1.990 | 1.464 | 0 |
| 900 | 44,5 | 20,8 / 167 | 205 / 243 | 1.990 | 1.468 | 0 |

Pico `VmHWM`: `1.525 MiB` · GTT fim/pico: `403 MiB` · 39.088 quadros · 179 edições (`mover` p50 `185` / pior `327 ms`, `inserir` p50 `188` / pior `236 ms`, `apagar` p50 `190` / pior `287 ms`; aplicar delta p50 `2,58 ms`, pior `4,50 ms`).

## 5. Comparação visual (`antes.png` × `depois.png`)

Gerada na mesma câmera fixa (`--especie-nova veg_jeriva`, `windPreviewLive = false`) a partir de `575d6f23f` (`antes.png`) e deste ramo (`depois.png`), salva em `~/hestia-tools/previa-gemini-031/comparacao_antes_depois.png`:
- Diferença média por canal: **2,89 / 255** (desvio com sinal `+0,30`, `px > 10`: `8,41%`).
- Inspeção visual lado a lado: vegetação, troncos, sombras, grama e céu equivalentes, sem regressão de textura ou iluminação.

## 6. Suítes executadas

- `render-core --lib`: **100 passaram**, 0 falharam
- `render-atmosphere --lib`: **158 passaram**, 0 falharam
- `render-post --lib`: **177 passaram**, 0 falharam
- `render-raster --lib`: **397 passaram**, 0 falharam
- `render-raster` (`idle_superficie_naga`, `material_optics_naga`, `rt_shadow_naga`, `shader_validate`): **6 + 5 + 3 + 28 = 42 passaram**, 0 falharam
- `render-service --lib`: **430 passaram**, 0 falharam, 2 ignorados
- `render-service --test editacao_ao_vivo` (GPU): **3 passaram**, 0 falharam
- `captura_sidecar` (`previa_de_interior_diurno_fica_perto_da_captura_final`, GPU): **1 passou**, 0 falharam

## 7. O que não ficou bom

1. **Meta estrita de `< 200 ms` no pior caso de edição**: a mediana ficou em `188 ms` (15 min) e o pico de aquecimento caiu de `1.236 ms` para `274 ms`, mas o pior caso absoluto em 15 min ainda bateu `327 ms` (e `264–274 ms` durante trocas contínuas de cenário no `--aquecimento`).
2. **Tempo total do aquecimento em segundo plano sem cache de disco**: cadenciar 1 bloco de nuvem + 1 de sombra com pausa de 15 ms alongou o aquecimento frio de ~6–9 s para ~23–29 s em troca de não travar a prévia ao vivo.
3. **Resquício de halo na barra horizontal**: 5 px em `x=520..524, y=199` ainda apresentam `max_halo=0,0782` (vertical e diagonal já estão em `0,0031` e `0,0042`).
4. **Dois testes de `captura_sidecar` seguem abaixo da meta**: antisserrilhado em blocos (`60,9% / 48,4% / 68,9%` com limiar `0,012` devido à compressão forte de claros + 16 posições Halton discretas) e razão prévia/captura no interior iluminado só pelo céu (`1,172` global / `1,299` interior por vazamento externo nas paredes da janela).
5. **Teste de estrelas fora do escopo**: `render-atmosphere/tests/correcao_030_ceu.rs::estrelas_mantem_escalas_e_densidades_da_029` permanece falhando.
