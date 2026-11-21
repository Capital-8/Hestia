# Parecer independente — F1.14 (canvas, HUD e apresentação da view Render)

> **Re-revisão 2026-11-21 (16:22):** as correções pedidas foram verificadas no código e nos gates
> (118 testes, eslint e `tsc`/`strict` limpos nos arquivos de F1.14). Veredito atual em
> **§6.4: com ressalvas** — A2/M1/M3 e cinco dos seis baixos fechados; B7 ficou parcial no palco (R1)
> e A1/M4 seguem como ressalva de integração. As seções 1–5 abaixo são o parecer original.

- **Repositório:** `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`, branch declarada
  `feat/render-enscape-like`. **Não há `git` no `PATH`** deste ambiente: não foi possível provar a branch,
  diffar contra a base nem usar `git status`; nenhuma conclusão abaixo depende disso.
- **Data do parecer:** 2026-11-21, 15:35–16:05.
- **Escopo normativo:** card **F1.14** de `docs/render/PLANO-F1.md` (linhas 563–582); `docs/render/UI.md`
  §5.1–§5.3, §6.1–§6.4; `docs/render/DECISOES-TECNICAS-F1.md` §3 (transporte, fallback e teardown);
  `docs/render/PROTOCOLO.md` §1.4/§2.2. Artefatos:
  `apps/web/src/render/present/{controlador,frame,fps,hud,desktop,web}.ts`,
  `apps/web/src/render/preview/channel.ts`, `apps/web/src/render/{supervisor,transport}.ts`,
  `apps/web/src/render/camera/input.ts`, `apps/web/src/ui/render/{RenderStage,RenderHud}.tsx` e
  `renderView.css`.
- **Limites:** não editei código, spec, schema nem teste; **não fiz commit**; a única escrita no repositório
  é este arquivo. Não criei subagentes; usei só `opencode-go` (nenhum `deepseek-v4-pro`).
- **Regra de julgamento:** o card fixa o mínimo do preview; `UI §5`/`§6` fixam forma, conteúdo do HUD e dono
  do teclado; `DECISOES §3.5` fixa o ciclo shm→ws. Onde o card cita explicitamente um elemento (§5.1, §5.2),
  a ausência conta como omissão, mesmo que o módulo em si esteja correto.
- **Contexto de integração (importante):** `App.tsx:300` monta `<RenderView />` **sem props**; `RenderView`
  cai em `SESSAO_PROVISORIA`/`CAPACIDADES_PADRAO` (`previa: 'none'`) e **ninguém chama
  `supervisorDaView('render').iniciar()`**. Portanto, na composição atual, o preview não abre canal nem
  desenha frame algum. Os módulos de F1.14 são avaliados isoladamente; o aceite “preview 1080p a ≥30 fps”
  **não é observável** nesta árvore (achado **A1**).

## 1. Evidência

### 1.1 Arquivos revisados

| Arquivo | md5 | Linhas |
|---|---|---:|
| `render/present/controlador.ts` | `b24fef01f857f14eaabe6e3f932691d9` | 197 |
| `render/present/frame.ts` | `18335c309bbdd1e893fe5813a1051021` | 185 |
| `render/present/fps.ts` | `fde73d87f2bc4b457ebb43de3da18ddf` | 63 |
| `render/present/hud.ts` | `35ca651e6ab41422f039f11d67b7b3c1` | 104 |
| `render/present/desktop.ts` | `8fdfac2b0b1520dd769a9271cab8e932` | 28 |
| `render/present/web.ts` | `e646cea77ee07bf00048913cf021829b` | 28 |
| `render/preview/channel.ts` | `2523cbec389d3c938c940339444f45c0` | 406 |
| `render/supervisor.ts` | — | 538 |
| `render/transport.ts` | — | 377 |
| `ui/render/RenderStage.tsx` | `f163f5d659b8b4b3e258d5a3b6a6f26c` | 408 |
| `ui/render/RenderHud.tsx` | `cfe18e55522f0dc216b63b92278eb297` | 161 |
| `ui/render/RenderStage.test.ts` | — | 230 |
| `render/present/controlador.test.ts` | `cfe532b8c30abdcbaf95d2fddcf7a09f` | 311 |
| `render/present/frame.test.ts` | `0efdd5b5ac273006027b622313224491` | 136 |
| `render/present/fps.test.ts` | `637e225360828416168fd81704a1852b` | 155 |
| `ui/render/renderView.css` | — | — |

