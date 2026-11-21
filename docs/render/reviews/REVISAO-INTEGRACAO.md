# Parecer independente — integração da view Render (F1.13/F1.14)

> **Re-revisão 2026-11-21 (17:45–18:00):** as correções de B1/A1/A2/A3/M1–M7 e dos baixos R5/R2
> foram verificadas no código e nos gates. Veredito atualizado em **§5: com ressalvas** — as
> correções pedidas fecharam, mas a nova retenção da view introduziu um vazamento na troca de
> projeto (**A4**) e há residuais em A1 (pausa do `ws`), nav por teclado e M2. As seções 1–4 abaixo
> são o parecer original.

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch declarada
  `feat/render-enscape-like`. **Não há `git` no `PATH`**: branch, diff e “sem commit” não foram
  verificáveis por comando; nada abaixo depende disso. `git status` não rodou.
- **Objeto:** `docs/render/reviews/INTEGRACAO-F1.13-F1.14.md` (52 linhas) e os arquivos que ele
  declara alterados.
- **Normas:** `REVISAO-F1.13.md` (A1/A2/A3, M1–M6), `REVISAO-F1.14.md` (R1/R2/R5, A1/M2/M4/M5,
  §6.4), `PLANO-F1.md` F1.13 (539–559) e F1.14 (563–582), `UI.md` §2 (estrutura/painel), §3
  (abas/status/faixa), §5 (HUD/chip), §6.4 (teclado), `FLUXO.md` §3.2/§3.4 e E1 (`:742`, `:88`).
- **Data:** 2026-11-21, 16:49–17:05. **Limites:** não editei código/spec/teste; **não fiz commit**;
  a única escrita é este arquivo. Sem subagentes; só `opencode-go` (nenhum `deepseek-v4-pro`).
- **Regra:** o card/`FLUXO` fixa o aceite; `UI` fixa forma e dono do teclado. Claim do documento de
  integração que não se observa no código conta como não entregue, não como dívida.

## 1. Evidência

### 1.1 Snapshot dos arquivos revisados

| Arquivo | md5 | Linhas |
|---|---|---:|
| `render/integracao/sessaoView.ts` | `40a88aae0376fa7a16d94b2c8a47fe11` | 290 |
| `render/integracao/cenaHost.ts` | `302855d23e5359a07971a9eadd583b7b` | 87 |
| `render/integracao/planoPrevia.ts` | `157af033a7c56f80b4e683d9bffc7ca7` | 60 |
| `editor/renderViewSessao.ts` | `406eb46519a7ef4b46fe7614da5e7e9d` | 132 |
| `editor/renderView.ts` | `c030ec9cb25a071380558d747f4725a4` | 195 |
| `App.tsx` | `43b149f178d783ca579bfd775642338c` | 515 |
| `ui/render/RenderView.tsx` | `fe32ab3d5578fe7f20521db7368a0887` | 226 |
| `ui/render/RenderStage.tsx` | `82c695b4642afa34e4ea717cee8bdf10` | 518 |
| `ui/render/RenderHud.tsx` | `900ac62298021516f6e2fbbd633bd77f` | 195 |
| `ui/render/renderView.css` | `b90a9174469e1fb4da6e22e2c3891cb9` | 599 |
| `ui/render/panel/RenderPanel.tsx` | `0264296a417e89465966ffe4f84300c4` | 245 |
| `render/supervisor.ts` | `04137120eca8387976be258959dc9806` | 549 |
| `render/transport.ts` | `ce1fcbba604d821a39d88bef51c90aac` | 397 |
| `render/session/store.ts` | `e71f43a714928676d86364bc1d9c34b9` | 259 |
| `render/session/storeBase.ts` | `1e1555f2c3a011b9c56424b81aafccc4` | 421 |

`RenderStage.tsx` tem **o mesmo md5** do snapshot final da F1.14 (`82c695b4…` em §6.1 daquele
parecer): a integração não mexeu no palco, então **R1 continua exatamente onde estava**.

### 1.2 Gates executados (nesta revisão)

| Comando | Resultado |
|---|---|
| `npx vitest run apps/web/src/editor apps/web/src/ui apps/web/src/render --maxWorkers=2` | **exit 0** — **393 arquivos**, **3339** testes verdes, 2 ignorados (429,95 s) |
| `npx eslint` (`render/integracao`, `render/session`, `render/{supervisor,transport}.ts`, `editor/renderView*.ts`, `App.tsx`, `ui/render/**`, `ui/StatusBar.tsx`) | **exit 0**, saída vazia |
| `NODE_OPTIONS=--max-old-space-size=8192 npx tsc -p tsconfig.json --noEmit` | **exit 0**, 0 linha de erro |
| `tsc --noEmit --strict --noUncheckedIndexedAccess --noUnused*` nos arquivos novos/alterados | **nenhum erro no escopo**; só os 2 `import.meta.env` pré-existentes de `preferenciasKernel.ts:69`/`texturasOnline.ts:25` puxados por import |

Os números do documento (`392`/`3336`) estão **1 arquivo e 3 testes** abaixo do observado; não é
defeito, é snapshot levemente defasado.

