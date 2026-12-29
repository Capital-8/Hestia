# Handoff para outro agente — canal de IA / chat / plugin

Atualizado: 2026-12-05. Este arquivo diz **onde está** o trabalho, **o que ler**, **como verificar** e **o que não confiar**.

> Caminho atual do projeto: `/home/dennylson/Área de trabalho/Hestia`.
> Logs antigos citam `/run/media/dennylson/HD_1TB/Projetos/GitHub/Hestia`; é o mesmo trabalho, movido de pasta.
> Nada está rodando agora (app/bridge foram encerrados no reinício). Não há git nesta máquina.

## 1. Leia nesta ordem

1. `docs/ia/ESTADO.md` — estado, o que está feito, pendências e a prova do chat.
2. `docs/ia/PLANO.md` — decisões D1–D12, contrato, frentes e portões.
3. `docs/decisoes/0060-acoes-como-capacidade.md` — por que ações são capacidade de suplemento.
4. `docs/ia/12-chat.md` — chat nativo: painel, RPC `chat.*`, configuração do bridge.
5. `docs/ia/09-guia-do-autor.md` e `docs/ia/10-referencia-da-api.md` — autoria/API de ações.
6. `docs/ia/TESTE-LOCAL.md` — roteiro de teste local.
7. `docs/ia/README.md` — índice.

## 2. Mapa do código

### Contrato
- `packages/action-api/src/`: `types.ts` (ActionDef/erros), `registry.ts`, `params.ts`, `session.ts`, `capture.ts`,
  **`chat.ts`** (contrato do chat: mensagens, eventos, `chat.models`, `chat.configure`), `mock.ts`.

### Ações do app (o “tudo” que a IA pode fazer)
- `apps/web/src/actions/registry.ts` — registro com **53 ações** e portas (`run`, `describe`, `capture`, `preview`, `revision`).
- `apps/web/src/actions/{project,model,site,library,query,docs,content,circulation}/` — uma pasta por grupo.
- `apps/web/src/actions/{capture,preview,rev}.ts` — captura, diff do ensaio, revisão/conflito.

### Sessões e RPC do app
- `apps/web/src/session/host.ts` — sessões/cursor/seleção/vista/lock; `sessionId`.
- `apps/web/src/session/store.ts` — conexão, auto-connect, `installAgentUi`.
- `apps/web/src/session/rpcHandlers.ts` — `schema.list/describe`, `action`, `apply`, `query`, `capture`, `selection`,
  `cursor`, `undo` (exige `sessionId` quando há mais de uma sessão).
- `apps/web/src/session/wsClient.ts` + `wsProtocol.ts` — cliente WS 1.2, pareamento 1.1, eventos.

### Chat nativo
- `apps/web/src/chat/` — `store.ts`, `client.ts`, `persistence.ts`, `exportar.ts`, `presets.ts`, `CampoModelo.tsx`,
  `autoConnect.ts`, `modelos.ts`, `FerramentasStatus.tsx`.
- `apps/web/src/ui/agent/ChatPanel.tsx` + `ChatConnect.tsx` + `ChatBoundary.tsx`.
- `apps/web/src/App.tsx` — montagem do painel.

### Bridge MCP
- `tools/hestia-mcp/src/`: `main.ts`, `bridge.ts`, `host.ts`, `wsServer.ts`, `wsRpc.ts`, `chat.ts`, `chatTools.ts`,
  `chatTurn.ts`, `chatWire.ts`, `chatRequest.ts`, `chatModels.ts`, `chatConfig.ts`.
- Ferramentas MCP: `session.info`, `schema`, `query`, `action`, `apply`, `mutate`, `capture`, `selection`, `cursor`, `undo`.
- Ferramentas do chat: `hestia_query`, `hestia_schema`, `hestia_action` (`apply:true` grava), `hestia_capture`.
- OpenCode Go: base `https://opencode.ai/zen/go/v1`; o bridge adiciona `x-opencode-session` automaticamente.

### Plugin
- `plugins-exemplo/assistente-ambientes/` — `com.hestia.assistente`; diálogo + ação `ambiente.criar`; `.hestiapkg` em
  `plugins-exemplo/dist/`.
- `plugins-exemplo/cotas-por-lado/` — exemplo que **contribui** uma ação e consome `cotas.automaticas`.
- `plugins-exemplo/assistente-ia/` — sala chamando `ctx.actions.run('parede.criar')`.

