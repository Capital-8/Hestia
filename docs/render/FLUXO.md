# FLUXO — jornada, sessão e persistência da view Render (F0.4)

**Task:** F0.4 · **Data:** 2026-11-20 · **Branch:** `feat/render-enscape-like`
**Status:** proposta para o gate F0.7. Não implementa nada; não altera código de produção.
**Escopo:** comportamento da view `render` na v1 (still + galeria), contrato de cena em alto nível, sessão, persistência e fluxos futuros.
**Fora de escopo:** formato do protocolo e arquitetura do worker (F0.5), números de benchmark (F0.6), shaders, UI detalhada (ver `docs/render/UI.md`).

Convenções deste documento: **[C]** veio de decisão/evidência já registrada; **[P]** proposta desta task; **[v2]** explicitamente fora da v1.

Documentos de apoio:

- `docs/render/PLANO-EXECUCAO.md` — decisões congeladas.
- `docs/render/enscape-like/INVENTARIO.md` — comportamento observado no Enscape.
- `docs/render/enscape-like/SPEC-CENA-E-CAPTURA.md` — cena, captura, job e protocolo proposto.
- `docs/render/SCHEMAS.md` — forma canônica de `RenderSettings`, do request e do `Project.render` (§1–§6).
- `docs/render/enscape-like/SPEC-ATMOSFERA-V2.md` + `SPEC-ATMOSFERA-V2-COMPLEMENTO.md` — modelo de atmosfera e
  campos do painel (a `SPEC-ATMOSFERA` v1 é **histórica**; não é fonte deste fluxo).
- `docs/render/enscape-like/SPEC-QUALIDADE-PRESETS.md` — presets e orçamento por preset (F0.16).
- `docs/render/enscape-like/ANALISE-INSTALADOR.md` — a fonte do frame é a cena, nunca um screenshot.
- `docs/render/BENCHMARK.md` — metas de fps, tempo de still, memória e determinismo (F0.6).
- Código atual que este fluxo precisa respeitar: `packages/plugin-api/src/scene.ts` (contrato de cena), `crates/hestia-renderer/src/state.rs` (snapshot/delta), `apps/web/src/editor/openViews.ts` (abas/vistas), `apps/web/src/editor/sessao.ts` (retomada de F5).

---

## Resumo executivo

1. **Render é uma view/aba, não uma janela.** Entra por **Vista ▸ Renderizar**, ocupa o palco, mantém a barra de título, a faixa e as abas. O overlay atual (`LiveRenderOverlay`) é protótipo e será substituído. **[C]**
2. **Uma sessão por projeto.** `RenderSession` guarda câmera, modo de navegação, estado da máquina, job atual e resultado. Só existe uma aba Render; abrir de novo ativa a existente. **[P]**
3. **A máquina tem 7 estados:** `idle`, `preparing`, `preview`, `rendering-still`, `paused`, `done`, `error`. O job de captura tem fases próprias (`queued…writing`) que **não** viram estados de sessão. **[P]**
4. **A cena é o contrato:** snapshot + deltas por revisão, iguais ao protocolo 1.1 (`scene.snapshot`/`scene.delta`), com malhas, materiais e texturas. Câmera, atmosfera, overrides e qualidade **não** são cena; são sessão/settings. **[C]**
5. **Durante o still a cena e a câmera ficam congeladas.** O job captura exatamente a revisão e a pose do momento do pedido; deltas que chegarem ficam na fila e são aplicados ao voltar à prévia. **[P]**
6. **Still é re-render na resolução pedida**, nunca upscale do viewport. Saída v1: **PNG sRGB e/ou EXR linear**, com alpha opcional. Camadas de profundidade/IDs ficam para a v2. **[C]**
7. **Persistência:** `Project.render` guarda atmosfera, qualidade, overrides e padrões de saída; a câmera e a prévia ficam na sessão; a galeria fica no IndexedDB (metadados + miniatura) e os arquivos no disco (desktop) ou blob (web). **[P]**
8. **Um job por vez**, com progresso, ETA, cancelamento e limpeza de arquivos parciais. **[C]**
9. **Sair da aba durante um still pede confirmação e cancela**; sair durante a prévia preserva a câmera na sessão. Captura em segundo plano é v2. **[P]**
10. **Panorama e vídeo são v2** (F5), com fluxo e formatos descritos aqui apenas para não bloquear a arquitetura. **[C]**

---

## 1. Premissas, atores e glossário

### 1.1 Decisões herdadas

| # | Decisão | Efeito neste fluxo |
|---|---|---|
| 1 | Somente view `render`, sem janela separada | A aba Render vive no `openViews`; nenhum processo de janela própria. |
| 2 | Ambiente/qualidade/presets no projeto; câmera/preview na sessão | `Project.render` vs. `RenderSession` (§5). |
| 3 | v1: still + galeria; panorama/vídeo na v2 | Saída v1 limitada a still; botões de panorama/vídeo desabilitados. |
| 4 | v1: orbit + fly; walk com colisão na v2 | Sem gravidade, colisão ou altura de olho fixa na v1. |
| 5 | v1: materiais somente leitura + overrides | Overrides de render por material; edição do material do projeto na v2. |
| 6 | v1: worker nativo Rust; renderer não é WebGL2 in-process | A view conversa com um backend; o overlay WebGL2 atual é legado. |
| 7 | Rust para o caminho quente; TS para UI, protocolo, galeria e ciclo de vida | O fluxo de sessão/job é orquestrado em TS. |
| 8 | Web (**decisão A, 2026-11-20**): mesma base Rust em WASM; desktop sidecar | O fluxo trata o backend como opaco. Web v1: prévia + still + galeria; vídeo e camadas EXR/IDs na v2; sem socket/filesystem nativo (worker WASM + WebGPU, OPFS/File System Access/download). |

### 1.2 Atores

| Ator | Papel |
|---|---|
| **Usuário** | Abre a view, navega, ajusta atmosfera, captura, organiza a galeria. |
| **Render view (TS)** | Máquina de estados, painel, HUD, ponte com o backend, galeria. |
| **Render backend (Rust)** | Recebe cena/settings/job, desenha a prévia, re-renderiza o still, grava arquivos. |
| **Host/editor** | Projeta a cena, publica snapshot/deltas, grava `Project.render` e mantém o desfazer. |
| **Galeria (TS + IndexedDB)** | Índice de capturas, miniaturas, metadados e ações. |

### 1.3 Glossário

| Termo | Significado |
|---|---|
| **Sessão** | `RenderSession`: estado vivo da aba Render (câmera, modo, job, resultado). Não vai para o arquivo do projeto. |
| **Prévia** | Laço interativo do backend, em resolução/qualidade de prévia. |
| **Still** | Job de captura de uma imagem na resolução pedida. |
| **Job** | Unidade de trabalho do backend (`render.still.request`), com `jobId`, fases e `outputs[]`. |
| **Snapshot** | Cena completa em uma revisão. |
| **Delta** | Alterações incrementais sobre `baseRevision`. |
| **Override** | Substituição de aparência de um material **só no render**; não altera o material do projeto. |
| **Galeria** | Acervo de capturas do projeto, independente do arquivo `.hestia.json`. |

---

## 2. Jornada do usuário

### 2.1 Entradas

