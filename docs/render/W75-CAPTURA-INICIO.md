# W75 — captura começa na hora (sem segundos parados e barra sem mover)

**Data:** 2026-11-28 · **Ficha:** W75 · **Estado:** CPU implementada e testada; tempos de GPU a medir na
janela do coordenador. **Contrato:** só aditivo (`render.job.progress.stage` opcional; backend antigo
continua funcionando).

## Causa (verificada no código)

O clique em Capturar já emitia um `render.job.progress` no início do job, mas a fase entrava em
`rendering` (20 %) **antes** de `GpuStillRenderer::render_capture`:

1. `FrameGraph::new` (device + pipelines + alvos) no tamanho da saída;
2. `begin_capture` → `prepare_capture_clouds` (até `CAPTURE_CLOUD_PREP_MAX_FRAMES = 96` quadros até o
   cache de direção fechar) e `prepare_capture_gi` (1 quadro completo + `DDGI_CAPTURE_PASSES = 8` ×
   `ceil(2048/256) = 8` despachos = 64 despachos do DDGI);
3. só então a 1ª amostra, com a fração saltando de 0,20 para o primeiro `0,20 + 0,66 × 1/N`.

Resultado no app: a barra ficava em 20 % (ou antes) por segundos, sem nenhuma fase visível, porque o
front só tinha amostras para mostrar. O trabalho pesado era real; o silêncio é que era mentira.

## O que mudou

### 1. Pré-aquecimento em segundo plano (`capture_warmup.rs` + `PreviewRenderer`)

- Logo depois da **1ª prévia publicada**, `PreviewRenderer::agendar_aquecimento` sobe uma thread
  (`hestia-aquecimento-captura`) que cria um `FrameGraph` na geometria base da prévia e chama
  `FrameGraph::warm_capture_resources(settings)`:
  - compila todos os pipelines do grafo (o mesmo `GpuContext` lê o cache de pipelines da W43 em
    `$XDG_CACHE_HOME/hestia/render/pipelines/` e o grava no `Drop`);
  - aloca o mapa de sombra no plano `QualityPlan::for_capture` (4 096², 4 cascatas);
  - aloca o volume DDGI do preset de captura (`DdgiLink`).
- **Nada bloqueia o laço da prévia:** o agendamento é não bloqueante (`Aquecimento::iniciar` só sobe a
  thread; `try_take` usa `try_recv`), e o resultado fica numa caixa de profundidade 1.
- No clique, `session` consome o grafo (`PreviewRenderer::take_capture_warmup`) e o entrega em
  `ActiveJob::start_with_preview_graph` → `GpuStillRenderer`. O still então só faz `resize` para a
  resolução pedida (quando difere da prévia) e a preparação de nuvens/GI — os pipelines e as texturas
  caras já existem.
- Sem grafo pronto (clique imediato, OOM, sem GPU) o job cria o grafo no caminho antigo; o
  aquecimento nunca é pré-requisito. Um novo aquecimento é armado quando a captura termina
  (`resume_after_capture`).
- **Gancho documentado (outra frente — Gemini):** reaproveitar as amostras do repouso e o DDGI que a
  prévia já convergiu **não** é feito aqui. `warm_capture_resources` não lê nem reaproveita nenhum
  quadro da prévia; a convergência do DDGI da captura continua em `prepare_capture_gi`.
- **Custo aceito:** o grafo aquecido fica vivo até o clique e ocupa VRAM (alvos da prévia + sombra
  4 096² + volume DDGI). Em GPU apertada o `FrameGraph::new` devolve `None` e o job segue pelo
  caminho antigo; se a alocação falhar dentro de `warm_capture_resources`, o job da captura também
  falharia no clique — a diferença é o momento. O pipeline de céu/nuvens continua preguiçoso (é
  compartilhado com a prévia) e usa o cache W43 em disco quando a captura o cria.

### 2. Progresso honesto (Rust + front)

- A preparação virou uma fase própria: `JobState` entra em `preparing` com `stage` opcional
  (`pipelines`, `clouds`, `gi`) e fração dentro de `0,08..0,20`:

| Etapa | Faixa global | Emissão |
| --- | ---: | --- |
| `pipelines` (criação/compilação do grafo) | 0,08 → 0,10 | início e fim da criação |
| `clouds` (cache por direção) | 0,10 → 0,15 | a cada 8 quadros de preparo (≤ 96) |
| `gi` (DDGI) | 0,15 → 0,20 | a cada 4 despachos (64) e 1,0 no fim |
| amostras (`rendering`) | 0,20 → 0,86 | como na W35a |

- `begin_capture_with_progress` mantém `begin_capture` como estava (delega com callback vazio).
- O 1º evento continua saindo **antes de qualquer trabalho pesado** (no começo de `run_still_with`);
  agora ele é seguido de etapas que movem a barra, em vez de um salto de 0 para 0,20.
- No fio, `render.job.progress` ganhou `stage` (opcional, omitido quando ausente). Rust e TS aceitam
  backend antigo (campo ausente → `null` → linha genérica "Preparando…").
- O front (`CaptureProgressBar`) mostra `Preparando… (pipelines|nuvens|luz indireta)` enquanto há
  etapa e volta a `Amostras N/M` na 1ª amostra. A troca de etapa fura o limite de 10 Hz do
  `RastreadorProgresso` (é mudança visível mesmo com a mesma fração).

## Tempos (CPU, com dublês; sem GPU)

Medido pelo teste `job::still::tests::primeiro_progresso_sai_antes_do_preparo_pesado_e_etapas_avancam`
(dublê que dorme 300 ms na preparação):

| Marco | Tempo |
| --- | ---: |
| 1º evento de progresso após o pedido | **< 1 ms** (limite do teste: ≤ 200 ms) |
| Etapas publicadas antes da 1ª amostra | 6 (`pipelines`×2, `clouds`×2, `gi`×2) |
| Faixa da preparação | 0,08 → 0,20 (0,12 de barra andando) |
| 1ª amostra | só depois de `prepare_capture` (≤ 300 ms no dublê) |

O tempo real de cada etapa depende da GPU e do estado do cache de nuvens; a janela do coordenador
deve medir `preparing → 1ª amostra` no app com o projeto real. O que a W75 garante é que a barra e o
texto acompanham **o que está rodando**, e que o clique não paga a criação do grafo quando o
aquecimento já terminou.

## Testes (valores literais)

- `render-service/src/capture_warmup.rs` — `iniciar` não bloqueia (< 200 ms com gerador preso),
  resultado entregue com teto de 2 s, falha libera o estado, não sobe dois trabalhos.
- `render-service/src/job/still.rs`:
  - `faixas_da_preparacao_sao_literais_e_monotonas`: 0,08 / 0,10 / 0,125 / 0,15 / 0,175 / 0,20;
    `NaN` e `2,0` não saem da etapa;
  - `primeiro_progresso_sai_antes_do_preparo_pesado_e_etapas_avancam`: 1º evento ≤ 200 ms, etapas
    `["pipelines","pipelines","clouds","clouds","gi","gi"]`, início 0,08 e fim 0,20, amostra sem
    `stage`.
- `render-protocol` — `etapa_da_preparacao_e_aditiva_no_progresso` (com e sem o campo).
- Front: `job.test.ts` (etapa propaga e troca fura o limite de 10 Hz), `CaptureProgressBar.test.ts`
  (linha "Preparando… (nuvens)", genérica no backend antigo e ausente nas amostras), i18n nos 7
  idiomas.

## Portão e pendências

- `cargo test -p render-service --lib` (250 testes), `cargo test -p render-protocol --lib`,
  `cargo clippy -p render-service -p render-protocol --lib --tests`, `npm run typecheck`,
  `eslint`, `check-render-contracts --strict`: verdes.
- **Pré-existente no HEAD (não tocado pela W75):** `render-protocol/tests/decode.rs::output_invalido_segue_o_schema`
  e `tests/render/contract/parity.test.ts::stillSamplesInvalid` esperam `samples = 1` inválido, mas a
  W35a passou a aceitar `1..=65536`; `render.test.ts` acusa `es/render.lighting.sun` igual ao PT
  (herdado da G-luminarias).
- **Coordenador confere no app:** abrir a view Render e, logo após a 1ª prévia, capturar: o diálogo
  deve mostrar "Preparando… (…)" com a barra andando; a 1ª amostra troca para "Amostras N/M". Medir
  no banco de prova o tempo de `preparing` até a 1ª amostra e comparar com a abertura fria (sem
  aquecimento).