### 1.3 O que os gates provam e o que não provam

Provam que nada regrediu no escopo de F1.13/F1.14. **Não** provam o aceite fim-a-fim: os testes de
`RenderStage` são SSR (nenhum monta o palco, B4/R4 da F1.14), não há teste que monte `App` e aperte
`Ctrl+S`, e o teste de A3 (`sessaoView.test.ts:196-210`, `renderViewSessao.test.ts:46-50`) só faz
round-trip do helper com storage pré-semeado — nunca simula o F5 com a view aberta.

## 2. Item a item (tarefa 1–8)

| # | Exigência | Resultado |
|---|---|---|
| 1 | aba abre sessão → hello/welcome → snapshot/settings/câmera → 1º frame; captura só em `ready`; fechar manda `bye`; singleton | **OK no caminho normal.** `sessaoView.ts:101-132` abre, `126-131` entrega cena/settings/câmera, `boot.ts:229-265` manda `welcome`/`snapshot`/`settings`/`camera` e espera o TTF; `espelhar` (`:263-275`) só publica snapshot; `capturar` é guardado pela máquina (`store.ts:168-183`, `machine.ts:119`); `fechar` (`:135-147`) → `store.fechar` → `desligarBackend` → `supervisor.parar` → `bye` (`supervisor.ts:493-527`); singleton por `integracaoRenderView()` (`:278-284`). **Ressalvas:** ver A1/A2 (troca de vista/F5) e B1 (F5 não persiste). |
| 2 | `hello` → capacidades; `nomeShm` real ou `ws` com motivo; nunca `none` silencioso; DV-71/72 | **Parcial.** Features/buffer/webgpu chegam (`transport.ts:302-314` → `supervisor.ts:338-341` → `storeBase.ts:312-321` → `sessaoView.ts:48-63`); `planejarPrevia` nunca devolve `none` (`planoPrevia.ts:46-59`); mas **`motivo` é calculado e descartado** (`sessaoView.ts:49-53` só copia `previa`/`nomeShm`) e `aoMudancaCanal` é no-op (`:197`) — DV-71 fica invisível (M2). DV-71/DV-72 estão registrados (`DESVIOS.md:71-72`) e são honestos. |
| 3 | Enquadrar/Repor/Capturar/Pausar/Galeria; HUD `pausado` real; backend pelo perfil | **OK.** `acoes()` (`:201-219`) liga tudo à sessão; pausa/galeria passam por `ControlePausas` e voltam no snapshot (`espelhar` `:268`); status/HUD usam `capacidades.perfil` (`StatusBar.tsx:44-47`, `RenderView.tsx:96-98`) — M1 fechado; alvos 32/44 px (`renderView.css:109-139`) — M5 fechado. |
| 4 | A2: `Ctrl+S/Z/Y`, `F1`, `?` restaurados; `Ctrl+S` não abre “Salvar página”; campos protegidos | **Quase OK.** `atalhoGlobalNaViewRender` (`renderView.ts:136-142`) e `App.tsx:441-446` deixam passar e fazem `preventDefault` em `Ctrl+S`; `renderView.test.ts:38-44` cobre o helper. **Mas** o `typing` de `App.tsx:435` retorna antes do bloco do render: `Ctrl+S` com foco num campo do painel **abre o “Salvar página”** (M7). |
| 5 | A3: painel/navegação/câmera em `sessionStorage`, F5 e reabrir | **Reabrir OK; F5 NÃO.** `persistir()` só roda em `fechar()` (`sessaoView.ts:135-147,237-246`); não há subscribe nem `pagehide`, e no reload o React não desmonta. E1 (`FLUXO.md:742`) e “Retomada de F5” (`:88`) falham com a view aberta (B1). `panel.width` também é gravado mas nunca aplicado (M3). |
| 6 | R1, R2, R5; M4/M5 chip/repouso/HUD | **M5 OK; M4 parcial; R1/R2/R5 abertos.** Chip (`RenderStage.tsx:499-502`) e repouso de 6 s (`:333-348`) existem, mas o chip só mostra `N` (sem sol/hora, `UI.md:252`); R5 sem throttle (`:336-343`); R2 só confere comprimento (`channel.test.ts:143-152`); R1 intacto (M1). |
| 7 | vitest, eslint, tsc e `--strict` | **OK nos gates** — §1.2. Sem erro atribuível ao escopo; `--strict` esbarra só nos `import.meta.env` pré-existentes. |
| 8 | Caça a defeitos | **Com achados.** Start duplicado: não há. Sessão sem `bye`: no reload/F5 (B1/A2). Captura antes do `ready`: bloqueada pela máquina; sem prova de teste (baixo). `none` silencioso: não. Atalho preso: M7. Estado vazando: `width` morto e casca global entre projetos (M3/B5). `setState` por frame: não (`aoFps` ≤10 Hz, câmera não notifica). |

## 3. Achados por severidade

### BLOQUEANTE