| Entrada | Onde | Resultado |
|---|---|---|
| **Vista ▸ Renderizar** | Aba Vista, painel Apresentação | Abre (ou ativa) a aba Render. |
| **Galeria de renderização** | Aba Vista, painel Apresentação | Abre a aba Render já no modo Galeria. |
| **Retomada de F5** | Sessão da aba | Reabre a aba Render e restaura câmera e painel; não reinicia um still que estava em andamento. |
| **Link/atalho de comando** | Busca de comandos (se existir) | Mesma ação de Vista ▸ Renderizar. **[P]** |

Fora da v1: abrir o Render a partir de um ponto de vista 3D salvo, de uma prancha ou de um plugin. **[v2]**

### 2.2 Passo a passo

| # | Passo | O que o usuário faz | O que o sistema faz | O que aparece | Se falhar |
|---|---|---|---|---|---|
| 1 | **Entrada** | Clica em Renderizar | Se já existe aba Render, ativa; senão cria `OpenView {kind:'render'}` e assume o palco | Aba Render ativa, faixa contextual Render, docks somem | Ação desabilitada se o kernel ainda carrega ou não há projeto |
| 2 | **Abertura da view** | — | Cria a `RenderSession`, lê `Project.render` (ou semeia padrões), escolhe a câmera inicial | Esqueleto da view: canvas neutro + painel + estado "Preparando" | Projeto sem geometria → estado vazio (§9.1 do UI) |
| 3 | **Preparação da cena** | Pode cancelar | Inicia o backend, faz o handshake, envia o snapshot, prepara atmosfera/sombras | Lista de etapas com progresso e botão Cancelar | Backend ausente/GPU indisponível → `error` com diagnóstico |
| 4 | **Prévia** | Orbita, voa, ajusta sol/nuvens/exposição, vê o resultado ao vivo | Aplica deltas e settings; reduz a qualidade durante o movimento e refina ao parar | Canvas ao vivo, HUD com modo/FPS/resolução, painel de settings | Cena mudou demais/revisão fora de ordem → resync automático |
| 5 | **Still** | Clica em Capturar, escolhe resolução/formato | Congela cena/câmera, envia o job, reporta fases, grava PNG/EXR | Barra de progresso, % e ETA; Cancelar | Erro de job vira banner com retorno à prévia; erro de sessão vira `error` |
| 6 | **Galeria** | Abre a galeria, renomeia, abre, revela, exclui | Indexa a captura, gera miniatura, filtra por projeto | Grade de miniaturas + detalhe da captura | Arquivo ausente → card "arquivo ausente" com religar/re-renderizar |
| 7 | **Fechar/voltar** | Fecha a aba (×) ou clica em Fechar render | Confirma se há job; cancela, libera GPU, para o backend | Volta à aba anterior; docks e barra de controle voltam | Processo/worker órfão → recuperação na próxima abertura |

### 2.3 Jornada em uma linha

```
Vista ▸ Renderizar
   → [idle] → preparar → [preparing] → primeira imagem → [preview]
   → navegar/ajustar → capturar → [rendering-still] → [done] → galeria
   → voltar à prévia → fechar aba
```

### 2.4 Regras de navegação entre telas

- A aba Render é **singleton**: nunca há duas.
- Trocar para outra aba durante `preview` não destrói a sessão: a prévia pausa (`pauseReason:'inactive'`) e o backend continua montado; ao voltar, retoma sem reenviar a cena. **[P]**
- Trocar de aba durante `rendering-still` pede confirmação e **cancela** o job (D3).
- Fechar a aba (×) encerra a sessão e o backend; a câmera e o painel ficam no `sessionStorage` para a próxima abertura.
- F5 durante `rendering-still` perde o job; arquivos parciais são limpos na próxima abertura (§6.5).
- Fechar o app com a view aberta não bloqueia; o backend morre com o processo.

---

## 3. RenderSession

### 3.1 O que a sessão guarda

```ts
interface RenderSession {
  state: 'idle' | 'preparing' | 'preview' | 'rendering-still' | 'paused' | 'done' | 'error';
  backend: BackendHandle | null;       // sidecar nativo ou worker WASM
  camera: RenderCamera;                // pose + fov/projeção; NÃO vai para o projeto
  navMode: 'orbit' | 'fly';
  pauseReason?: 'user' | 'hidden' | 'inactive' | 'gallery';
  sceneRevision: number | null;        // última revisão aplicada
  pendingDeltas: boolean;              // chegaram deltas durante o still
  job: RenderJob | null;               // job de still em andamento
  result: StillResult | null;          // saída do último still bem-sucedido
  error: RenderFailure | null;         // escopo session|job + código
  panel: { advanced: boolean; openSections: string[]; width: number };
  gallery: { open: boolean; filter: GalleryFilter; selectedId: string | null };
  captureDraft: { width: number; height: number; formats: ('png'|'exr')[]; samples: number };
}
```

**[P]** A sessão fica em um store próprio (ex.: `renderSession.ts`), fora de `UiState` e fora de `DialogKind`; a aba é `OpenView {kind:'render'}`. Isso evita que o editor re-renderize a cada frame e permite testar a máquina sem DOM.

### 3.2 Estados

| Estado | Entra quando | O que está vivo | Ações permitidas | Observação |
|---|---|---|---|---|
| `idle` | Sessão criada, projeto vazio, preparação cancelada ou backend parado | Nada (sem processo/worker) | Iniciar, Fechar (volta à edição) | Também é o estado do projeto vazio |
| `preparing` | Abrir a view com cena; retry; remontagem pedida | Backend, handshake, snapshot, warmup | Cancelar, Fechar | Progresso por etapa, não % falso |
| `preview` | Primeira imagem pronta | Backend + laço interativo | Navegar, ajustar, capturar, pausar, fechar | Estado normal de uso |
| `rendering-still` | Job aceito | Backend + job; prévia suspensa; cena/câmera travadas | Cancelar, Fechar (confirma) | Fases do job aparecem no progresso |
| `paused` | Usuário pausa, aba oculta ou galeria aberta | Backend vivo, sem desenhar | Retomar, ajustar (aplica ao retomar), capturar, fechar | Economiza GPU |
| `done` | Job concluído e `outputs[]` válidos | Backend + resultado em memória + item da galeria | Voltar à prévia, nova captura, abrir galeria, fechar | Qualquer ajuste/navegação volta à prévia |
| `error` | Falha de sessão ou de job | Diagnóstico; backend pode estar morto | Tentar de novo, voltar à prévia (job), fechar, copiar detalhes | `scope` distingue sessão de job |

### 3.3 Transições

