# Parecer independente — F1.13 (shell da view Render)

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch declarada
  `feat/render-enscape-like`. **Não há `git` no `PATH`** deste ambiente: não foi possível provar a branch,
  diffar contra a base nem usar `git status`; nenhuma conclusão abaixo depende disso.
- **Data do parecer:** 2026-11-21, 15:35–16:20.
- **Escopo normativo:** card **F1.13** de `docs/render/PLANO-F1.md` (linhas 539–559) e o handshake §3.1
  (linhas 235–248); `docs/render/UI.md` §2 (estrutura/regiões/componentes), §3 (barra, abas, status) e §4
  (o que desaparece); `docs/render/FLUXO.md` §4 (contrato de cena) e §9 E1/E6 (aceite de entrada/saída).
- **Artefatos revisados:** `apps/web/src/editor/{state,openViews,viewTabActions,sessao,viewKey,panes,paneStore,
  paneView,paneViews,renderView,controller}.ts`, `apps/web/src/App.tsx`, `apps/web/src/ui/{ViewTabs,Ribbon,
  StatusBar}.tsx`, `apps/web/src/ui/render/{RenderView.tsx,renderView.css}`, `apps/web/src/ui/ribbon/{renderTab.tsx,
  actions.ts,tabsMain.ts}`, `apps/web/src/editor/i18n/areas/render.ts`.
- **Limites:** não editei código, spec, teste nem schema; **não fiz commit**; a única escrita no repositório é
  este arquivo. Não criei subagentes; usei só `opencode-go` (nenhum `deepseek-v4-pro`).
- **Regra de julgamento:** o card fixa a **casca** (aba, faixa, status, chrome ausente). `UI §2–§4` fixa forma e
  comportamento; `FLUXO §9 E1/E6` fixa o aceite de abertura/fechamento. Onde o card é explícito
  (“docks ausentes do DOM, não só transparentes”), o card vence.

## 1. Evidência

### 1.1 Arquivos e tamanho

| Arquivo | md5 | Linhas |
|---|---|---:|
| `editor/renderView.ts` | `6c89fdea4d9ae10a4eeabe4d82905088` | 129 |
| `editor/openViews.ts` | `3271eafcd68901dc7ce947889d624b4d` | 149 |
| `editor/viewTabActions.ts` | `cb6e65a150a6e8a0159905e6271f4d3a` | 138 |
| `editor/viewKey.ts` | `9baba73588812b5edf793f243c5e1f68` | 16 |
| `editor/sessao.ts` | `b7c02c93726b31b40e7eada9a827f3a4` | 164 |
| `App.tsx` | `c576f1bfd42d11ab1a5ab298ce30482a` | 509 |
| `ui/ViewTabs.tsx` | `622c8a3f21702ec3c2a2d31e0a1af62f` | 245 |
| `ui/StatusBar.tsx` | `0e5e993c948c13b8962746a390dcbe51` | 96 |
| `ui/ribbon/renderTab.tsx` | `8834bcba0114c0a62ebddd3929bd17d1` | 130 |
| `ui/render/RenderView.tsx` | `c351d1d386578df936733ca22da15ab3` | 208 |
| `ui/render/renderView.css` | `8b16798ed966f46e6401340bd05be513` | 569 |
| `editor/i18n/areas/render.ts` | `e47051e98d275d1a76baa4560b74fb6e` | 442 |

### 1.2 Gates executados

| Comando | Resultado |
|---|---|
| `npx vitest run apps/web/src/editor apps/web/src/ui --maxWorkers=2` | **exit 0** — **373 arquivos**, **3128 testes** verdes, 2 ignorados (417 s) |
| `npx eslint` nos 13 arquivos da F1.13 (+ `ribbon/actions.ts`) | **exit 0**, saída vazia (sem avisos) |
| `NODE_OPTIONS=--max-old-space-size=6144 npx tsc -p tsconfig.json --noEmit` | **exit 0**, 0 linha de erro (base já é `strict` + `noUncheckedIndexedAccess` + `noUnused*`) |
| `npx tsc --noEmit --strict --jsx react-jsx --noUncheckedIndexedAccess --noUnusedLocals/Params` só nos arquivos da F1.13 | **exit 0**, 0 erro |
| `node scripts/audit-i18n-hardcoded.mjs` | 28 strings em `ui/render/panel/*` (dívida da F1.15); **0** nos arquivos da F1.13 |