### Testes
- `tests/mcp/` — bridge, WS, chat, tools, chatTools (83).
- `tests/plugins/` — exemplos (15).
- `apps/web/src/{chat,session,actions,plugins,ui/ribbon}` — app (117 / 122 / 141 / 119).
- `packages/action-api`, `packages/plugin-api` — contrato (33 / 154).

## 3. Como verificar

```bash
cd "/home/dennylson/Área de trabalho/Hestia"
npx vitest run tests/mcp tests/plugins
npx vitest run apps/web/src/chat apps/web/src/session
npx vitest run apps/web/src/actions
npx vitest run apps/web/src/plugins
npx vitest run apps/web/src/ui/ribbon
npx vitest run packages/action-api packages/plugin-api
```

- **Não rode `npx tsc -p tsconfig.json`**: estoura a memória (OOM ~2 GB). Use `tsc` escopado por pasta, com
  `node_modules/vite/client.d.ts` no `include`.
- `npm run check` completo também não é confiável nesta máquina; a verificação foi por pastas + build.
- Build: `NODE_OPTIONS=--max-old-space-size=3072 npm run build -w @hestia/web`.
- E2E do agente: `node tests/e2e/agent-app.mjs` (sobe app dev + bridge + Chromium). Precisa do Playwright/Chromium
  instalado; em outra máquina pode falhar por ambiente.

## 4. Prova do chat executando

O chat criou uma sala 4×5 no app real: **4 paredes, piso, forro, ambiente, porta, janela e 22 cotas**, rev 43,
tudo com `apply:true` e um desfazer por lote. A captura foi mostrada no painel (planta com paredes/porta/janela/cotas).

## 5. Armadilhas conhecidas

- **Uma conexão por bridge.** Só uma aba do Hestia conecta; a segunda recebe 503. Feche outras abas.
- **Auto-connect instável.** Se o painel mostrar “Conectar”, preencha porta/token
  (`dev-local-hestia-token` em desenvolvimento) e conecte na mão.
- **Chave da IA** é `HESTIA_CHAT_API_KEY` **no processo do bridge**; o app nunca guarda. A chave usada no teste foi
  exposta no chat e deve ser rotacionada.
- **Chat aplica direto** (sem cartão de confirmação); o desfazer é por lote. Não há imagens na conversa nem subagentes.
- **Tool calling** funciona, mas o modelo às vezes erra nomes de campo e gasta rodadas com schema; limite de 12.
- **Plugin** ainda não foi instalado/testado pela UI; o pacote está gerado.
- **Externo**: protocolo 1.2 pronto; a tela de Ferramentas externas só mostra permissões 1.x.
- **G4**: só parte da faixa foi migrada (cotas, etiquetar área, prancha, níveis/unidades); o resto é UI/ferramenta.
- Sem git: nada foi commitado; tudo está na árvore de trabalho.

## 6. O que revisar (sugestão)

1. O chat atende “falo e ele executa” sem bypassar prévia/undo? Veja `chatTools.ts`, `bridge.ts`, `rpcHandlers.ts`.
2. `sessionId` está consistente em action/apply/query/capture/undo?
3. O system prompt do chat induz o modelo a agir (não só consultar)? Veja `CHAT_SYSTEM_PROMPT`.
4. A conexão única/auto-connect é aceitável ou precisa de reconexão/takeover?
5. Permissões do plugin cobrem o que ele faz? `assistente-ambientes/manifest.json`.
6. Lacunas: imagens no chat, cartão de proposta, subagentes, plugin externo na UI.

## 7. Prompt pronto para o outro agente

> Repositório Hestia em `/home/dennylson/Área de trabalho/Hestia`. Leia `docs/ia/HANDOFF-AGENTE.md`,
> `docs/ia/ESTADO.md` e `docs/ia/PLANO.md`. Revise o canal de IA/chat/plugin: contrato `packages/action-api`,
> ações em `apps/web/src/actions`, RPC em `apps/web/src/session`, bridge em `tools/hestia-mcp` e plugin em
> `plugins-exemplo/assistente-ambientes`. Rode as suítes por pasta (não o `tsc` da raiz: OOM). Verifique se o chat
> executa com prévia/undo e aponte defeitos reais, com arquivo:linha e teste que reproduza.