| De | Evento | Guarda | Para | Efeitos |
|---|---|---|---|---|
| `idle` | `open` com cena | projeto tem geometria | `preparing` | Inicia backend |
| `idle` | `open` sem cena | — | `idle` | Estado vazio; não inicia backend |
| `idle` | `start` | — | `preparing` | Botão "Iniciar" (após cancelar a preparação) |
| `idle` | `retry` | — | `preparing` | Recomeça do zero |
| `preparing` | `first-frame` | cena aplicada | `preview` | Liga o laço |
| `preparing` | `cancel` | — | `idle` | Para backend; limpa estado |
| `preparing` | `fail` | — | `error` | `scope:'session'` |
| `preview` | `pause` | — | `paused` | Para o laço; mantém recursos; `pauseReason:'user'` |
| `preview` | `tab-hidden` | após 5 s | `paused` | Pausa automática; `pauseReason:'hidden'` |
| `preview` | `tab-inactive` | — | `paused` | `pauseReason:'inactive'`; backend segue vivo |
| `preview` | `gallery-open` | — | `paused` | `pauseReason:'gallery'` |
| `preview` | `still-request` | backend pronto | `rendering-still` | Congela câmera/cena, envia job |
| `preview` | `session-fail` | — | `error` | `scope:'session'` |
| `paused` | `resume` | — | `preview` | Desenha um quadro |
| `paused` | `tab-active` | `pauseReason:'inactive'` | `preview` | Retoma ao voltar para a aba |
| `paused` | `tab-visible` | `pauseReason:'hidden'` | `preview` | Retoma só a pausa automática |
| `paused` | `gallery-close` | `pauseReason:'gallery'` | `preview` | Retoma ao fechar a galeria |
| `paused` | `still-request` | backend pronto | `rendering-still` | Captura a pose atual |
| `paused` | `close` | — | `idle` | Finaliza |
| `rendering-still` | `job-done` | `outputs[]` válidos | `done` | Cria item da galeria |
| `rendering-still` | `job-cancelled` | — | `preview` | Aplica deltas pendentes |
| `rendering-still` | `job-error` | — | `error` | `scope:'job'`; cena preservada |
| `rendering-still` | `session-fail` | — | `error` | `scope:'session'`; backend morto |
| `done` | `back` / `navigate` / `settings-change` | — | `preview` | Descarta foco no resultado |
| `done` | `still-request` | — | `rendering-still` | Nova captura |
| `done` | `close` | — | `idle` | Finaliza |
| `error` | `retry` | `scope:'session'` | `preparing` | Reinicia backend |
| `error` | `retry-still` | `scope:'job'` e `retryable` | `rendering-still` | Novo `jobId`, mesma pose/settings |
| `error` | `dismiss` | `scope:'job'` | `preview` | Mantém a cena |
| `error` | `close` | — | `idle` | Finaliza |
| qualquer | `close` | job ativo | `idle` | Confirma antes (UI) |

### 3.4 Diagrama

```
                         ┌──────────────────────────────┐
                         │             idle             │
                         └──────────────────────────────┘
                              │ start            ▲ close (de qualquer estado)
                              ▼                  │
  ┌───────────────┐  first-frame  ┌───────────┐  pause  ┌───────────┐
  │  preparing    │ ────────────► │  preview  │ ──────► │  paused   │
  └───────────────┘               └───────────┘ ◄────── └───────────┘
        │ cancel                        │   ▲   resume        │
        ▼                               │   │                 │ still-request
      idle                              │   │                 ▼
                                        │   │        ┌─────────────────┐
                       still-request    │   │        │ rendering-still │
                    ────────────────────┘   │        └─────────────────┘
                                            │           │          │
                                     job-cancelled      │ done     │ job-error
                                            │           ▼          ▼
                                            │      ┌────────┐  ┌────────┐
                                            └───── │  done  │  │ error  │
                                                   └────────┘  └────────┘
                                                        │ back      │ dismiss (job)
                                                        └───────────┴──► preview
```

Legenda: qualquer estado pode ir para `error` (`scope:'session'`) numa falha de backend; `error` de sessão volta por `retry` para `preparing`. `close` em qualquer estado finaliza a sessão. Trocar de aba em `preview` entra em `paused` (`pauseReason:'inactive'`). O diagrama omite as setas de erro para não virar teia.

### 3.5 Cancelamento

| Situação | Mecanismo | Resultado | Arquivos |
|---|---|---|---|
| Cancelar `preparing` | Para o backend/worker | `idle` com "Iniciar" | Nenhum |
| Cancelar still | `render.cancel {jobId}` | `preview` após `error cancelled` | Parciais removidos pelo backend |
| Cancelar após `done` (corrida) | Ignora o cancelamento | Mantém `done` e o resultado | Mantidos |
| Fechar aba com still | Confirmação → cancel + finalize | `idle` → desmonta | Parciais removidos |
| F5/app fechado com still | Processo morre | Nada a mostrar | Limpeza na próxima abertura |
| Timeout de job | Backend reporta `timeout` | `error` (`job`) | Parciais removidos |

Regras:

- O botão vira **"Cancelando…"** após o clique e não aceita segundo clique.
- A UI só considera o cancelamento concluído quando chega `error cancelled` (ou `done`, na corrida).
- Cancelar **não** apaga capturas já concluídas da galeria.

### 3.6 Ciclo de vida do backend

| Evento | Desktop (sidecar nativo) | Web (worker WASM, decisão A) |
|---|---|---|
| Primeira preparação | Inicia o processo sob demanda | Cria o worker e carrega o módulo |
| Trocar de aba (preview) | Processo segue vivo; laço pausa | Worker segue vivo; laço pausa |
| Fechar a aba (×) | Encerra o processo e libera a GPU | `terminate()` no worker |
| Reabrir | Novo processo; cache de LUTs/ruído em disco acelera | Novo worker; módulo em cache HTTP; cache de LUTs em OPFS é v2 |
| Crash | Uma tentativa automática de reinício; depois `error` | Uma tentativa; depois `error` |
| Atualização do app | Sidecar e app na mesma versão; incompatível = `error` | Módulo e app na mesma versão |

**[P]** Não manter o backend "morno" entre aberturas na v1. Se o custo de preparação incomodar, D4 decide um *grace period* de 60 s.

### 3.7 Erros

`RenderFailure` carrega `scope`, `code`, `message`, `retryable`, `detail` (sem pixels) e `jobId?`.

| Código | Escopo | Quando | Ação oferecida |
|---|---|---|---|
| `backend_unavailable` | session | Sidecar ausente, worker não carrega | Reinstalar / abrir no desktop |
| `backend_crash` | session | Processo/worker morreu | Tentar de novo |
| `gpu_unavailable` | session | Sem dispositivo gráfico utilizável | Requisitos / copiar diagnóstico |
| `gpu_lost` | session | Device removido/reiniciado | Tentar de novo |
| `out_of_memory` | session ou job | VRAM/RAM insuficiente | Reduzir resolução/qualidade |
| `scene_too_large` | session | Snapshot acima do limite do canal | Mensagem; F0.5 decide chunking |
| `permission_denied` | session | Capacidade `render.*` não concedida | Falar com o administrador |
| `invalid_settings` | job | Campo fora de faixa/combinação inválida | Corrigir no painel |
| `asset_missing` | job | HDRI/textura referenciada sumiu | Religar arquivo |
| `io` | job | Sem permissão/disco cheio ao gravar | Escolher outra pasta |
| `cancelled` | job | Cancelamento confirmado | — |
| `timeout` | job | Job sem progresso no prazo | Tentar de novo |

Regras:

- Erro de **job** não derruba a sessão: a cena continua montada. A sessão entra em `error` com `scope:'job'` apenas para manter o diagnóstico; a UI mostra um banner sobre o último quadro e "Voltar à prévia" faz `dismiss`.
- Erro de **sessão** oferece "Tentar de novo" (reprepara) e "Copiar diagnóstico".
- Nenhuma mensagem de erro mostra caminho interno sem ação; caminhos longos são truncados no meio.
- O status bar nunca fica em silêncio: todo erro tem uma linha curta e um detalhe sob demanda.

### 3.8 Concorrência e travas