### 1.2 Gates executados

| Comando | Resultado |
|---|---|
| `npx vitest run apps/web/src/ui/render` | **exit 0** — 5 arquivos, **50 testes** verdes (6,32 s) |
| `npx vitest run apps/web/src/render/present apps/web/src/render/supervisor.test.ts apps/web/src/render/preview` | **exit 0** — 5 arquivos, **55 testes** verdes (1,31 s) |
| `npx eslint apps/web/src/render apps/web/src/ui/render` | **exit 0**, sem avisos |
| `npx tsc -p apps/web/tsconfig.json --noEmit` | **7 erros, nenhum em `render/**`/`ui/render/**`** — pré-existentes (`import.meta.env`, fixtures `?raw`); nenhum arquivo do escopo |
| `npx tsc --noEmit --strict --noUncheckedIndexedAccess …` só em `present/*.ts`+`channel.ts`+`supervisor.ts`+`transport.ts`+`camera/input.ts` | **exit 0** |
| `npx tsc --noEmit --strict … --jsx react-jsx` em `RenderStage.tsx`+`RenderHud.tsx` | **exit 0** |
| `npx tsc -p tsconfig.json --noEmit` (repo inteiro) | **abortou por heap** (`Aborted (core dumped)`) — ambiente, não o código; usei o `apps/web` como recorte |

## 2. Item a item (tarefa 1–8)

| # | Exigência | Resultado |
|---|---|---|
| 1 | Abre `CanalPreviaWebview` (shm/ws), desenha e chama `primeiroFrameApresentado()` **uma vez**; dedupe latest-wins por `frameId` | **Parcial.** Módulo correto: `controlador.ts:181-196` só chama o hook após `desenhar()` devolver `true`; dedupe em `controlador.ts:183` e `channel.ts:388-397`. **Mas** a composição real nunca cria canal nem recebe frame (**A1**) e um segundo controlador (troca de `previa`/`sessao`) chama o hook de novo (**B3**). |
| 2 | HUD com fps **medido** em janela de 1 s, ≤10 Hz; modo/resolução/backend/dicas; **nenhum `setState` por frame** | **OK.** `fps.ts:24-46` mede só quadros desenhados; `hud.ts:12-15,77-103` limita a 10 Hz e só publica com Δ≥0,5; `RenderStage.tsx:208-227` escreve fps a ≤10 Hz e resolução só quando muda. Nenhum `setState` no caminho de quadro. |
| 3 | `montarEntradaCamera` com foco real, órbita/voo, rAF; teclas não sequestradas em input/select/textarea/slider; `definirCamera` na sessão | **OK.** `input.ts:98-107` (campos/slider), `178-230` (teclas, `Ctrl+Enter`), `287-302` (voo por `dt`); `RenderStage.tsx:340-362` monta no canvas com rAF e desmonta; câmera sai por `ganchos.definirCamera` (coalescida a 30 Hz em `cameraSender.ts:14`). |
| 4 | Ciclo: resize/DPR sem recriar canal; `visibilitychange` pausa/retoma; sem vazamento de rAF/listener; fallback WS | **Parcial.** DPR não toca no buffer (nenhum `devicePixelRatio` no palco) e resize só ajusta o canvas (`RenderStage.tsx:260-267`); rAF/listeners têm cleanup (`356-361`, `284`). **Retomada ignora pausa do usuário (M1)**; o nome shm não chega ao canal (**M2**); o recorte de pixels do shm quebra fora de 1920 (**M3**). |
| 5 | Hook aditivo `supervisor.aoBinario`: não muda estado/mensagens; testado | **OK.** `supervisor.ts:189-192` só registra ouvinte; `350-359` repassa com `try/catch` e **não** incrementa `mensagens` nem chama `definir`; `supervisor.test.ts:156-174` prova entrega, contador intacto e cancelamento. `transport.ts:244-251` entrega `ArrayBuffer` puro e retorna antes do JSON. |
| 6 | Gates (vitest, eslint, tsc restrito e `--strict`) | **OK** — ver §1.2: 105 testes verdes, eslint limpo, `strict` limpo no escopo. |
| 7 | Caça a defeitos (frame antes do backend, `primeiroFrame` múltiplo, fps fake, draw por React, listener duplicado, BGRA/RGBA, sRGB, DPR no buffer) | **Sem achado** para: frame antes do backend (só desenha após `iniciado`), fps fake (HUD recebe `fps` medido, `RenderStage.tsx:396` sobrepõe o prop), draw por React (`apresentarQuadro` por ref), BGRA/RGBA (`frame.ts:93-101`, testado), sRGB (`frame.ts:62-75,104-116`, testado) e DPR (não usado). Com achado: `primeiroFrame` repetível em remontagem (**B3**) e resolução do canvas pode mudar para a do frame (**B6**). |
| 8 | Classificação por severidade e veredito | **Feito** — §3 (achados), §4 (veredito) e §5 (testes do card). |