### 1.3 Resultado do vitest

`npx vitest run apps/web/src/editor apps/web/src/ui --maxWorkers=2` → **exit 0**, 373 arquivos, **3128 testes
verdes**, 2 ignorados, 417 s. Os testes que tocam a F1.13 (`openViews.test.ts`, `viewTabActions.test.ts`,
`renderView.test.ts`, `viewKey.test.ts`) passam. Cobertura do que importa: singleton de aba comprovado
(`viewTabActions.test.ts:47-53`), fechar/reabrir preservando a casca (`:55-64`), galeria (`:66-73`),
`renderViewAtiva`/`chromeDoEditorVisivel` (`renderView.test.ts:13-26`). **Não há** teste de faixa/status
(dívida declarada pelo card) nem de `App` para o teclado (A2).

## 2. Item a item

| # | Exigência da tarefa | Resultado |
|---|---|---|
| 1 | `ViewKind`/`OpenView`/`viewKey`/`addView`/`closeView`: singleton, fechar/reabrir, volta à planta, sem janela de SO | **OK.** `ViewKind` ganhou `'render'` (`state.ts:17`); `OpenView` (`openViews.ts:23`) e `viewKey` → `'render'` (`openViews.ts:62`, `viewKey.ts:11`); `addView` deduplica; `closeView`/`neighborOf` intactos; fechar a última aba ativa devolve a planta (`viewTabActions.ts:115-127`). Nenhuma janela de SO é criada (nada em `desktop/`). |
| 2 | Docks/opções/ViewControlBar/gizmos/presença fora do DOM; teclado suspenso | **OK.** `App.tsx:481-491` não monta `OptionsBar`, docks nem `PluginPanels`; `Palco` (`App.tsx:290-310`) troca `PaneGrid`/`CollabPresenceOverlay`/`ViewControlBar` por `<RenderView />`; `paneStore.ts:41-42,129,141` exclui `render`; `App.tsx:440` corta `editor.key`. **Porém** o corte também mata `Ctrl+S/Z/Y` (A2). |
| 3 | Faixa contextual (4 painéis; panorama/vídeo desabilitados v2), status, i18n `rv_*` nos 7 idiomas, ícones | **Quase OK.** `renderTab.tsx:49-129` tem Navegação/Captura/Galeria/Sessão, com Panorama/Vídeo `disabled` + selo `v2`; status próprio em `StatusBar.tsx:36-50`; as **7** línguas têm todas as chaves `rv_*` usadas (verificação por script: 0 faltando); ícone `render` existe (`Icon.tsx:44`). Falhas: backend fixo em “nativo” (M1), HUD/painel em PT fixo (M2), texto da galeria citando F1.19 (M3). |
| 4 | “Renderizar” abre a aba; galeria abre modo galeria; `LiveRenderOverlay` fora do caminho | **OK.** `actions.ts:425` → `activateView({kind:'render'})`; `actions.ts:427-432` e `renderTab.tsx:28-31` ativam e caem na galeria; `LiveRenderOverlay` só é importado por si mesmo (nenhuma referência de produção). Sobra código morto (`renderLive.ts`) para a F1.19. |
| 5 | Integração da sessão: a view é funcional? | **Não.** `<RenderView />` é montado **sem** `sessao` (`App.tsx:300`); a composição cai em `SESSAO_PROVISORIA` (`RenderView.tsx:41,169`). Consequências em A1. |
| 6 | CSS `rv-*`/`rp-*`, <900 px, sem inline, colisão `rv-preview`/`rv-thumb` | **OK no essencial.** Nenhum `style=` nos arquivos da composição; `@media (max-width:899px)` (`renderView.css:503`) vira folha inferior; `.rv-preview`/`.rv-thumb` **não** são redefinidos (seguem só em `styles.css:219-228`, uso histórico do `TypePreview`) — a colisão é de prefixo, não de seletor. Ressalvas: `.rb-btn` global (L1), alvo de 26×24 px (M4), sem puxador/75vh (L3). |
| 7 | `vitest`, `eslint`, `tsc` global e `--strict` | Ver §1.2/§1.3: eslint e os dois `tsc` **verdes**; vitest em §1.3. |
| 8 | Caça a defeitos (aba duplicada, dock no DOM, overlay, atalho, status de edição, i18n) | Nenhuma aba duplicada, nenhum dock/gizmo/presença no DOM, nenhum overlay antigo referenciado, nenhum status de edição na view. Achados reais: A2, M1–M6, L1–L10. |
| 9 | Classificação e veredito | §3/§4. |