| Recurso | `preview` | `rendering-still` | `done` |
|---|---|---|---|
| Câmera | livre | travada na pose do pedido | livre (sair do done) |
| Settings | aplicam ao vivo | painel desabilitado | editar volta à prévia |
| Deltas de cena | aplicam | enfileirados | aplicam ao voltar |
| Navegação | livre | desabilitada | livre (sai do done) |
| Captura | uma por vez | — | uma por vez |
| Galeria | abre pausando a prévia | indisponível | disponível |

- **Um job por `RenderInstance`** (F0.2 §5.4). O botão Capturar fica desabilitado enquanto houver job.
- Pausa manual (`user`) não retoma sozinha; pausa por aba oculta (`hidden`) retoma ao voltar; pausa por troca de aba (`inactive`) retoma ao voltar; pausa da galeria (`gallery`) retoma ao fechar.
- Se um delta chegar durante o still, `pendingDeltas = true`; ao voltar, aplica ou pede `scene.resync` se a revisão não casar.
- O resultado do still é rotulado com a revisão capturada; se a cena já mudou, o card da galeria mostra "captura de uma revisão anterior" (informativo, não erro).

---

## 4. Contrato de cena (alto nível)

### 4.1 O que entra

O render usa o **mesmo contrato de cena** do protocolo 1.1 (`packages/plugin-api/src/scene.ts`), com as convenções já fixadas: metros, radianos, eixos destro com **+X leste, +Y norte, +Z cima**, matriz 4×4 em colunas.

| Bloco | Conteúdo | Uso no render |
|---|---|---|
| `entities[]` | `id`, `kind`, `levelId`, `transform`, `visible`, `mesh { positions, normals?, uvs?, indices, groups, hash }` | Geometria e materiais por grupo |
| `materials[]` | `id`, `name`, `color`, `gloss`, `opacity`, `textures`, `textureMapping` | PBR base; overrides por cima |
| `textures[]` | `id`, `mime`, `hash`, `uri` | Bytes carregados fora do protocolo, por hash/URI |
| `units` / `axes` | fixos (`m`, `rad`, `+Z`) | Conversão zero |
| `projectId` / `projectName` | identidade | Nomear a sessão e a galeria |
| `revision` | contador crescente | Base dos deltas |

O que **não** é cena e viaja por outro canal:

| Dado | Canal | Motivo |
|---|---|---|
| Câmera | Sessão / mensagem de câmera | Decisão 2: câmera na sessão |
| Atmosfera, sol, nuvens, névoa | `render.settings.set` (proposto) | Settings do projeto (`SCHEMAS §1`, V2 + Complemento) |
| Exposição/grade | `render.settings.set` | Settings do projeto; **lente** (FOV, projeção, near/far, DOF) vai na câmera de sessão (C-R9) |
| Qualidade de prévia | Sessão | Não suja o projeto |
| Overrides de material | Mensagem de overrides | Não altera o material do projeto |
| Pedido de still | `render.still.request` | Job |

### 4.2 O que não entra

- Anotações: cotas, textos, etiquetas, nuvens de revisão, símbolos.
- Níveis, grades, planos de referência e linhas de nível.
- Pranchas, vistas, tabelas, famílias e qualquer metadado de documentação.
- Seleção, alças, cotas temporárias, cursores de colaboração.
- Geometria **provisória** (prévia de ferramenta) e previews de arrasto.
- Estado de "oculto na vista" da planta/3D: o render tem a própria visibilidade (v1 mostra o modelo construído inteiro).
- Elementos sem geometria própria (agrupadores vazios) não geram draw call, mas podem aparecer como entidade vazia.

**[P]** A projeção do render é canônica: todos os elementos construídos, terreno e lote, componentes/mobiliário, massas com geometria. Excluir categorias por render é v2.

### 4.3 Quando atualiza

| Gatilho | Freio | O que muda |
|---|---|---|
| Commit no projeto (edição, plugin, colaboração) | ~300 ms (agrupamento do host) | Delta de entidades/materiais/texturas |
| Mudança de settings | imediato | Uniforms; mudanças pesadas (céu, HDRI, qualidade) reaquecem passes |
| Câmera | por frame (≤30 Hz no canal) | Só a pose; não é cena |
| Resize da janela | no próximo frame | Alvo da prévia |
| Overrides | imediato | Aparência por material |
| Troca de projeto | full resync | Snapshot novo; sessão recriada |

### 4.4 Snapshot e delta

```
snapshot(R): { projectId, projectName, units, axes, revision:R,
               entities[], materials[], textures[] }

delta(R→R+1): { baseRevision:R, revision:R+1, ops:[
  entity.add | entity.update | entity.remove,
  material.add | material.update | material.remove,
  texture.add | texture.remove ] }
```

Regras herdadas (F0.2/§5 e protocolo 1.1):

- Delta só vale sobre `baseRevision` exatamente igual à revisão local.
- Fora de ordem → `scene.resync` → snapshot novo.
- Nunca delta vazio.
- `mesh.hash` igual ⇒ o backend reaproveita a geometria já montada (o delta pode trazer a entidade inteira; o hash evita re-upload).
- `texture.hash` igual ⇒ reaproveita o bitmap; `uri` é endereço de arquivo, nunca `data:` com imagem.
- No render, o material do projeto é **somente leitura**: o delta atualiza a definição; o override continua por id.

### 4.5 O que é incremental

| Item | Incremental? | Observação |
|---|---|---|
| Entidades (add/update/remove) | Sim | Por id; mesh por hash |
| Transform de entidade | Sim | Atualiza matriz, não remonta malha |
| Materiais | Sim | Atualiza parâmetros; textura por hash |
| Texturas | Sim | Só quando o hash muda |
| Câmera | Sim (pose) | Canal separado, sem revisão de cena |
| Atmosfera/sol | Sim (uniforms) | Sem remontar cena |
| Overrides | Sim (mapa) | Sem tocar no projeto |
| Qualidade | Parcial | Pode reaquecer LUTs/sombras |
| Troca de projeto / resync | Não | Snapshot completo |
| Volta de F5 | Não | Snapshot completo |

### 4.6 Visibilidade e revisão

- A cena enviada é a do **modelo construído**; o render não herda "Hide in View" da vista 3D.
- O estado `visible` do contrato é sempre `true` na projeção do render na v1; visibilidade por categoria é v2.
- Elementos provisórios e fantasmas de ferramenta ficam fora.
- `sceneRevision` é registrada no pedido de still; a captura é sempre da revisão aplicada no momento do pedido.
- Se a revisão local for menor que a do host, o backend pede resync antes de capturar.

### 4.7 Compatibilidade

- O render negocia a mesma versão do protocolo do host (1.x). Sem interseção → `error` antes de qualquer cena.
- Campos novos de cena/settings são aditivos; o backend ignora o que não conhece e a UI desabilita o que o backend não anuncia (ex.: denoise).
- O backend declara capacidades (`render.control`, `render.still`, `render.panorama`, `render.video`) no welcome; a UI se adapta sem strings fixas.

---

## 5. Persistência

### 5.1 Onde cada coisa vive