**B1 — F5 com a view aberta não persiste nada: a câmera e o painel da sessão voltam ao valor
anterior (ou ao padrão), e `E1` reprova.**
`persistir()` só é chamado em `fechar()` (`sessaoView.ts:135-147,237-246`). Não há assinatura de
`useRenderView`, `pagehide` nem `beforeunload` de render em lugar nenhum (o único `beforeunload` é o
aviso de dirty, `App.tsx:455-458`); num reload o React **não** desmonta, então `fechar()` nunca roda.
`restaurarCasca()` (`:227-235`) lê o que foi gravado no último fechamento — não o estado corrente.
Consequência: o card F1.13 fecha `E1` (“F5 com a view aberta reabre a aba, restaura câmera e
painel”, `FLUXO.md:742`; `:88`) e a integração **declara A3 fechado** (INTEGRACAO §O que foi ligado
#5) sem que isso se observe. Navegação e painel são recuperáveis pelo usuário; a câmera não.
Os testes não pegam: `renderViewSessao.test.ts:46-50` faz round-trip do helper e
`sessaoView.test.ts:196-210` semeia o storage antes de abrir — nenhum simula reload com a view aberta.
Mínimo para fechar: salvar em mudança de `navMode`/`panel` (debounce) e em `pagehide`, com o mesmo
validador, ou persistir a câmera no `definirCamera` (coalescido), e cobrir com teste de `pagehide`.

### ALTO

**A1 — trocar de vista encerra a sessão e o backend, contra `UI §3.4`.**
`Palco` só mantém `<RenderView />` quando `renderViewAtiva` (`App.tsx:290-300`); qualquer troca para
planta/3D desmonta a view e o cleanup `integracao.fechar()` (`RenderView.tsx:70-73`) manda `bye` e
para o supervisor. `UI.md:181` é explícito: “Trocar de aba mantém a sessão e o backend vivos; a
prévia pausa e retoma ao voltar. Fechar (`×`) encerra a sessão.” Hoje toda ida à planta custa um
restart do sidecar e um novo `preparing` (até 60 s de timeout em caso de falha). O fechar-aba
encerrar está certo; o que falta é distinguir “aba fechada” de “vista trocada”.

**A2 — reabrir a aba logo após fechar pode cair em `error` sem botão de retry (corrida de teardown).**
`fechar()` dispara `void store.desligarBackend()` (`store.ts:246`), que compartilha transporte e
backend com a próxima abertura (`storeBase.ts:397-403`; `store` é reutilizado por
`sessaoView.ts:106`). O supervisor entra em `encerrando` e fica até ~2 s em `porta.parar()`
(`supervisor.ts:498-527`); nesse intervalo, `iniciar()` faz *return* silencioso por causa de
`fase === 'encerrando'` (`supervisor.ts:207-212`) e `enviar()` estoura porque `transporte` já é `null`
(`supervisor.ts:237-241`). `prepararSessao` (`boot.ts:247-255`) recebe esse throw → `aoFalhar` →
sessão em `error`; não há retry na UI (`retomarErro`/`retentarStill` de `store.ts:195-205` não são
chamados por nenhum componente de produção). Reproduz-se fechando a aba Render e reabrindo (ou indo
à planta e voltando) em menos de ~2 s. Correção: `abrir()` esperar/absorver o teardown (geração ou
fila), e `iniciar()` enfileirar a abertura quando a fase for `encerrando`.

**A3 — fechar a aba com still vivo cancela o job sem perguntar (`UI §3.4`/`E6`).**
`fechar()` chama `store.fechar({ confirmar: true })` (`sessaoView.ts:146`) e o ribbon fecha direto
(`renderTab.tsx:121` → `closeTab`). `precisaConfirmacaoFechamento()` existe e não é consultado
(`store.ts:223-229`; `machine.ts` só aceita `fechar` confirmado). `UI.md:179` pede “se houver still,
confirma; senão fecha direto”; `FLUXO` E6 idem. O documento de integração reconhece a pendência
(“Confirmação de fechamento com still vivo não é perguntada”), mas ela é aceite de card, não dívida
opcional: o usuário perde o still em andamento sem aviso. (F5 perde o job por contrato; fechar `×`
não.)

### MÉDIO

**M1 — R1 continua aberto: no web sem WebGPU o palco cria Canvas2D e mata o caminho Offscreen.**
`RenderStage.tsx:226` cria `criarApresentadorCanvas2d` **antes** de decidir perfil e o inclui em
`comum` (`:235-236`), repassando-o a `criarApresentacaoWeb` (`:263`). O guard `webgpu === false &&
!apresentador` (`present/web.ts:30-32`) fica inalcançável a partir do palco; pior, o contexto 2D já
existe, então `transferControlToOffscreen()` da F1.17 lançaria `InvalidStateError`. É exatamente o
`R1` de `REVISAO-F1.14.md §6.3` — e o md5 de `RenderStage.tsx` é o mesmo daquele parecer. Isso
contraria o aceite F1.14 (“web sem WebGPU fica `unsupported`”) e é o item que a re-revisão pôs como
condição para aprovar o card. A integração não o corrigiu nem o registrou como dívida.

**M2 — o motivo do fallback `ws` é calculado e jogado fora (DV-71 invisível).**
`planejarPrevia` devolve `motivo` (`planoPrevia.ts:17-59`), mas `capacidadesDaSessao` copia só
`previa`/`nomeShm` (`sessaoView.ts:49-53`), `RenderViewCapacidades` não tem campo de motivo
(`renderView.ts:49-59`) e `previa()` entrega `aoMudancaCanal: () => undefined` (`sessaoView.ts:197`).
Resultado: a view anuncia `ws` “com motivo” apenas na intenção; nem status, nem HUD, nem log, nem
`stats.preview_fallback` carregam `shm_sem_nome`/`canal_none`/`hello_pendente`. DV-71 pede que o
usuário/suporte saiba *por que* não há shm. Expor o motivo em `capacidades`/`data-*`/log é barato.

**M3 — `panel.width` é persistido, restaurado e nunca usado; o painel não é redimensionável.**
`width` existe no estado e no schema da casca (`renderView.ts:36-38`; `renderViewSessao.ts:77-82`;
`sessaoView.ts:240-245`), mas `RenderView` passa só `advanced`/`openSections` ao painel
(`RenderView.tsx:179`) e a folha fixa `width:320px/flex:0 0 320px` (`renderView.css:258-263`). Não há
puxador. `UI §2.3` (`UI.md:115`) pede 320 px (280–420), redimensionável, largura salva na sessão. O
A3 “painel” fica pela metade: salva um número que não governa nada.

**M4 — abrir “Galeria de renderização” sobe a sessão sem palco: o TTF não tem quem o dispare.**
`RenderView` devolve só a galeria quando `s.gallery` (`RenderView.tsx:149-174`), e a galeria é
acionada logo depois de `activateView` (`renderTab.tsx:27-30`, `actions.ts:426-432`). A sessão abre
no efeito (`RenderView.tsx:70-73`) mas o `RenderStage` nunca monta; `prepararSessao` espera
`primeiroFrame` (`boot.ts:257-263`) e só o controlador do palco chama o hook. Se o usuário ficar na
galeria > 60 s (`storeBase.ts:91`), a sessão vai a `error`; e o CTA “Capturar imagem” da galeria
(`RenderView.tsx:161-170`) chama `capturarRender` enquanto o estado é `preparing`, então não faz nada.
É o fluxo que o card F1.13 declara (“Galeria … cai no modo galeria”) nascendo quebrado.

**M5 — cada abrir/fechar deixa um ouvinte de snapshot vivo.**
`abrir()` faz `this.assinatura = store.assinar(...)` (`sessaoView.ts:108`) sem cancelar a assinatura
anterior; `fechar()` (`:135-147`) não chama `this.assinatura?.()` — só `destruir()` (`:149-158`), que
não roda em produção. Em N ciclos de aba, N closures ficam no `Set` de `ouvintes`
(`storeBase.ts:83,166-170`), cada uma chamando `espelhar` (idempotente, mas com trabalho e retenção).
Não há duplicação visível porque o singleton é o mesmo; é vazamento de sessão, não de UI.

**M6 — no perfil web o fluxo termina em timeout de 60 s, e isso não está registrado.**
`criarApresentacaoWeb` usa `canal:'none'` e só desenha por `apresentarQuadro` (`present/web.ts:9-12`);
nada em produção chama esse gancho (F1.17). Logo, no navegador, abrir o Render leva `preparing` →
`timeout` (`storeBase.ts:258-263`), com o canvas escuro. Pode ser escopo declarado da F1.17, mas o
documento de integração apresenta web `webgpu` como fechado e não lista essa pendência/DV; o usuário
web vê erro, não “unsupported”.

**M7 — `Ctrl+S` com foco num campo do painel ainda abre o “Salvar página”.**
`App.tsx:435` retorna cedo quando `typing` (INPUT/TEXTAREA) **antes** do bloco da view Render
(`:441-446`), que é o único lugar que faz `preventDefault` em `Ctrl+S`. O painel Render é cheio de
campos; salvar enquanto se edita um deles abre o diálogo do navegador. A proteção de campos para as
teclas de navegação está correta (`input.ts:98-107`), mas o requisito “`Ctrl+S` não abre Salvar
página” fica furado justamente no painel. `Alt+Shift+P` idem, mas é pré-existente.

### BAIXO

| ID | Achado |
|---|---|
| b1 | **R5** — repouso re-arma `clearTimeout`/`setTimeout(6 s)` a cada `pointermove` (`RenderStage.tsx:336-343`); funciona, mas é churn a 60–120 Hz. Falta o throttle de ~250 ms. |
| b2 | **M4 parcial** — o chip é só `N` (`RenderStage.tsx:499-502`), sem rosa dos ventos nem hora do sol (`UI.md:252`); em telas estreitas a spec pede encolher para `14:30`. |
| b3 | **R2** — o fixture com “padding” (`channel.test.ts:32-48`) escreve pixels compactos a partir do header; `lerSlot` remove padding por `stride`, então um deslocamento por linha passaria. O teste (`:143-152`) só confere `pixels.length`; preencher por linha e afirmar `pixels[y*linha] === y+1` fecha. |
| b4 | **Captura antes do `ready`** — está bloqueada pela máquina (`store.ts:168-183`; `machine.ts:119`) e pelos botões (`RenderHud.tsx:186-187`, `renderTab.tsx:59-61,89`), mas nenhum teste tenta capturar em `preparing`/`idle`; a garantia é só leitura. |
| b5 | **Casca global entre projetos** — `limparCascaRender()` existe (`renderViewSessao.ts:130-132`) e não é chamado em nenhum fluxo; abrir outro projeto restaura câmera/painel do anterior (não vaza para o arquivo, mas confunde). |
| b6 | **L8** — se `activateView` falha pelo perímetro, `abrirGaleriaDaFaixa`/`actions.ts` ainda alternam a galeria (`renderTab.tsx:27-30`, `actions.ts:426-432`); a próxima abertura do Render nasce na galeria sem pedido. `closeTab` zera a galeria (`viewTabActions.ts:119`), então o efeito é limitado. |
| b7 | **L3** — `<900 px` o painel é `45vh` fixo, sem puxador nem faixa 45–75vh (`renderView.css:533-544`; `UI §2.2`). |
| b8 | **i18n do painel** — títulos “Qualidade”/“Saída”, “Restaurar …” e `FUTURE_SECTIONS` seguem PT literal (`RenderPanel.tsx:180-220`); declarado como dívida F1.15, mas `rv_panel_basic/advanced` já existem e foram consumidos só no segmento. |

## 4. Veredito

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **1** (B1) | **3** (A1–A3) | **7** (M1–M7) | **8** (b1–b8) |

**REPROVADO (veto de gate).**

O caminho normal foi bem ligado e é o melhor desta entrega: abrir a aba sobe supervisor →
`hello` → `welcome`/snapshot/settings/câmera → 1º frame; `previa` nunca é `none`; features/buffer/
webgpu chegam do `hello`; captura só em `ready` (máquina + dois botões); fechar manda `bye`; pausa
manual sobrevive à galeria; ações/HUD/backend por perfil; `Ctrl+S/Z/Y`/`F1`/`?` voltam ao editor com
`preventDefault`; nenhum `setState` por frame; sem start duplicado no caminho de abertura; M1/M5
fechados; 393 arquivos/3339 testes, eslint e `tsc` verdes. Não há perda de dados nem corrupção de
pixels.

O que impede assinar é o ciclo de vida da aba, não o desenho:

1. **B1** — A3 não fecha `E1`: F5 com a view aberta não grava painel/câmera (só `fechar()` grava). O
   documento afirma “restaurados ao reabrir/F5”; só “reabrir” é verdade.
2. **A1/A2** — trocar de vista mata a sessão (contra `UI §3.4`), e reabrir em menos de ~2 s cai em
   `error` sem retry por corrida entre teardown e `supervisor.iniciar` em `encerrando`.
3. **A3** — fechar com still cancela sem confirmação (`UI §3.4`/E6), pendência que a integração
   reconhece mas não pode virar dívida silenciosa.
4. **M1 (R1)** — o web sem WebGPU continua criando Canvas2D no palco; era condição explícita da
   re-revisão da F1.14 e não foi tratada nem registrada.

**Para virar “com ressalvas”:** (1) persistir painel/nav/câmera em `pagehide` + mudança (B1);
(2) manter a sessão viva ao trocar de vista ou enfileirar a reabertura até o teardown terminar
(A1/A2); (3) confirmação de fechamento com still (A3); (4) R1 no palco (não criar/passar Canvas2D
quando `perfil === 'web' && webgpu === false`); (5) expor o `motivo` do `ws` e aplicar `panel.width`
(M2/M3). A2/M4/M5 da F1.14, as ações/HUD e a captura guardada podem ser aceitos como estão.

---

## 5. Re-revisão 2026-11-21

### 5.1 Snapshot e gates desta rodada

| Arquivo (mudou desde §1.1) | md5 | Linhas |
|---|---|---:|
| `render/integracao/sessaoView.ts` | `c83d626e048c1f1eb95bcec8a41c001a` | 428 |
| `editor/renderView.ts` | `28ebe360433b0579c4b5f4d7036375e7` | 246 |
| `editor/viewTabActions.ts` | `7987e19788718ee19c166e6f1bd32758` | 141 |
| `App.tsx` | `0dd98430a6bd728291bfd6f4d6103fbc` | 532 |
| `ui/render/RenderView.tsx` | `73d65613f6a5a057e3bd4f6eb63a0e45` | 275 |
| `ui/render/RenderStage.tsx` | `1f0db4f212862a44cef22012e440d5de` | 544 |
| `ui/render/renderView.css` | `96bca243625973bbfb5c7ca7c3b3e15c` | 624 |
| `render/supervisor.ts` | `a507653e9c096e0d09f8329b731529fb` | 565 |
| `docs/render/DESVIOS.md` | `82126478b541113640916f2600feb2f9` | 113 |

`render/preview/channel.ts` (`55b6611a…`), `present/controlador.ts` (`372b8f99…`) e
`editor/renderViewSessao.ts` (`406eb465…`) seguem **iguais** ao parecer anterior.

| Comando | Resultado |
|---|---|
| `npx vitest run apps/web/src/editor apps/web/src/ui apps/web/src/render --maxWorkers=2` | **exit 0** — **393 arquivos**, **3352** verdes, 2 ignorados (468,57 s; +13 testes vs. §1.2) |
| `npx eslint apps/web/src` | **exit 0**, 4 avisos **pré-existentes e fora do escopo** (`suplementos-j.ts:1`, `suplementosUi.ts:1`, `OpeningFlipGrips.tsx:82`, `PluginPanel.tsx:69`) |
| `NODE_OPTIONS=--max-old-space-size=8192 npx tsc -p tsconfig.json --noEmit` | **exit 0** |
| `npx tsc -p apps/web/tsconfig.json --noEmit` | exit 2, **só** dívida pré-existente (`import.meta.env` e fixtures `?raw`); **0** no escopo |
| `tsc --noEmit --strict --noUncheckedIndexedAccess --noUnused*` (arquivos novos/alterados) | **0 erro no escopo**; só os 2 `import.meta.env` de `preferenciasKernel.ts:69`/`texturasOnline.ts:25` puxados por import |

### 5.2 Item a item das correções pedidas

| Item | Implementação encontrada | Prova | Estado |
|---|---|---|---|
| **B1** — F5 com a view aberta | `abrir()` assina `useRenderView.subscribe` e grava coalescido (250 ms) em nav/panel/panelSession (`sessaoView.ts:170-176,346-352`); câmera entra em `definirCamera` (`:341-344`); instala `pagehide`+`beforeunload` (`:177-178`), remove em `fechar` (`:219-220`); `persistir` lê câmera corrente e painel/width (`:370-379`) | `sessaoView.test.ts:262-284` (pagehide grava câmera deslocada, `fly`, width 380, `openSections`; fechar zera o ouvinte) | **fechado** — ressalva: o teste não prova o *debounce* nem o caminho real de teclado (M9) |
| **A1** — trocar de vista mantém sessão | `Palco` mantém `<RenderView ativa={false}>` num `div hidden` enquanto a aba existe (`App.tsx:309-315`); cleanup só chama `abaInativa` (`RenderView.tsx:93-101`); `abaInativa`→`inactive`, `abaAtiva`→retoma (`sessaoView.ts:229-242`) | `sessaoView.test.ts:286-303` (`pausa inactive`, `fecharChamadas=0`, `iniciarChamadas=1` no retorno) | **fechado no nível de integração** — ressalvas A4/M8 e teste sem `App` |
| **A2** — reabrir durante `encerrando` | `iniciar()` espera `this.encerramento` e só então sobe geração nova (`supervisor.ts:207-216`); `desligar` publica/resolve a promessa no `finally` (`:498-543`) e não há mais `executarInicio` no fim de `desligar` | `supervisor.test.ts:189-218` (porta lenta: fase fica `encerrando`, depois `pronta`, `iniciarChamadas=2`, `pararChamadas=1`) | **fechado** |
| **A3** — fechar com still confirma | `fecharAbaRender` pergunta por `rv_close_confirm` (`renderView.ts:240-245`) e `closeTab` só segue se `true` (`viewTabActions.ts:116`); o texto está nos **7** idiomas (`i18n/areas/render.ts:34,107,180,253,326,399,472`) | `renderView.test.ts:80-104` e `viewTabActions.test.ts:66-95` (recusa mantém a aba; aceite fecha e chama `fecharSessao`) | **fechado** |
| **M1** — web sem WebGPU | `apresentadorParaStage` barra **antes** da fábrica (`RenderStage.tsx:168-174,244-250`) | `RenderStage.test.ts:267-274` (a fábrica não é chamada) | **fechado** |
| **M2** — `motivoPrevia` | `planoPrevia.motivo`→`capacidadesDaSessao`→`capacidadesDoStage`→`data-motivo-previa` (`sessaoView.ts:58,75`; `RenderStage.tsx:515`); queda de canal atualiza e loga (`sessaoView.ts:296-304`) | `sessaoView.test.ts:327-345`; `RenderStage.test.ts:276-279` | **fechado no mecanismo** — ressalva M10 (DV-71 real dá `null`) |
| **M3** — puxador 280–420 | `rp-resizer` com ponteiro e setas, `larguraPainel` clampa, CSS `var(--rp-width)` (`RenderView.tsx:84-95,234-255`; `renderView.css:258-290`); persistência via B1 | `renderView.test.ts:105-109` (clamp); resizer e CSS **sem teste de montagem** | **fechado com ressalva de teste** |
| **M4** — galeria não abre sessão | `deveAbrirSessaoDaView` evita `abrir` com `gallery` (`RenderView.tsx:94-97`); captura na galeria fica pendente e dispara no `preview` (`sessaoView.ts:317-325,409-412`) | `sessaoView.test.ts:347-362`; helper testado. Ressalva b3 (galeria aberta **durante** `preparing`) | **fechado** |
| **M5** — assinatura | `fechar()` chama `assinatura()`, `assinaturaCasca()`, `assinaturaProjeto()` e zera (`sessaoView.ts:215-223`) | `sessaoView.test.ts:305-325` (cancelamentos=1) | **fechado** |
| **M6** — web sem worker | `motivoSessaoIndisponivel` → `state:error`/`backend:absent` sem subir sessão (`sessaoView.ts:117-119,156-163`); `DV-73` registrado (`DESVIOS.md:73`) | `sessaoView.test.ts:363-368` | **fechado** |
| **M7** — `Ctrl+S` em campo | O filtro de `typing` passou para **depois** do bloco Render (`App.tsx:441-456`); `teclaDaViewRender` decide `prevent` × `ignorar` (`renderView.ts:214-228`) | `renderView.test.ts:66-76` (helper); wiring do `App` sem teste | **fechado** |
| **R5** — throttle | repouso com janela de 250 ms antes de rearmar o timer (`RenderStage.tsx:352-362`) | leitura; sem teste | **fechado** |
| **R2** — pixels por linha | fixture preenche por `stride` e o teste afirma `pixels[0]`/`pixels[32]` (`channel.test.ts:32-50,142-155`) | `channel.test.ts:152-154` | **fechado** |

### 5.3 Achados residuais desta rodada

**A4 — ALTO — abrir/novo projeto remove a aba Render sem fechar a sessão (sem `bye`, com estado velho).**
`editor.load` zera `openViews` para as abas padrão (`controller.ts:1347`) sem passar por `closeTab`/
`fecharAbaRender`; `Palco` deixa de renderizar a view (`App.tsx:307-315`) e o cleanup do
`RenderView` só chama `abaInativa` (`RenderView.tsx:93-101`). O `IntegracaoRenderView` continua
`aberto`, o supervisor/backend seguem vivos e `fechar()` só é chamado quando `tela !== 'editor'`
(`App.tsx:419-422`). A assinatura do projeto segue ativa (`sessaoView.ts:194`) e manda a cena nova
400 ms depois (`:381-394`), mas settings/câmera são os do projeto anterior; na próxima abertura
`abrir()` retorna cedo (`:155`) e não reenvia settings nem restaura a câmera do projeto novo.
É alcançável pelo menu Arquivo → Novo (StartDialog → `editor.newProject`) e por Abrir/IFC com a aba
Render aberta. Fecha com `bye`? **Não.** Correção: fechar a integração quando `renderAberto` cair
para `false` com a aba ausente (efeito no `App`/`Palco`) ou chamar `fechar()` em `load`; teste de
`load` com a aba aberta. Sem isso, o item “sessão sem `bye`” da tarefa 8 continua aberto numa rota
comum.

**M8 — MÉDIO — A1 pausa a sessão, mas o `ws` continua desenhando na view oculta.**
`controlador.pausar()` para polling e HUD (`controlador.ts:147-160`), porém `CanalPreviaWebview.parar`
só zera `ativo` (`channel.ts:320-326`) e `aoBinarioWs` não consulta `ativo` (`:329-341`);
`desenvolver` não consulta `pausado` (`controlador.ts:193-201`). No desktop de hoje (sempre `ws`,
`DV-71`) a prévia continua chegando e sendo copiada para o canvas escondido a ~30 fps depois de
trocar para a planta — o oposto de “a prévia pausa” (`UI.md:181`) e um custo de CPU/energia que a
A1 não tinha antes (antes a view fechava). Retomar é só voltar o `ativa`. Correção: `desenvolver`
recusar com `pausado` (e/ou cancelar a assinatura no pause). Teste de quadro durante pausa.

**M9 — MÉDIO — navMode do teclado não chega à casca nem ao F5; o ribbon dessincroniza.**
`RenderStage.aoModo` atualiza o estado local e chama `sessao.definirModo` (`RenderStage.tsx:419-424`),
que no adaptador só toca o store (`sessaoView.ts:275`); `espelhar` não copia `snap.navMode`
(`:396-404`) e a casca só muda por `definirModoRender` (`renderView.ts:195-197`), usado pela faixa.
Pressionar `2` no canvas muda o HUD, mas a faixa continua em Órbita e o B1 persiste/restaura o valor
antigo. O teste de B1 seta `navMode` direto (`sessaoView.test.ts:268`) e o helper testa só o
`RenderStage`. Correção: espelhar `snap.navMode` (ou o adaptador definir a casca) e testar o caminho
de teclado.

**M10 — BAIXO — o motivo do DV-71 real continua `null`.**
`planejarPrevia` devolve `motivo: null` quando o anúncio é `ws` (`planoPrevia.ts:59`). Na árvore
atual o sidecar anuncia `ws` justamente porque o app não tem o comando Tauri do SHM; logo
`motivoPrevia` fica `null` em produção e o `data-motivo-previa` não aparece — o teste de M2 usa um
snapshot fabricado com `previa:'shm'` (`sessaoView.test.ts:328-330`). Para o DV-71 ser visível, o
plano precisa de um motivo de origem “app sem criador do segmento”, não só de queda do canal.

**b1 — BAIXO — CSS inline de volta.** `RenderView.tsx:89,216` passa `--rp-width` por `style=`, contra
`UI §2.4` (“nenhum estilo inline”) e o item 6 do parecer da F1.13; o teste `RenderStage` só varre o
palco (`RenderStage.test.ts:122-124`). Funciona e é só a variável, mas reabre a regra.

**b2 — BAIXO — galeria aberta durante `preparing` ainda tira o palco.** `alternarGaleriaRender`
funciona em `preparing` (`renderView.ts:152-158`), o `machine` ignora `galeria-abre` em `preparing`
(`machine.ts:94-106`) e a view desmonta o palco (`RenderView.tsx:149-174`); o TTF fica sem quem o
dispare por até 60 s (`storeBase.ts:258-263`). Só dói se a galeria ficar aberta além do timeout.

**b3 — BAIXO — prova de A1/B1 no `App` ausente.** Nenhum teste monta o `Palco` e troca de vista
(`renderAberto`/`ativa`/`div hidden`); o teste de A1 chama `abaInativa` direto. Um teste de troca e
outro de `load` (A4) evitariam a regressão.

**b4 — BAIXO — documento de integração defasado.** `INTEGRACAO-F1.13-F1.14.md` continua dizendo
“Confirmação de fechamento com still vivo não é perguntada” (agora é) e não cita B1/A1/A2/M6/DV-73;
o parecer fica correto, o relatório da entrega não.

### 5.4 Veredito desta re-revisão

| Bloqueante | Alto | Médio | Baixo |
|---:|---:|---:|---:|
| **0** | **1** (A4) | **2** (M8, M9) | **4** (M10, b1–b4) |

**COM RESSALVAS.**

As correções pedidas **fecharam**: B1 grava em `pagehide` e no coalescido; A1 mantém a sessão ao
trocar de vista (sem `bye`; teste `fecharChamadas=0`); A2 espera o teardown e sobe geração nova;
A3 confirma o fechamento com still vivo; M1 barra o Canvas2D no web sem WebGPU; M2 propaga o
motivo; M3 tem puxador 280–420 persistido; M4 não abre sessão na galeria e guarda a captura
pendente; M5 cancela assinaturas; M6 falha cedo com DV-73; M7 protege `Ctrl+S` em campo; R5 e R2
estão corrigidos. Os gates estão verdes (393 arquivos/3352 testes, eslint exit 0, `tsc` global
exit 0; `--strict` sem erro no escopo). Não há perda de dados nem regressão de protocolo.

O que impede o “aprovado” limpo é a **A4**: a nova retenção da A1 não distingue “trocar de vista” de
“a aba deixou de existir” (novo/abrir projeto), e a sessão/backend seguem vivos, sem `bye`, com
câmera/settings do projeto anterior e a cena nova indo por baixo. **M8** mostra que a “pausa” da A1
não vale para o `ws` (o caminho real do desktop); **M9** deixa o `navMode` do teclado fora da casca
e do F5. **Para virar “aprovado”:** fechar a integração quando `renderAberto` ficar falso sem aba,
parar o desenho no pause do `ws`, espelhar `navMode` no snapshot e cobrir A1/A4 com teste de
`Palco`/`load`; M10/b1/b2 podem ser dívida declarada.

---

## Fechamento 2026-11-21 — A4, M8 e M9

**Veredito da integração: APROVADA (com baixos M10/b1–b4 declarados como dívida).**

- **A4 (alto) fechado.** `IntegracaoRenderView` guarda a geração do projeto e detecta a troca no
  gancho do `load` (`sessaoView.ts:411-415`): `trocarProjeto()` faz `fechar()` (bye, cancela
  `timerCena`, assinatura de cena e `pagehide`), limpa a casca (b5) e zera `jaAbriu`/`revisao`.
  `fechar()` espelha o snapshot final `idle`/`absent` antes de soltar o ouvinte. Troca de vista
  continua só pausando (A1). Teste: `sessaoView.test.ts` A4 (`editor.load` ⇒ `fecharChamadas=1`,
  `idle`; troca de vista ⇒ 0).
- **M8 fechado.** `ControladorApresentacao.desenvolver` recusa quadros com `pausado`
  (`controlador.ts:193-198`); o `ultimoFrameId` fica no último desenhado, então ao retomar o
  próximo quadro novo aparece. Teste: `controlador.test.ts` (2/3 em pausa não desenham; 4 desenha).
- **M9 fechado.** `espelhar` copia `snap.navMode` (`sessaoView.ts:437-439`); `abrir` semeia a
  sessão com o modo da casca antes do primeiro snapshot; `RenderStage.tsx:493-499` leva o modo da
  faixa à sessão. Teste: `definirModo('fly')` ⇒ casca e F5 em `fly`; reabrir não volta a `orbit`.

**Gates:** vitest dos 4 arquivos — 65 testes, exit 0; eslint dos 5 arquivos — exit 0; `tsc -p
tsconfig.json --noEmit` — exit 0. Sem commit pelo autor da correção (feito pelo coordenador).