## 3. Achados

### A1 (alto) — a sessão nunca é ligada; a view nasce e morre em `idle`/`absent`

`<RenderView />` é montado **sem props** (`App.tsx:300`). O componente aceita `sessao?` e, sem ela, usa
`SESSAO_PROVISORIA` (`RenderView.tsx:41-51,169`), um dublê que só guarda a pose em memória. O store da casca
inicia em `state:'idle'`/`backend:'absent'` (`renderView.ts:67-70`) e **nada em produção o atualiza** — os únicos
escritores são o painel (settings) e os próprios handlers. Efeitos observáveis no app:

1. “Capturar imagem” nasce desabilitado e nunca habilita: `backend !== 'ready'` (`renderTab.tsx:59-61`,
   `RenderView.tsx:97-99`).
2. O ponto da aba (`ViewTabs.tsx:38,155,171`) fica cinza para sempre — não há estado a mostrar.
3. A barra de status diz “Renderizador: indisponível” e “Render pronto para iniciar” sempre (`StatusBar.tsx:39-42`).
4. O corpo da view mostra a nota de build “Sessão de renderização ainda não ligada nesta build” (`RenderView.tsx:187-189`).
5. O canvas é escuro e vazio (sem canal de prévia), com HUD de 0 fps.

Não há mentira: o estado é honesto. Mas `RenderSessionStore` já existe, está aprovado na F1.12 e satisfaz
`RenderStageSessao` sem adaptador (`RenderStage.tsx:43-54`) — a fiação é pequena e o seam já foi publicado.

**Julgamento (pergunta 5):** pelo **texto do aceite do card** (uma aba, fechável, reabre no mesmo estado da casca,
sem janela de SO, docks fora do DOM, faixa/status conformes), **não é bloqueante**. Pelo **DoD que o card declara**
(“Testes que fecha: `T-V1-037`, `E1`, `E6`”), **é bloqueante**: `E1` exige “F5 … restaura câmera e painel”
(`FLUXO.md:742`), `E6` exige “reabrir … restaura … a câmera da sessão” (`FLUXO.md:793`) e `E3`/`T-V1-037` não têm
como passar sem backend. Portanto: **aceitável apenas com dono e fase datados** (ligar a sessão nesta fase, ou
abrir card `F1.13b`/`F1.16` e retirar `E1`/`E3`/`E6`/`T-V1-037` da lista do card até lá).

### A2 (alto) — `Ctrl+S`, `Ctrl+Z`, `Ctrl+Y` não funcionam na view Render

`App.tsx:440` retorna antes de `editor.key(e)` sempre que a view Render está ativa, sem distinguir tecla de
ferramenta de tecla global. O próprio dono do teclado da view **devolve** `Ctrl+S/Z/Y` para o app
(`render/camera/input.ts:184-195`, com o comentário “Ctrl+S/Z/Y continuam do app (`UI §6.4`)”) — o comentário é
verdadeiro, mas o chamador os descarta. Como o evento **não** recebe `preventDefault`, no build web `Ctrl+S` ainda
abre o “Salvar página” do navegador. Salvar e desfazer só restam pelo menu Arquivo (`FileMenu.tsx:125`) e pelos
botões do QAT (`TitleBar.tsx:66-67`); alterar settings do render suja o projeto e o atalho natural de salvar está
morto. Correção: filtrar só teclas de ferramenta (`renderViewAtiva` ⇒ deixa passar `mod` + `z/y/s`, `F1`, `?`).