| Dado | Onde | Vai para o arquivo do projeto? | Sobrevive a F5? | Observação |
|---|---|---|---|---|
| Atmosfera, sol, nuvens, névoa | `Project.render` | Sim | Sim | Decisão 2 |
| Exposição, cor | `Project.render` | Sim | Sim | Settings do projeto. **Lente não é projeto**: FOV/projeção/near/far/DOF vivem na câmera de sessão (C-R9) |
| Qualidade (presets do projeto) | `Project.render` | Sim | Sim | Preview temporário fica na sessão |
| Overrides de material | `Project.render` | Sim | Sim | Por id do material |
| Padrões de saída (resolução, formatos) | `Project.render` | Sim | Sim | Última escolha vira padrão |
| Presets embutidos | Código | Não | — | Aplicam um patch de settings |
| Câmera (pose, FOV) | Sessão + `sessionStorage` | **Não** | Sim (mesma aba) | Não suja o projeto |
| Modo orbit/fly | Sessão | Não | Sim | Preferência de sessão |
| Qualidade da prévia (override) | Sessão | Não | Não | Volta ao padrão ao reabrir |
| Painel (seções abertas, largura, básico/avançado) | Sessão | Não | Sim | Conforto |
| Job em andamento | Sessão/backend | Não | Não | F5 cancela |
| Galeria (metadados + miniaturas) | IndexedDB | Não | Sim | Por projeto |
| Arquivos PNG/EXR | Disco (desktop) / OPFS ou blob (web) | Não | Sim | Ver §5.4 |
| Miniatura do projeto (home) | `Project.thumbnail` | Sim | Sim | Já existe; **não** usar para o still |

### 5.2 `Project.render` (proposto)

Campo opcional, sem migração obrigatória enquanto ausente (mesmo regime de `view3d`/`graphics`):

```ts
interface ProjectRender {
  version: 1;
  atmosphere: AtmosphereSettings;     // SCHEMAS §1.1 (V2 + Complemento)
  quality: {
    atmosphere: 'draft' | 'medium' | 'high' | 'ultra';
    shadows: 'draft' | 'medium' | 'high' | 'ultra';
    textures: 'auto' | '2k' | '4k' | '8k';
    capture: 'draft' | 'medium' | 'high' | 'ultra' | 'capture'; // default 'capture' (F0.16/SCHEMAS §3)
    denoise: boolean;                 // v1 sempre false; reservado (F6)
  };
  shadows: {                          // SCHEMAS §1.1/§1.2
    enabled: boolean;
    quality: 'draft' | 'medium' | 'high' | 'ultra';
    sharpness: number;
    cloudShadow: boolean;
  };
  ground: {                           // SCHEMAS §1.1/§1.2
    mode: 'project' | 'plane' | 'none';
    color: string;                    // #rrggbb
    roughness: number;
  };
  output: {                           // padrões do job; o request sempre envia o valor efetivo
    width: number;                    // px
    height: number;
    formats: Array<'png' | 'exr'>;    // pelo menos 1
    samples: number;                  // 0 = automático; 32/64/128/256
    alpha: boolean;
    dir?: string;                     // desktop; relativo ao projeto quando possível
    basename?: string;                // sem extensão
  };
  materialOverrides: Record<Id, RenderMaterialOverride>;
  presets?: RenderPreset[];           // reservado para presets do usuário (v2)
}
```

- **Forma canônica:** este bloco segue `SCHEMAS §1.2` (o `SCHEMAS` é dono da forma; aqui fica o comportamento).
  `quality.preview`/`temporalAA`/`maxFps` são de **sessão** e nunca entram no projeto.
- **HDRI:** vive em `atmosphere.sky.skybox` (`SCHEMAS §1.2`); não existe `Project.render.skybox` de topo.
- **Migração (quem migra):** a implementação da F1 (store `Project.render` em TS) migra o antigo `still{width,height,
  quality,outputs,samples,alpha,denoise,folder,pattern}` para `output{…}` + `quality.capture`; `quality.shadows` é a
  fonte do bloco `shadows`; leitura tolerante aceita o formato antigo **uma vez** e grava o novo na primeira escrita.
  Nenhum outro documento deve reintroduzir `Project.render.still`.

- Escritas passam pelo **store de comandos** (`setRender`/`resetRender`, com etiqueta de desfazer), nunca por mutação direta. Um arrasto de slider = **um** passo de desfazer (transação ao soltar).
- Leitura é tolerante: campo ausente cai no padrão; valor inválido é corrigido e reportado no status.
- `Project.render` não contém caminho absoluto de máquina em campos compartilháveis; caminhos de saída são por máquina/por projeto e podem ser ignorados ao abrir em outro computador.

**Semeadura inicial [P]:** ao abrir a view sem `Project.render`, criar settings **em memória** (sem gravar no projeto) com:

- `timeOfDay = 14:00`, data = hoje, fuso do sistema;
- `latitude/longitude = 0/0` (o projeto guarda UTM, não geodésica);
- `trueNorthOffset` = `localizacao.norteVerdadeiro` convertido para graus, se existir;
- qualidade `high` de atmosfera/sombras, prévia `balanced`;
- saída 1920×1080, `quality.capture = capture`, PNG+EXR, 64 amostras, alpha ligado (`output{…}`).

A gravação em `Project.render` só acontece na primeira alteração real de settings; abrir a view, navegar e capturar não sujam o projeto por si sós.

### 5.3 Sessão

- Memória: tudo em `RenderSession` (§3.1).
- `sessionStorage` (retomada de F5): `view: 'render'`, `camera`, `navMode`, `panel`, `gallery.filter`. **Nunca** o job.
- Fechar a aba do navegador/app limpa a sessão (comportamento já usado em `sessao.ts`).
- A câmera restaurada é validada contra o projeto (se o projeto mudou de escala, reenquadra).

### 5.4 Galeria (IndexedDB)

Banco próprio, ex.: `hestia-render`, store `captures`, índices `projectId` e `createdAt`.

```ts
interface GalleryCapture {
  id: string;                 // ULID
  projectId: string;
  projectName: string;
  createdAt: number;
  kind: 'still';              // v2: 'panorama' | 'video'
  camera: RenderCamera;
  sceneRevision: number;
  settings: {                 // resumo, não o objeto inteiro
    timeOfDay: number;
    sunAzimuth: number;
    sunElevation: number;
    fov: number;
    exposureEv: number;
    quality: string;
  };
  outputs: Array<{
    format: 'png' | 'exr';
    width: number;
    height: number;
    bytes: number;
    hash: string;             // BLAKE3 do backend
    path?: string;            // desktop
    blobKey?: string;         // web (IndexedDB/OPFS)
  }>;
  thumbnail: Blob;            // WebP/JPEG ~320 px
  name?: string;              // renomeável
}
```

Regras:

- **Toda captura concluída entra na galeria** (automático), com miniatura e metadados.
- Desktop guarda **caminho + hash + miniatura**; não duplica o PNG/EXR no IndexedDB.
- Web guarda o blob em **OPFS** quando a quota permitir (ou File System Access); se não, mantém em memória e exige "Baixar" antes de sair (D6).
- Excluir da galeria: por padrão remove **só o índice**; apagar o arquivo do disco é uma segunda confirmação explícita (desktop). Na web, apaga o blob.
- Projeto compartilhado **não** leva a galeria; exportar/embutir é v2.
- Limpeza: miniaturas órfãs (projeto removido) são coletadas; nunca apagar arquivos do usuário sem confirmação.

### 5.5 Assets de ambiente (aberto)

- HDRI de skybox é grande demais para o JSON.
- **D5 [P]:** copiar para `<projeto>/Render/` (desktop) ou guardar em IndexedDB/OPFS (web), referenciando `path` relativo + `hash`.
- Arquivo ausente ao abrir: a UI mostra "HDRI ausente" e mantém o céu procedural; oferece "Religar…". Não bloqueia a abertura.