## 3. Achados por severidade

### ALTO

**A1 — Na composição real a prévia nunca abre canal nem desenha (aceite não observável).**
`App.tsx:300` monta `<RenderView />` sem `sessao`/`capacidades`; `RenderView.tsx:70,169-170` usa
`SESSAO_PROVISORIA`/`CAPACIDADES_PADRAO` (`previa: 'none'`) e nunca passa `previa` (nome shm). Nenhum
ponto do app chama `supervisorDaView('render').iniciar()` (o único `.iniciar()` de fluxo é o viewport do
editor, `ui/ViewportCanvas.tsx:321`). Resultado: `CanalPreviaWebview` fica em `none`, `aoBinarioWs`
descarta tudo (`channel.ts:286-291`) e `controlador.ts:182` nunca desenha. O aceite do card (“preview
1080p a ≥30 fps”, primeiro frame em ≤2 s) **não é verificável** nesta árvore. Dono da ligação é F1.13
(§3.1 do plano), mas o card não pode ser assinado sem ela.

**A2 — `frameId` reiniciado no restart do sidecar congela a prévia para sempre.**
`ultimoFrameId` só cresce, tanto no canal (`channel.ts:389-397`) quanto no controlador
(`controlador.ts:183`), e não há reset. O contador do escritor começa em 0 a cada processo
(`crates/render/render-service/src/preview/shm.rs:333`); após crash/restart (E6) ou queda shm→ws
seguida de reconexão, todos os frames novos têm `frameId` menor e são descartados em silêncio. O
`RenderStage` não assina o estado do supervisor (`RenderStage.tsx:191-258`), então o controlador não é
recriado. Efeito: canvas parado no último quadro, HUD em “0 fps”, sem erro visível. Precisa de reset
por geração/conexão (ou aceitar `frameId` menor quando a fonte mudou).

### MÉDIO

**M1 — `visibilitychange` retoma mesmo com pausa manual do usuário.**
`RenderStage.tsx:270-285` chama `controlador.retomar()` incondicionalmente ao voltar a aba. Se o usuário
pausou (`hud.pausado === true`), o efeito de `288-293` não roda de novo (dependência não mudou) e a
prévia volta a desenhar com o HUD exibindo “Retomar prévia”. Contraria o modelo de pausas da sessão
(`session/controlePausas.ts:2-3`, motivo `user` só sai por `retomar`). Faltou checar
`hudRef.current.pausado` (e o `document.hidden` inicial).