### A3 (alto) — `F5` não restaura o painel nem a câmera do render

`Sessao` (`sessao.ts:28-39`) guarda projeto, vista, nível e `openViews`, mas não os campos da casca do render
(`panel.advanced`, `openSections`, `panel.width`, `navMode`, `paused`) nem a câmera. A aba reabre (o `kind:'render'`
é validado em `sessao.ts:57-58` e restaurado em `App.tsx:385-390`), o que cumpre “fechar/reabrir”; no recarregamento
o painel volta ao padrão e a câmera ao `cameraInicial` (`RenderView.tsx:37`) — `E1`/`E6` reprovam nesse ponto.
A câmera depende da F1.12; o **painel é da F1.13** e é o pedaço que falta persistir.

### M1 (médio) — status bar mente no perfil web (`WASM` vira `nativo`)

`StatusBar.tsx:42` resolve `backend === 'ready' ? nativo : indisponível`, sem olhar o perfil. O HUD já faz certo
(`RenderView.tsx:94-96`: `perfil === 'web'` ⇒ `wasm`), mas a barra de status nunca mostra `WASM`, embora
`rv_status_backend_wasm` exista e esteja traduzida nas 7 línguas.

### M2 (médio) — o HUD e o painel continuam em PT fixo

`RenderHud.tsx:38-46,106,109,126` (rótulos de modo/backend/pausa/galeria/captura e `aria-label`) e
`RenderPanel.tsx:150,153` + `QualitySection.tsx:38-40` têm texto PT literal. O contrato §3.1 diz que a casca
publica as classes/`rv_*`; a F1.13 **publicou** `rv_panel_basic`/`rv_panel_advanced` e ninguém as consome.
Resultado: a view não é localizável para `en/es/de/fr/it/pl` fora da faixa/status. Dono do texto do HUD/painel é
F1.14/F1.15, mas a dívida precisa entrar no gate.

### M3 (médio) — a galeria vazia promete a fase errada e expõe ID de card

`rv_gallery_empty_body` diz “A galeria completa entra na **F1.19**” nas 7 línguas (`render.ts:40,103,166,229,292,
355,418`). `F1.19` é CI/contratos/fechamento (`PLANO-F1.md:680`); a galeria é **F4** (`FLUXO.md` §9 E5,
`T-V1-044/045`). Além de errado, é ID interno de plano em texto de produto.

### M4 (médio) — alvo dos botões do HUD abaixo de `UI §6.5`

`.rv-hud-btn` mede **26×24 px** (`renderView.css:115-119`); a spec pede 32×32 e 44×44 no toque, e não há
`@media (pointer: coarse)`. É a única barra de ações sobre o canvas.

### M5 (médio) — `message` gruda e sobrepõe o estado real

Qualquer clique em Enquadrar/Repor/Capturar grava `message: 'rv_status_hint_pending'` (`RenderView.tsx:81-83`) e
nada o limpa — nem a pausa, nem a galeria, nem fechar/reabrir a aba (`viewTabActions.ts:119` só zera `gallery`).
Depois do primeiro clique, a barra de status (`StatusBar.tsx:39`) nunca mais mostra “ao vivo”/“pausada”.

### M6 (médio) — abrir/fechar a galeria devolve a prévia ao estado “não pausado”

`alternarGaleriaRender`/`fecharGaleriaRender` forçam `paused:false` ao sair (`renderView.ts:89-102`), perdendo a
pausa manual. `E3` (“pausa manual não retoma sozinha”) depende de a sessão mandar, mas a casca já contradiz.

### Baixos