### 5.6 Migração

- `Project.render` nasce opcional; `schemaVersion` só sobe quando a primeira escrita acontecer (migração dedicada).
- Versões futuras de `version` são lidas com defaults; desconhecida > suportada → aviso e leitura somente, sem sobrescrever.
- Settings desconhecidos preservados no arquivo (round-trip) para não perder dados de versões novas.

---

## 6. Fluxo de still

### 6.1 Pedido e enquadramento

1. O usuário clica em **Capturar imagem** (ou `Ctrl+Enter`).
2. A UI tira um **snapshot da câmera** e dos settings; valida a saída.
3. Se o aspecto da saída difere do canvas, o **quadro de captura** (safe frame) já estava visível; o usuário vê exatamente o que será capturado.
4. A UI verifica o destino:
   - desktop: pasta escolhida (padrão `<projeto>/Renderizacoes`), cria se faltar;
   - web: diretório via File System Access; se indisponível/negado, marca "baixar ao concluir".
5. Envia `render.still.request { jobId, sceneRevision, cameraRev, camera, settingsRev, settings, output, deterministic, seed, deadlineMs }`
   (`output` — nunca `outputs`; forma em `SCHEMAS §2.1/§6`).
6. `render.job.accepted` → `rendering-still`; a prévia suspende e o canvas congela no último quadro.

### 6.2 Resolução e limites

| Item | Valor |
|---|---|
| Presets | HD 1920×1080 · QHD 2560×1440 · 4K 3840×2160 · Personalizado |
| Mínimo | 320×240 |
| Máximo por lado | 8192 px |
| Máximo total | 64 MP (aviso acima de 32 MP) |
| Máximo no web (WASM) | 4096 px/lado · 32 MP |
| Aspecto | livre, com trava 16:9 / 4:3 / 1:1 / vertical |
| Independência | a saída **não** herda o tamanho da janela (F0.2/ANALISE) |

- Resolução acima do limite é recusada no painel com o motivo, não silenciosamente clampada.
- 4K é o alvo do portão F4; 8K é opcional e depende de VRAM (benchmark F0.6).
- O still usa a câmera da sessão; não muda a câmera do usuário.

### 6.3 Qualidade e determinismo

| Parâmetro | v1 |
|---|---|
| Qualidade de captura | `settings.quality.capture` com os **5 valores canônicos** `draft/medium/high/ultra/capture`; default **`capture`**. `capture` ≠ alias de `ultra`; o benchmark usa `capture` (`SCHEMAS §3`; `SPEC-QUALIDADE-PRESETS` §7 — F0.16) |
| Amostras | `0 = automático` ou 32/64/128/256 |
| Denoise | Indisponível (F6); campo reservado e desabilitado |
| Upscalers (FSR/DLSS) | Indisponível na v1 |
| TAA na captura | Desligado |
| Semente/jitter | Fixos, determinísticos por job |
| Frame index | 0 no still |

- Duas capturas iguais (mesma revisão, câmera e settings) produzem **EXR idêntico byte a byte** e PNG com pixels idênticos (metadados de tempo podem variar).
- O still nunca lê o framebuffer do canvas; re-renderiza a cena na resolução pedida.

### 6.4 Progresso

Fases do backend (F0.2 §5.2): `queued → preparing → building_bvh → rendering → denoising → encoding → writing → done`.

| Fase | Rótulo PT | Rótulo EN | Peso padrão | Observação |
|---|---|---|---|---|
| `queued` | Na fila | Queued | 0 % | Só se outro job ocupar a instância |
| `preparing` | Preparando cena | Preparing scene | 0–8 % | Sincroniza cena/settings |
| `building_bvh` | Otimizando geometria | Building geometry | 8–20 % | Na v1 pode ser instantâneo; não piscar |
| `rendering` | Renderizando | Rendering | 20–86 % | Fase longa; mostra amostras/blocos |
| `denoising` | Reduzindo ruído | Denoising | 86–92 % | v1 não usa |
| `encoding` | Codificando imagem | Encoding image | 92–97 % | PNG/EXR |
| `writing` | Gravando arquivo | Writing file | 97–100 % | `fsync` antes do done |
| `done` | Concluído | Done | 100 % | Terminal |

- Se o backend manda `fraction`, a UI usa; os pesos são fallback quando só há fase.
- ETA: `etaMs` do backend; senão estimativa linear por `done/total`; senão "estimando…".
- Atualização no máximo a **10 Hz**; nada de re-render por mensagem.
- O progresso é global (uma barra) e não muda o layout.

### 6.5 Cancelar

- Botão **Cancelar** no cartão de progresso; `Esc` **não** cancela (evita acidente) — Esc só sai de fly/galeria/resultado.
- Ao cancelar: `render.cancel {jobId}`; botão vira "Cancelando…"; navegação e painel continuam travados até a confirmação.
- Arquivos parciais são removidos pelo backend; a UI valida `outputs[]` vazio.
- Corrida `done` × `cancel`: se `done` chegou primeiro, o resultado é mantido e o usuário é avisado.

### 6.6 Salvar, formatos e nomes

| Formato | v1 | Conteúdo |
|---|---|---|
| PNG | Sim | 8 bits, sRGB, alpha opcional |
| EXR | Sim | 16/32 bits half/float linear, alpha opcional |
| JPEG | v2 | — |
| Camadas (depth/objectId/materialId) | v2 | `layers` reservado |

- Pelo menos um formato; os dois podem ser pedidos no mesmo job.
- Nome padrão: `<projeto>_<AAAAmmdd-HHmmss>_<L>x<A>.<ext>`; colisão acrescenta `-2`, `-3`.
- Nunca sobrescrever arquivo existente sem confirmação explícita.
- Desktop: "Revelar na pasta"; web: "Baixar" (e "Salvar como…" quando houver File System Access).
- Se um dos formatos falhar, o job inteiro falha (`io`); não se anuncia caminho inválido.
- O still **não** marca o projeto como alterado (a não ser que settings tenham sido mudados antes, o que já marcou).

### 6.7 Pós-captura

1. `done` com `outputs[]` válidos.
2. O host gera a miniatura (~320 px) — proposta: o job grava também um PNG de prévia pequeno; se não houver, a UI usa o último quadro da prévia com selo "miniatura da prévia". **[P]**
3. Cria o item da galeria (§5.4).
4. `done` mostra o resultado no canvas com uma barra de ações:
   - "Voltar à prévia" (Esc);
   - "Nova captura";
   - "Abrir na galeria";
   - "Revelar na pasta" / "Baixar".
5. Qualquer ajuste de setting ou navegação volta a `preview`.

### 6.8 Falhas e recuperação

| Falha | Comportamento |
|---|---|
| Disco cheio/sem permissão | `io`; manter a prévia; oferecer outra pasta; remover parciais |
| VRAM insuficiente | `out_of_memory`; sugerir resolução menor; não derrubar a sessão |
| Backend morre no meio | `error` de sessão; resultado perdido; tentar de novo |
| HDRI ausente | `asset_missing`; usa céu procedural; oferecer religar |
| Settings inválidos | `invalid_settings`; apontar o campo no painel |
| Timeout | `timeout`; sugerir reduzir resolução/qualidade |

### 6.9 Sequência resumida