**M2 — Nome do segmento shm não chega ao canal (fallback ws permanente).**
`RenderStage.tsx:236` resolve `nomeShm` de `previa?.nomeShm`, mas as dependências do efeito
(`RenderStage.tsx:258`) não incluem `previa`/`nomeShm`; `RenderView` nunca fornece `previa`. Assim o
canal nasce sem nome, cai em `shm_indisponivel` (`channel.ts:268-271`) e não volta quando o nome
aparecer. Na prática, F1-S3 (“0 byte de prévia no WS”) não é atingível. Faltam o plumbing do nome
(`DECISOES §3.5` #3) e `previa`/`nomeShm` nas dependências.

**M3 — O leitor de slot exige payload com padding; o Rust devolve pixels compactos.**
`channel.ts:145-146` exige `HEADER + stride × height`, mas `read_into` do sidecar compacta linha a linha
para `width × 4 × height` (`preview/shm.rs:619-633`) e é isso que `render_preview_frame` devolve
(`desktop/src-tauri/src/render.rs:562-574`). Com 1920 (stride 7680, sem padding) coincide; com 1366
(stride 5632) ou 1000 (4096) o buffer é menor e `lerSlot` devolve `null` → `shm_invalid` → WS
desnecessário. O teste não pega porque, com `width=8`, só confere comprimento
(`preview/channel.test.ts:103-111`). Vale corrigir para aceitar `HEADER + width×4×height` ou documentar
que o buffer do comando é compacto.

**M4 — Chip de orientação e repouso de 6 s do HUD ausentes.**
O escopo F1.14 cita “chip de orientação” e o HUD de `UI §5.1`; não há chip `N`/hora do sol em
`RenderStage.tsx`/`RenderHud.tsx` (nenhuma classe `rv-chip*` na folha) e `dicasVisiveis` só muda pelo
`?` (`RenderStage.tsx:333-336`) — o temporizador de 6 s que esconde as linhas 2–3 não existe em lugar
nenhum (o próprio comentário em `RenderHud.tsx:72-75` delega a “F1.14 completa”, que é este card).

**M5 — Botões do HUD com 26×24 px e no canto esquerdo.**
`UI §5.1` pede 32×32 px no canto inferior direito; `renderView.css:115-125` define `26×24` e o bloco
`rv-hud-botoes` está dentro do HUD ancorado à esquerda (`:54-71`). A folha é da F1.13 (§3.1), então o
ajuste é dela; F1.14 publica a classe correta. Também falta o alvo de 44×44 no toque (`UI §6.5`).

### BAIXO

- **B1.** `present/desktop.ts:6-7` afirma que “o supervisor ainda não expõe esse gatilho (gap
  registrado)”, mas `desktop.ts:26` já usa `supervisor.aoBinario`. Comentário obsoleto, sem efeito.
- **B2.** `RenderStage.tsx:346-354` mantém rAF girando mesmo em Órbita/parado (o `aoQuadro` retorna
  cedo em `input.ts:288`). Não vaza (cleanup em `356-361`), mas acorda a thread a 60 Hz sem necessidade;
  ligar o loop só em Voo.
- **B3.** `primeiro = !this.primeiro` é por instância (`controlador.ts:187-194`). Se
  `sessao`/`capacidades.previa` mudar de identidade, o efeito recria o controlador
  (`RenderStage.tsx:258`) e `primeiroFrameApresentado()` é chamado de novo para a mesma sessão; em
  `session/store.ts:77-85` isso incrementa `frames` outra vez. Só aceitar `sessao` estável ou mover o
  “uma vez” para a sessão.
- **B4.** Cobertura é SSR (`RenderStage.test.ts:1-7`): nenhum teste monta o componente, então
  `visibilitychange`, cleanup de rAF/listener, “sem `setState` por frame” e as fábricas
  `desktop`/`web` não têm prova automatizada.
- **B5.** `lerQuadroWs` recusa `chunkCount !== 1` (`channel.ts:161-162`); `PROTOCOLO §1.4` prevê
  remontagem de múltiplos chunks. Em 1080p cabe em um chunk, então é latente.
- **B6.** `ApresentadorCanvas2d.garantirImagem` redimensiona o canvas para a resolução do quadro
  (`frame.ts:154-158`). Um frame fora de 1920×1080 (ex.: escala de prévia) muda o buffer real, contra a
  regra “buffer 1920×1080” do card; e o setter de `width/height` limpa o canvas antes do desenho.
- **B7.** `present/web.ts:23-27` cria apresentador Canvas2D por padrão, inclusive com
  `capacidades.webgpu === false`; o estado `unsupported` do web é de F1.17, mas o palco não bloqueia o
  caminho. `data-webgpu` é só informativo (`RenderStage.tsx:383`).
- **B8.** `sessao.primeiroFrameApresentado()` (`controlador.ts:194`) não tem `try/catch`, ao contrário de
  `aoQuadroDesenhado` (`190-193`). No polling shm, uma exceção do hook rejeita `buscar()` e vira
  rejeição não tratada em `channel.ts:334-337`, repetida a cada poll.
- **B9.** Cada consulta shm devolve um `Uint8Array` novo de ~8,3 MB (`transport.ts`/comando Tauri), sem
  reuso de buffer; a 30 fps são ~250 MB/s de alocação. É caminho da F1.8/F1.9, mas pressiona
  `T-V1-049`/`F1-P6`.

## 4. Veredito

**Com ressalvas — aprovação condicionada, não reprovado.** O núcleo da F1.14 está correto e testado:
primeiro frame só após desenho real, dedupe latest-wins, fps medido em 1 s a ≤10 Hz, HUD sem
`setState` por quadro, entrada de câmera com foco/campos protegidos, BGRA/RGBA e linear→sRGB testados,
DPR fora do buffer, e `supervisor.aoBinario` comprovadamente aditivo (105 testes verdes; eslint e
`strict` limpos no escopo). O que impede assinar o aceite do card não é o desenho, é o entorno:
**A1** (a view composta não inicia supervisor nem recebe frame) e **A2** (prévia congela após
restart do sidecar) precisam fechar antes da integração/gate; **M1–M4** são requisitos escritos de
`UI §5.1`/§6 e do ciclo shm→ws que hoje não valem no código. Nenhum achado é de perda de dados ou
segurança.

**Condições para retirar as ressalvas:** (1) reset de `frameId` por geração/conexão (A2); (2) F1.13
ligar sessão/supervisor e `previa.nomeShm` (A1/M2); (3) retomada respeitar pausa do usuário (M1);
(4) `lerSlot` alinhado ao payload compacto do Rust (M3); (5) chip de orientação + repouso de 6 s (M4).
Itens B podem virar dívida declarada, desde que registrados em `DESVIOS`.

## 5. Rastreabilidade de testes do card

| ID do card | Onde é coberto | Situação |
|---|---|---|
| `T-V1-046` (fps/p95 no canvas real) | medidor/hUD (`fps.test.ts:35-75`), sem p95 | **parcial** até A1 |
| `T-V1-049` (memória da prévia) | reuso de `ImageData` (`frame.test.ts:87-113`); alocação do canal não medida | **parcial** (B9) |
| `F1-P4` (0 px de UI na imagem) | HUD é DOM sobre o canvas, não desenha no buffer | **ok por construção** |
| `T-V1-037` (navegação/teclado) | `camera/input.ts` + `input.test.ts`; sem montagem do palco | **parcial** (B4) |
| `T-V1-047` (TTF observado) | hook só após desenho (`controlador.test.ts:92-115`) | **ok no módulo**, não na view (A1) |

---

## 6. Re-revisão 2026-11-21

### 6.1 Artefatos e gates desta rodada

| Arquivo (alterado desde §1.1) | md5 | Linhas |
|---|---|---:|
| `render/present/controlador.ts` | `372b8f996c5affa65492710169fe9585` | 220 |
| `render/present/controlador.test.ts` | `b2f368d8e2a6fc40e765ff2b3c9cdb85` | 403 |
| `render/present/frame.ts` | `19ece12a303104ca35fa63f26eab10dc` | 194 |
| `render/present/frame.test.ts` | `eecbf27a4c63b6e955e63fb922ea8024` | 151 |
| `render/present/web.ts` / `web.test.ts` | `eae29ed33605fa66cd342a525763f899` / `5b173251156befaafa0be4ec8b27ae4f` | 32 / 43 |
| `render/present/desktop.ts` | `4a5db36d50a3d131b8a9bceb5ef786e4` | 28 |
| `render/preview/channel.ts` | `55b6611acacd48add508aa098b1b7aee` | 532 |
| `render/preview/channel.test.ts` | `816a9d08970145e8ca1a0acc26c64077` | 416 |
| `ui/render/RenderStage.tsx` | `82c695b4642afa34e4ea717cee8bdf10` | 518 |
| `ui/render/RenderStage.test.ts` | `d5a5fae9b4f035685610a7bb3284d331` | 262 |
| `ui/render/RenderHud.tsx` | `900ac62298021516f6e2fbbd633bd77f` | 195 |

**Snapshot:** fontes de F1.14 estáveis desde **16:11:52** (hash conferido até 16:22); o teste do palco
ganhou 1 caso e a integração F1.13 continuou evoluindo (`sessaoView.ts` e, às 16:22,
`sessaoView.test.ts`). Num estado intermediário às 16:14 havia 4 erros de `tsc` e 5 testes falhando em
`supervisor.test.ts`, corrigidos antes do fechamento. Gates abaixo executados às **16:22**.

| Comando | Resultado |
|---|---|
| `npx vitest run apps/web/src/ui/render apps/web/src/render/present apps/web/src/render/preview apps/web/src/render/supervisor.test.ts` | **exit 0** — 11 arquivos, **118 testes** verdes (14,06 s) |
| `npx eslint apps/web/src/render apps/web/src/ui/render` | **exit 0**, sem avisos |
| `npx tsc -p apps/web/tsconfig.json --noEmit` | **13 erros, nenhum em arquivo de F1.14**: 9 pré-existentes de editor/`import.meta.env` e 4 em `render/integracao/sessaoView.test.ts` (teste novo da integração F1.13, em criação). `present/**`, `preview/**`, `supervisor.ts`, `transport.ts` e `ui/render/{RenderStage,RenderHud}` limpos |
| `npx tsc --noEmit --strict --noUncheckedIndexedAccess …` (`present/*.ts`, `channel.ts`, `supervisor.ts`, `transport.ts`, `camera/input.ts`) | **exit 0** |
| `npx tsc --noEmit --strict … --jsx react-jsx` (`RenderStage.tsx`, `RenderHud.tsx`) | **exit 0** |
| Checagem empírica do ramo com padding (fixture 1366×3 fora do repo, em `/tmp`) | `pixels` 16 392 B; linha 0 = 1, linha 1 = 2, linha 2 = 3 → de-padding **correto** |

### 6.2 Item a item das correções

| Item | Implementação encontrada | Prova | Estado |
|---|---|---|---|
| **A2** — `frameId` por geração | `channel.ts:286-288` (`ultimoFrameId = -1`, aceita id 0), `350-354` (`reiniciarGeracao`), `507-521` (regressão de `frameId` abre geração e estampa `quadro.geracao`); `controlador.ts:91,195-202` deduplica por `(geracao, frameId)` e `175-177` expõe `reiniciarFonte()`; `cairParaWs` também abre geração (`channel.ts:523-531`) | `controlador.test.ts:135-151` (9→0→0) e `264-290` (shm 7→0); `channel.test.ts:233-263` (5→0, `stats.geracao = 1`, repetido descartado) | **fechado** |
| **M1** — visibilidade respeita pausa | `aplicarVisibilidade` (`RenderStage.tsx:164-176`) só retoma se `!pausadoPeloUsuario`; efeito lê `hudRef` (`312-321`), trata montagem já oculta (`324-328`) e o efeito de pausa não retoma com aba oculta (`365-370`) | `RenderStage.test.ts:192-213` (oculto pausa; visível+pausado não retoma; visível+livre retoma) | **fechado** |
| **M3** — slot compacto do Rust | `lerSlot` aceita `HEADER + width×4×height` e só remove padding quando o buffer realmente tem `stride` (`channel.ts:149-171`) | `channel.test.ts:165-175` (1366/1000 compactos + buffer curto inválido); de-padding conferido por mim com fixture padding-aware | **fechado** (teste do padding fraco — R2) |
| **B1** — comentário | `desktop.ts:2-7` agora descreve `supervisor.aoBinario` como ligação padrão | leitura | **fechado** |
| **B2** — rAF só em Voo | `passo` para o loop fora de `fly` e agenda só em `fly` (`RenderStage.tsx:431-445`); início/parada por `aoModo` (`394-400`) e pelo efeito de `hud.modo` (`468-473`) | leitura + suíte sem regressão | **fechado** |
| **B3** — primeiro frame 1×/sessão | `WeakSet` de sessões (`controlador.ts:76-77,204-217`); hook em `try/catch` | `controlador.test.ts:153-177` (recriação não repete) e `179-197` (exceção não vaza) | **fechado** |
| **B5** — chunks WS | `lerCabecalhoWs` valida antes de alocar (`channel.ts:207-219`); remontagem por `frameId`/`chunkCount` em `448-505` | `channel.test.ts:395-414` (2 chunks, parcial não entrega nem conta descarte) | **fechado** |
| **B6** — buffer fixo do canvas | `ApresentadorCanvas2d` só adota a resolução do quadro se o canvas nasceu sem buffer (`frame.ts:124-133,158-166`) | `frame.test.ts:115-129` (canvas 1920×1080 desenha quadro 2×1 e continua 1920×1080) | **fechado** |
| **B8** — `try/catch` do TTF | `controlador.ts:211-217` isola falha do hook | `controlador.test.ts:179-197` | **fechado** |
| **B7** — web sem WebGPU | `criarApresentacaoWeb` devolve `null` quando `webgpu === false` e **não há apresentador** (`web.ts:28`), com teste (`web.test.ts:26-28`) | ver **R1**: no palco o guard é inalcançável | **parcial** |

### 6.3 Achados residuais desta rodada

**R1 — MÉDIO — O guard de B7 não vale no `RenderStage` (o único chamador de produção).**
`RenderStage.tsx:235-259` monta `comum` **com** `apresentador` (criado sempre em `RenderStage.tsx:226`)
e o repassa em `criarApresentacaoWeb({ canvas, webgpu, ...comum })` (`263`). Como `web.ts:28` só anula
quando `!apresentador`, o caminho `webgpu === false` **nunca** devolve `null` a partir do palco: o web
sem WebGPU continua com Canvas2D, exatamente o que B7 queria impedir. Pior: `criarApresentadorCanvas2d`
em `226` roda antes de qualquer decisão de perfil e **liga um contexto 2D** no canvas; pela
especificação, `transferControlToOffscreen()` lança `InvalidStateError` se já existe contexto, então
o caminho de worker da F1.17 fica dependente de injetar `deps.criarApresentador` (que é chamado antes
do fallback e pode transferir). Correção mínima: não criar/apresentar Canvas2D quando
`perfil === 'web' && webgpu === false`, ou só incluir `apresentador` em `comum` quando ele veio de
`deps`. Confirmado no snapshot final (md5 `82c695b4…`).

**R2 — BAIXO — O teste do ramo com padding não verifica pixels.**
O fixture `slotBytes` (`channel.test.ts:32-48`) grava pixels compactos a partir do header, mas o
slot simulando padding (`width = 8`, `stride = 256`) tem a “linha 1” dentro do padding da linha 0;
`lerSlot` agora remove o padding corretamente (conferi com fixture 1366×3), porém o teste
(`143-152`) só confere `pixels.length`. Um erro de deslocamento por linha passaria. Sugestão: preencher
`bytes.fill(y + 1, HEADER + y*stride, HEADER + (y+1)*stride)` e afirmar `pixels[y*linha] === y + 1`.

**R3 — OBSERVAÇÃO — `reiniciarFonte()` e o nome do segmento.** O controlador só abre geração
(`controlador.ts:175-177`); `nomeShm`/`quadroPrevia` continuam fixos no construtor (`99-115`). No
snapshot final isso está coberto por dois lados: o `RenderStage` assina o supervisor e chama
`reiniciarFonte()` quando a fase volta a `pronta` (`RenderStage.tsx:351-363`), e `previa?.nomeShm`
entrou nas dependências do efeito (`296-297`), então um nome novo recria o canal. Residual apenas se
o nome mudar sem o `previa` mudar; nada a corrigir agora.

**R4 — BAIXO — Fiação dos efeitos sem teste de DOM.** `aplicarVisibilidade` é testada como função
pura e o código do efeito está correto por leitura, mas não há teste que monte o componente e prove
`addEventListener`/`removeEventListener`, montagem oculta, start/stop do rAF e o repouso de 6 s.
Mantém-se o B4.

**R5 — BAIXO — Repouso do HUD re-arma o timer a cada `pointermove`.** `RenderStage.tsx:332-348`
adiciona `pointermove`/`pointerdown`/`keydown`/`wheel` na `window` e, em cada evento, faz
`clearTimeout` + `setTimeout(6 s)` e `setRepouso(false)` (o `setState` com o mesmo valor é bail-out do
React, mas o timer é recriado a 60–120 Hz). Funciona; um throttle de ~250 ms no `acordar` elimina o
churn. (O chip de `UI §5.2` está presente em `:499-501`, mas mostra só `N` — a hora do sol ainda não.)

**Nota (integração, no snapshot):** M2 (`previa.nomeShm` nas deps), M4 (chip + repouso) e M5 (CSS
`rv-hud-btn` 32×32/44 no toque, ações no canto inferior direito via `rv-hud-acoes`) **avançaram
dentro desta janela** e foram conferidos no código; A1 está em curso (`RenderView` agora chama
`integracao.abrir()` e passa `previa`/`sessao`), mas o fechamento end-to-end é do gate de integração.
`webgpu === false` ainda chega ao HUD como “Indisponível” (não há `unsupported` em `RenderHudBackend`).

### 6.4 Veredito de F1.14 após as correções

**Com ressalvas.** As correções de A2, M1 e M3 estão implementadas como pedido e provadas por testes
específicos (geração 9→0→0 e shm 7→0; visibilidade com pausa do usuário; compacto 1366/1000 e
de-padding conferido). Dos baixos, B1/B2/B3/B5/B6/B8 fecharam; **B7 fechou na fábrica mas não no
palco (R1, MÉDIO)**. No snapshot final, os gates do escopo estão verdes — **118 testes**, eslint limpo,
`strict` limpo e `tsc`/`apps/web` sem erro em `render/**`. M2/M4/M5 avançaram na integração (nome shm
nas deps, chip + repouso, alvo 32×32 e ações à direita); o chip ainda não mostra a hora do sol e A1
(ligação fim-a-fim da sessão/supervisor) continua sendo fechamento de gate. Nenhum achado novo é de
perda de dados, segurança ou corrupção de pixels.

**Para virar `aprovado`:** corrigir R1 (não criar Canvas2D nem passar `apresentador` ao caminho web
sem WebGPU) e fechar, no gate de integração, A1 e o restante de M4 (hora do sol). Se R1 for aceito
como dívida declarada de F1.17, o parecer **da correção** é `aprovado`; o parecer **do card**
permanece **com ressalvas**.