| ID | Achado |
|---|---|
| L1 | `renderView.css:535-537` define `.rb-btn { position: relative }` — classe **compartilhada de toda a faixa**, alterada por uma folha de view. Funciona hoje (só serve ao selo `.rb-v2`), mas é vazamento de escopo; o certo é `.rb-btn:has(.rb-v2)` ou classe própria. |
| L2 | `.rv-hud-resolucao`, `.rv-hud-fps`, `.rv-hud-velocidade` são emitidos pela F1.14 e **não têm regra** na folha (herdam do `.rv-hud-estado`); sem quebra visual, mas o contrato da folha fica incompleto. |
| L3 | `<900 px` a folha inferior é fixa em 45vh (`renderView.css:503-515`), sem puxador nem faixa 45–75vh de `UI §2.2` (provável F1.15). |
| L4 | Ponto da aba sem spinner em `preparing`/`rendering-still` (`ViewTabs.tsx:171`, `UI §3.4`): só cor. |
| L5 | Tooltip da aba “Render — <nome do projeto>” (`UI §3.4`) não existe; o botão da aba não tem `title` (comportamento pré-existente). |
| L6 | `rv_status_backend_wasm` e `rv_aria_canvas` publicados e sem uso (consequência de M1/M2). |
| L7 | Código morto do protótipo: `editor/renderLive.ts` e `ui/render/LiveRenderOverlay.tsx` seguem no repo (fora do caminho, como o card pede; remoção é F1.19). |
| L8 | `abrirGaleriaDaFaixa`: se `activateView` é recusado pelo perímetro, `renderTab.tsx:28-31`/`actions.ts:427-432` mesmo assim ligam a galeria no store — ao abrir o render depois, ele nasce na galeria sem o usuário ter pedido. |
| L9 | Sessão restaurada com `view:'render'` e `openViews` sem render cai no `PaneGrid` (fallback silencioso via `paneStore.ts:41-42`), sem aviso. |
| L10 | Entrar no render usa `useUi.setState({view:'render'})` (`viewTabActions.ts:83-86`) em vez de `editor.setView`, que limpa arraste de rótulo, buffer de visibilidade, `hover` e `typed` (`controller.ts:1306-1312`). Sem efeito visível na view, mas sobra estado de edição pendente até o próximo movimento na volta. |

## 4. Veredito

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **0** | **3** (A1–A3) | **6** (M1–M6) | **10** (L1–L10) |

**APROVADO COM RESSALVAS.**

A casca está bem feita e é fiel ao card: `render` é um `ViewKind`/`OpenView` de primeira classe com chave estável,
singleton provado por teste, fechamento que devolve a planta, zero janela de SO, docks/opções/ViewControlBar/
gizmos/presença **fora do DOM**, faixa contextual com os quatro painéis e v2 honesto, status próprio sem nada de
edição, `LiveRenderOverlay` fora do caminho de produção, folha `rv-*`/`rp-*` sem inline e sem redefinir
`rv-preview`/`rv-thumb`, e `eslint` + `tsc` (global e `--strict`) verdes. O que impede o “aprovado” limpo é a
**view ainda não ser funcional** (A1), o **atalho de salvar/desfazer morto** (A2) e o **F5 sem painel/câmera** (A3).

**Condições (para o gate F1):**
1. **A1:** ligar `RenderSessionStore` (F1.12) em `App.tsx`/`RenderView` **nesta fase**, ou abrir card datado com
   dono e retirar `E1`/`E3`/`E6`/`T-V1-037` da lista “testes que fecha” do F1.13; a nota de build
   (`rv_status_hint_pending` na tela) não pode ir para release.
2. **A2:** deixar `mod`+`z/y/s`, `?` e `F1` passarem para `editor.key` quando a view Render estiver ativa (e
   `preventDefault` em `Ctrl+S`); cobrir com teste de `App` ou de helper puro.
3. **A3:** persistir `panel` (e `navMode`) na sessão da aba; a câmera entra quando A1 fechar.
4. **M1–M4:** `wasm` na status bar pelo perfil; HUD/painel por `t('rv_*')` (consumir `rv_panel_*`); corrigir o
   texto de fase da galeria; alvo 32/44 px no HUD.
5. **M5/M6:** limpar `message` ao mudar de estado e não resumir prévia pausada manualmente ao fechar a galeria.

**Observação de processo:** `git` indisponível neste ambiente — branch, diff e “sem commit” não foram verificáveis
por comando; a única escrita feita foi este parecer.