```
[preview] --Capturar--> valida saída --> [rendering-still]
   freeze câmera/cena
   accepted
   preparing → building_bvh → rendering → encoding → writing
   done --> outputs[] válidos --> miniatura + galeria --> [done]
   cancel --> error cancelled --> descarta parciais --> [preview]
   erro --> [error:job] --> dispensar --> [preview]
```

---

## 7. Galeria (v1)

### 7.1 Comportamento

- Abrir pela faixa (Galeria) ou pelo estado `done`; pausa a prévia enquanto aberta.
- Lista por projeto, mais recente primeiro; filtros por formato e por período; busca por nome.
- A captura selecionada mostra: resolução, formatos, data/hora, duração do job, amostras, revisão, hora do sol, FOV, caminho.
- Ações: abrir (visualizar), renomear, revelar na pasta (desktop), baixar (web), excluir (com confirmação).
- Excluir o índice não apaga o arquivo sem segunda confirmação.
- "Restaurar câmera e ajustes desta captura": aplica câmera (sessão) e settings (projeto, com desfazer) — **v2** (D7), para não transformar a galeria em editor de settings na v1.
- Capturas de revisões antigas mostram o selo "revisão anterior"; abrir avisa que a cena atual pode diferir.

### 7.2 Estados

| Estado | UI |
|---|---|
| Vazia | "Nenhuma captura ainda" + botão "Capturar imagem" |
| Carregando | Esqueleto de miniaturas (sem spinner de tela cheia) |
| Erro de leitura | "Não foi possível abrir a galeria" + tentar de novo |
| Arquivo ausente | Card com selo; ações "Religar…" (desktop) / "Baixar de novo" (web, se blob existir) |
| Quota cheia (web) | Aviso; oferece baixar e remover blobs antigos |

---

## 8. v2 — panorama e vídeo (não implementar)

> **Pseudocódigo.** As mensagens desta seção são **ilustrativas**; o normativo é `PROTOCOLO §3.7/§3.8` (e `SCHEMAS
> §2.1` para a forma). Em caso de divergência, vale o protocolo.

### 8.1 Panorama

- Entrada: botão "Panorama" na faixa (desabilitado na v1 com selo v2).
- Pedido futuro: `render.panorama.request { jobId, camera, output { width, height, format, alpha } }` (F0.2 §5.2;
  `PROTOCOLO §3.7`).
- Resolução: 4K/8K por face ou largura final; mono/estéreo (topo/base).
- Progresso: faces renderizadas + stitch + encode; mesmas regras de cancelamento.
- Galeria: tipo `panorama`, visualizador 360° (arrastar para olhar), não só miniatura.
- Dependências: F5 (desktop); v2 (web); shader de stitch próprio; teste de costura e de orientação (norte).

### 8.2 Vídeo

- Entrada: "Vídeo" (desabilitado na v1 com selo v2).
- Rota de câmera por **keyframes** (tempo, posição, alvo, FOV, easing) numa linha de tempo.
- Pedido futuro: `render.video.request { jobId, path, fps, bitrate, settings, output }`.
- Presets de bitrate (Email/Web/Blu-ray/Máximo) e fps 24/30/60; codec desktop definido no F5; web v2 via WebCodecs/MediaRecorder.
- Progresso por frame + encode + escrita; cancelamento remove o MP4 parcial.
- Galeria: tipo `video` com player e pôster.
- Sem áudio na v1 do vídeo (auralização é outro assunto).
- Dependências: F5; encoder no backend (desktop FFmpeg; web **v2** via WebCodecs/MediaRecorder).

### 8.3 O que a v1 precisa deixar pronto

- `kind` da captura já é uma união (`still` hoje; `panorama`/`video` amanhã).
- Fases de progresso já são genéricas.
- Job único por instância já serializa capturas.
- Galeria já aceita `outputs[]` com N arquivos.
- Painel de Saída já tem o lugar dos controles futuros (desabilitados), sem redesenho.

---

## 9. Critérios de aceite por etapa (v1 still + galeria)

### E1 — Entrada e abertura da view

- [ ] **Vista ▸ Renderizar** abre **exatamente uma** aba Render; segundo clique ativa a mesma aba.
- [ ] Nenhuma janela de sistema operacional é criada; a barra de título, a faixa e as abas continuam as do app.
- [ ] A aba Render é fechável e, ao fechar, a aba anterior volta ativa.
- [ ] Projeto vazio abre em `idle` com estado vazio e **não** inicia backend.
- [ ] F5 com a view aberta reabre a aba, restaura câmera e painel; um still em andamento não é retomado.
- [ ] Abrir por "Galeria de renderização" cai no modo Galeria.

### E2 — Preparação

- [ ] O primeiro feedback visual aparece em ≤100 ms após o clique.
- [ ] As etapas (backend, cena, atmosfera/sombras) são nomeadas; não há % inventado.
- [ ] Cancelar em qualquer etapa para o backend (processo/worker) e deixa `idle`.
- [ ] Backend ausente/GPU indisponível mostra `error` com código e ação em ≤5 s; o canvas nunca fica em branco sem explicação.
- [ ] Cena de referência (10 mil entidades) prepara sem estourar o limite do canal; acima do limite, erro claro.
- [ ] Snapshot/delta aplicados com revisão correta; resync automático em salto de revisão.

### E3 — Prévia e navegação

- [ ] 1080p a **≥30 fps** na máquina de referência do F1 (mediana), com HUD mostrando fps/resolução.
- [ ] Órbita e voo funcionam com mouse e teclado; `W` não cria parede nem dispara atalho do editor.
- [ ] A câmera do render **não** altera a câmera da vista 3D nem marca o projeto como alterado.
- [ ] Um delta de cena de outra origem aparece em ≤1,5 s, sem resetar a câmera.
- [ ] Mudança de uniform (sol, exposição) aparece em ≤300 ms; mudança pesada mostra estado de preparo sem bloquear a UI.
- [ ] Pausa por aba oculta e retomada ao voltar; pausa manual não retoma sozinha.
- [ ] Trocar para outra aba pausa a prévia e mantém o backend; voltar retoma sem reenviar a cena.
- [ ] Perder o device gráfico uma vez recupera; na segunda, `error`.

### E4 — Still

- [ ] A saída tem **exatamente** a resolução pedida, independente do tamanho da janela.
- [ ] O still não usa o framebuffer do viewport (verificável por log/flag do backend).
- [ ] Nenhum overlay, HUD, gizmo ou cursor aparece na imagem final.
- [ ] 3840×2160 PNG + EXR, preset **`capture`** no caso de referência, conclui no orçamento do F0.6, com alpha quando ligado.
- [ ] Duas capturas idênticas geram EXR com o mesmo hash e PNG com os mesmos pixels.
- [ ] Progresso mostra fase + % + ETA; atualiza ≤10 Hz; não muda o layout.
- [ ] Cancelar remove arquivos parciais e volta à prévia com mensagem; a galeria não ganha item.
- [ ] Corrida done/cancel mantém o resultado quando `done` chega primeiro.
- [ ] Nenhum arquivo existente é sobrescrito sem confirmação.
- [ ] Still não marca o projeto como sujo.

### E5 — Galeria

- [ ] Cada still concluído gera **um** item com miniatura, formatos, resolução, data e câmera.
- [ ] A miniatura fica pronta em ≤500 ms após o `done`; o item aparece mesmo antes da imagem completa carregar.
- [ ] A galeria sobrevive a recarregar a página e a reabrir o app.
- [ ] Renomear, abrir, revelar/baixar e excluir funcionam; excluir pede confirmação.
- [ ] Arquivo movido/apagado aparece como "ausente" e oferece religar/re-renderizar; nada quebra.
- [ ] Filtro por projeto/formato e ordenação por data conferem com o conjunto.
- [ ] Capturas de revisões antigas são identificadas como tal.
- [ ] Sem IndexedDB (modo privado), a galeria cai em memória com aviso, e o download continua possível.

### E6 — Fechar e voltar

- [ ] Fechar a aba para o backend em ≤2 s; nenhum processo/worker órfão.
- [ ] Fechar durante still pede confirmação; "ficar" mantém o job; "sair" cancela e limpa parciais.
- [ ] Reabrir a aba restaura settings do projeto e a câmera da sessão (se ainda houver).
- [ ] Voltar à edição devolve docks, barra de controle e status de edição intactos.
- [ ] Nenhum atalho do editor fica preso após sair do render.

### Portões por fase

| Fase | O que este fluxo exige |
|---|---|
| F1 | E1, E2, E3 (prévia 1080p/30 fps) |
| F3 | Painel de atmosfera aplicando ao vivo; presets; safe frame |
| F4 | E4, E5 (still 4K + galeria) |
| F5 | §8 (panorama/vídeo) |
| F6 | Denoise/upscalers/RT opcionais; campos hoje desabilitados |

---

## 10. Riscos e decisões abertas

### 10.1 Riscos

| ID | Risco | Impacto | Mitigação |
|---|---|---|---|
| R1 | Web (WASM) não entregar desempenho suficiente | Qualidade web abaixo do desktop; **não** vira desktop-only | Decisão A; fallback de qualidade/resolução no web; medir cedo no F1 e no benchmark web |
| R2 | Snapshot grande estourar o quadro do protocolo | Projetos grandes não abrem | Limite explícito + chunking no F0.5 |
| R3 | Still competir com a prévia pela GPU | Travamentos e resultados errados | Uma instância, um job, prévia suspensa |
| R4 | 4K estourar VRAM com muitas texturas | Falha no meio da captura | Limite de resolução, orçamento de textura, tiling |
| R5 | Settings com desfazer por tick de slider | Undo inutilizável | Transação por arrasto |
| R6 | Galeria web perder blobs por quota | Captura "some" | Baixar ao concluir / OPFS / aviso |
| R7 | HDRI grande no projeto | Arquivo inflado / caminho quebrado | D5, cópia com hash e relink |
| R8 | Still não determinístico | Não passa no critério | Semente fixa, sem TAA, hash de saída |
| R9 | Sidecar órfão/porta ocupada | Consumo de GPU e erros no F5 | Ciclo de vida explícito, PID, timeout |
| R10 | Migração de `Project.render` quebrar arquivos antigos | Perda de dados | Campo opcional, leitura tolerante, round-trip |

### 10.2 Decisões abertas

D1 foi resolvido pela decisão A e D2 foi **fechada pela F0.37** (alias `D-LAYOUT-PALCO`, `DECISOES-F0 §1`:
palco inteiro na v1); ambos ficam listados aqui apenas para rastreabilidade. As demais seguem abertas.

| ID | Decisão | Opções | Recomendação F0.4 | Fase |
|---|---|---|---|---|
| D1 | Web suportado? | desktop-only / WASM completo / WASM só prévia | **Resolvido (decisão A, 2026-11-20):** WASM na v1 para prévia + still + galeria; vídeo/camadas EXR/IDs web na v2 | — |
| D2 | Aba Render ocupa o palco inteiro? | sim / painel dividido | **Sim** (uma sessão, um canvas, um painel) — **fechada pela F0.37** (`D-LAYOUT-PALCO`, `DECISOES-F0 §1`; `UI §2`/`UI §13` já declaram palco inteiro) | — (fechada F0.37; implementação em F1) |
| D3 | Still sobrevive a trocar de aba? | cancela / continua em segundo plano | **Cancela com confirmação** na v1 | F1 |
| D4 | Backend morno entre aberturas? | para / 60 s | **Para** na v1; medir no F0.6 | F1 |
| D5 | Onde vive o HDRI | cópia no projeto / referência externa | Cópia em `<projeto>/Render/` com hash | F3 |
| D6 | Galeria web sem quota | blob / download obrigatório | Blob com limite; fallback download | F4 |
| D7 | Restaurar câmera/settings da galeria | v1 / v2 | **v2** | F4 |
| D8 | Presets do usuário | embutidos / editáveis | Embutidos na v1; campo `presets` reservado | F3 |
| D9 | Camadas de saída (depth/IDs) | v1 / v2 | **v2** | F4 |
| D10 | Câmera persiste no F5? | sim / não | **Sim** via `sessionStorage` | F1 |
| D11 | Still em segundo plano | não / sim | **Não** na v1 | F1 |
| D12 | Colaboração no render | presença / nada | Nada na v1 | — |
| D13 | Vídeo com áudio | não / sim | **Não** | F5 |
| D14 | `Project.render.skybox` em arquivo compartilhado | relativo / embutido | Relativo + hash; embutir é v2 | F3 |

---

## 11. Rastreabilidade

| Afirmação deste documento | Origem |
|---|---|
| Cena é o contrato; PNG/EXR são saída | `ANALISE-INSTALADOR.md` §3.2–4; `SPEC-CENA-E-CAPTURA.md` §5.1 |
| Snapshot + delta com revisão | `packages/plugin-api/src/scene.ts`; `crates/hestia-renderer/src/state.rs`; protocolo 1.1 |
| Job único, fases e cancelamento | `SPEC-CENA-E-CAPTURA.md` §5.2–5.4 |
| Still re-renderiza na resolução pedida | `ANALISE-INSTALADOR.md` §4; `SPEC-CENA-E-CAPTURA.md` §5.1 |
| Câmera na sessão, ambiente no projeto | `PLANO-EXECUCAO.md` decisão 2 |
| Orbit + fly na v1 | `PLANO-EXECUCAO.md` decisão 4 |
| Materiais somente leitura + overrides | `PLANO-EXECUCAO.md` decisão 5 |
| Campos de atmosfera e faixas | `SPEC-ATMOSFERA-V2.md` + `SPEC-ATMOSFERA-V2-COMPLEMENTO.md`; `SCHEMAS.md` §1.1 |
| Backend Rust/WASM e escopo web | `PLANO-EXECUCAO.md` decisões 6–8 (decisão A) |
| Aba/vista e sessão de F5 | `openViews.ts`, `sessao.ts`, `ViewTabs.tsx` |
| Galeria fora do projeto, IndexedDB | decisão desta task; prática já usada em `geometryCache`/`supStore` |

---

## 12. Limites

- Nada aqui autoriza copiar código, shaders, LUTs, texturas ou assets do Enscape; o documento descreve comportamento e decisões de produto.
- Nenhuma capacidade de panorama, vídeo, walk, edição de material, camadas ou denoise é prometida para a v1; onde aparece, está marcada **[v2]**.
- A implementação do protocolo, os números de desempenho e os limites do web pertencem a F0.5/F0.6; a decisão A fixa o escopo (v1 web: prévia + still + galeria; v2: vídeo/camadas) e não muda a máquina de estados.
