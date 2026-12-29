# Bridge MCP do Hestia (`tools/hestia-mcp`)

Consumidor externo do contrato de ações (`packages/action-api`, congelado em G0). O bridge fala **MCP por stdio**
com o cliente de IA e fala com o host por `HostTransport`. O padrão é o **mock**; `HESTIA_TRANSPORT=ws` sobe o
**servidor WebSocket real** em loopback, e o app conecta como cliente (RPC 1.2 depois do pareamento 1.1).

```
cliente de IA  ──stdio JSON-RPC 2.0──  bridge  ──HostTransport──  mock (padrão)  |  WsServer ──WS──  app (cliente)
```

## Conectar pelo app

No app, em **Arquivo ▸ Opções ▸ Inteligência artificial ▸ Conectar assistente** (também no programa instalado), o
Hestia gera o código sozinho, só em loopback, e mostra a configuração JSON pronta para copiar no assistente
(`HESTIA_TRANSPORT=ws`, `HESTIA_AGENT_BIND=127.0.0.1`, `HESTIA_AGENT_PORT` e `HESTIA_AGENT_TOKEN`). A conexão fica
guardada somente na sessão da aba e volta sozinha ao recarregar sem parear de novo; o botão **Desligar** encerra a
conexão e apaga o código. O código nunca vai para log nem para arquivo do projeto.

O campo `command` da configuração depende de onde o app roda:

- **App instalado:** o comando é o **caminho absoluto real** do executável único `hestia-mcp` empacotado ao lado do
  executável do app (`bundle.externalBin`), resolvido pelo comando `assistente_caminho_mcp`; `args` fica vazio. O
  executável roda sem o repositório e sem runtime JavaScript instalado na máquina do usuário.
- **Navegador/desenvolvimento:** o comando é `node`, com
  `args: ["node_modules/vite-node/vite-node.mjs", "tools/hestia-mcp/src/main.ts"]`, que sobe a ponte a partir da raiz
  do repositório.

## Executável único (app instalado)

A ponte é empacotada como um executável único e entra no Tauri pelo mesmo mecanismo `externalBin` do renderizador
(`desktop/src-tauri/tauri.conf.json`: `bundle.externalBin` inclui `binaries/hestia-mcp`, e
`build.beforeBuildCommand` roda o script de build antes do empacotamento):

```sh
node scripts/dev/build-mcp-sidecar.mjs          # compila e copia para desktop/src-tauri/binaries/hestia-mcp-<triple>
node scripts/dev/build-mcp-sidecar.mjs --check  # só verifica (exit 1 se faltar)
./scripts/dev/build-mcp-sidecar.sh --check      # mesmo atalho em shell (Linux/macOS)
TARGET_TRIPLE=x86_64-unknown-linux-gnu node scripts/dev/build-mcp-sidecar.mjs
```

O script é multiplataforma (Linux, Windows e macOS): junta as fontes e as dependências num único JavaScript, gera o
executável para o alvo do host com o mecanismo de executável único do runtime (requer runtime 26 ou mais novo, com
`--build-sea`) e grava o sufixo de alvo que o Tauri espera (`.exe` no Windows). No macOS universal, informe
`HESTIA_MCP_NODE_ARM64` e `HESTIA_MCP_NODE_X64` para montar o binário universal; sem eles, gera o do host. O binário
fica em `desktop/src-tauri/binaries/` e **não** entra no git (`desktop/src-tauri/binaries/hestia-mcp-*` no
`.gitignore`); intermediários ficam no cache do usuário (`HESTIA_MCP_CACHE_DIR` sobrescreve). Em testes/diagnóstico,
`HESTIA_MCP_BIN` aponta outro executável para o app, como `HESTIA_RENDERER_BIN` faz com o renderizador.

No build do app (`cd desktop && npx tauri build`), o `beforeBuildCommand` executa o script antes de o Tauri copiar os
`externalBin`. Para gerar/verificar o executável sem empacotar, rode `node scripts/dev/build-mcp-sidecar.mjs` ou
`node scripts/dev/build-mcp-sidecar.mjs --check`.

## Rodar

```sh
# padrão: mock em memória, sem socket
npx vite-node tools/hestia-mcp/src/main.ts

# servidor real na porta 8791 (o app conecta em ws://127.0.0.1:8791/agent)
HESTIA_TRANSPORT=ws HESTIA_AGENT_TOKEN='token-de-16-a-256-chars' \
  npx vite-node tools/hestia-mcp/src/main.ts

# o cliente do app usa 7420 por padrão hoje: alinhe a porta se for usar a UI
HESTIA_TRANSPORT=ws HESTIA_AGENT_PORT=7420 HESTIA_AGENT_TOKEN='...' \
  npx vite-node tools/hestia-mcp/src/main.ts
```

O processo lê **uma mensagem JSON-RPC por linha** em stdin e escreve uma por linha em stdout. Logs vão só para
stderr. Variáveis:

| Variável | Padrão | Uso |
|---|---|---|
| `HESTIA_TRANSPORT` | `mock` | `mock` ou `ws` (o antigo `HESTIA_MCP_TRANSPORT` continua aceito como fallback) |
| `HESTIA_AGENT_BIND` | `127.0.0.1` | bind do servidor WS (só loopback; D8) |
| `HESTIA_AGENT_PORT` | `8791` | porta do servidor WS (`0` só em teste: porta livre) |
| `HESTIA_AGENT_TOKEN` | — | token 1.1 (16..256 caracteres, sem espaços; obrigatório no modo `ws`) |
| `HESTIA_CHAT_BASE_URL` | `https://api.openai.com/v1` | base do provedor OpenAI-compatible (padrão de boot; `chat.configure` sobrepõe em memória) |
| `HESTIA_CHAT_MODEL` | — | modelo do chat (sem ele `configured: false`) |
| `HESTIA_CHAT_API_KEY` | — | chave do provedor, **só no processo do bridge**; padrão de boot, nunca vai ao app |

## Tools (10, contrato §5.3)

| Tool | O que faz |
|---|---|
| `session.info` | sessão do agente (aberta no `initialize`), `rev`, níveis, contagem e catálogo |
| `schema` | descreve uma ação (`action`) ou lista o catálogo |
| `query` | leitura dirigida mínima: `projeto.resumo` (rev, níveis, contagem) |
| `action` | executa ação headless; **`dryRun: true` é o padrão** e devolve `proposalId`, contagens e diff |
| `apply` | aplica o lote da proposta (`proposalId` + `rev`), atômico, um passo de desfazer |
| `mutate` | envia `commands` crus, respeitando `dryRun` (padrão true) e `rev` |
| `capture` | PNG de `plan`/`3d`/`section`/`sheet` (imagem MCP + metadados) |
| `selection` | lê/troca a seleção da sessão (`set`/`add`/`remove`) |
| `cursor` | lê/move o cursor ghost da sessão |
| `undo` | desfaz o lote **da própria sessão** (`undo_not_mine` se o topo for de outra) |

Propostas vivem em memória, presas à sessão e à revisão do ensaio; são descartadas ao aplicar (máximo de 32).
`action`/`mutate` com `dryRun: false` aplicam na hora e não geram proposta.

## Guia do Arquiteto publicado no MCP

As `instructions` do `initialize`, o prompt `arquiteto` (`prompts/list`/`prompts/get`) e o recurso
`hestia://arquiteto` (`resources/list`/`resources/read`) publicam o **mesmo** guia do Arquiteto que o chat interno usa
(`CHAT_SYSTEM_PROMPT` em `packages/action-api/src/chatCore/prompt.ts`). A fonte é uma só: o MCP só acrescenta a nota
curta de nomes das ferramentas. O guia cobre o fluxograma com aprovação antes de construir (`fluxo.propor`),
a conferência visual e o crítico arquitetônico.

## Paridade com o chat interno

A tabela abaixo liga cada ferramenta do chat interno (`CHAT_TOOLS`) à ferramenta equivalente na ponte MCP. O teste
`tests/mcp/arquiteto-paridade.test.ts` lê esta tabela e falha se o chat ganhar uma ferramenta que o MCP não tenha.

| Ferramenta do chat | Ferramenta MCP | Observação |
|---|---|---|
| `hestia_query` | `query` | aceita qualquer consulta do grupo `query`; `action` cobre as demais leituras |
| `hestia_schema` | `schema` | catálogo compacto com filtro/paginação ou descrição de uma ação |
| `hestia_action` | `action`, `apply` | `action` ensaia com `dryRun:true` ou grava com `dryRun:false`; `apply` aplica a proposta |
| `hestia_undo` | `undo` | desfaz o lote da própria sessão |
| `hestia_capture` | `capture` | PNG de planta, 3D, corte, prancha ou móvel isolado (`movel`) |
| `hestia_busca_referencia` | `action` | busca ficha/medidas pelo provedor (cliente MCP pode usar busca própria e passar para `criador.comparar`) |
| `hestia_etapa_movel` | `action` | registra etapas do móvel (referências, volume, peças, final) |

Recursos do jeito de trabalhar do Arquiteto:

| Recurso | Como o MCP publica |
|---|---|
| Fluxograma antes de construir | instruções, prompt `arquiteto` e recurso `hestia://arquiteto`; `fluxo.propor` via `action` |
| Confirmar antes de aplicar | `chat.policy`/`chat.decide` + evento `proposal`; exclusão em massa sempre pergunta |
| Crítico arquitetônico | `query` `projeto.criticar` (mesmo relatório normalizado do chat) |
| Conferência visual | `capture` (mesmas capturas determinísticas do chat) |

## Transporte WS (servidor real)

Direção (D8): o Hestia roda no navegador e **não abre porta**. O **bridge escuta** em `127.0.0.1` e o app conecta
como **cliente**, em `ws://127.0.0.1:<porta>/agent`. Uma conexão por vez; a segunda recebe HTTP 503.

### Handshake

`GET /agent` com `Upgrade: websocket`, `Connection: Upgrade`, `Sec-WebSocket-Version: 13` e
`Sec-WebSocket-Key`. O servidor exige `Host` de loopback (`127.0.0.1`, `localhost`, `::1`) e `Origin` de loopback
ou `tauri://localhost`; qualquer outro vira HTTP 403 **antes** do desafio. Resposta:

```
HTTP/1.1 101 Switching Protocols
Upgrade: websocket
Connection: Upgrade
Sec-WebSocket-Accept: base64(SHA-1(chave + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
```

Framing mínimo RFC 6455: texto com máscara do cliente, fragmentação simples, close/ping/pong. Binário não faz parte
do protocolo (close 1003). Teto de quadro **1 MiB**; mensagem JSON **256 KiB**. Violação de protocolo fecha com
1002, tamanho com 1009.

### Pareamento 1.1 (formato congelado com o app)

1. bridge → app: `{"protocol":"hestia-agent/1.1","rpc":"1.2","serverNonce":"<32 hex>"}`
2. app → bridge: `{"rpc":"1.2","clientNonce":"<32 hex>","proof":"<hex>"}`
   com `proof = HMAC-SHA256(token, "hestia-agent/1.1\n<serverNonce>\n<clientNonce>")` em hex minúsculo.
3. bridge → app: `{"rpc":"1.2","connected":true}`

O token nunca trafega. A comparação da prova é em **tempo constante** (`timingSafeEqual`); prova ausente/errada ou
nonce inválido fecha com **1008**. O desafio expira em ~5 s. Sem pareamento, nenhum pedido é atendido.

### RPC 1.2 (nomes/params congelados com o app)

4. bridge → app: `{"rpc":"1.2","id":"<1..64>","method":"<1..64>","params":{...}}`
5. app → bridge: `{"rpc":"1.2","id", "result":...}` ou `{"rpc":"1.2","id","error":{"code","message","details"?}}`
6. app → bridge: `{"rpc":"1.2","event","data"?}` (reservado; ignorado por ora)
7. app → bridge: `{"rpc":"1.2","id","method","params"}` → bridge responde `{"rpc":"1.2","id","result"}` ou
   `{"rpc":"1.2","id","error":{"code","message"}}` (usado por `chat.info|models|configure|send|cancel`; ver abaixo)

| Tool MCP | Método RPC | Params → resultado |
|---|---|---|
| `session.info` | `session.info` | `{sessionId}` → `{session, rev, actions, capture}` (o app atual exige `sessionId`) |
| `session.open` (initialize) | `session.open` | `{name, agent?, color?, view?, cursor?}` → `SessionInfo` |
| `schema` (lista) | `schema.list` | `{}` → lista de ações descritas |
| `schema` (ação) | `schema.describe` | `{id}` → ação ou erro `not_found` |
| `action` | `action` | `{id, params}` → `{commands?, result?}` — **não aplica** |
| `apply` / `mutate` | `apply` | `{commands, label, rev}` → `{ok, applied, rev, diff}` (rev vencida = `conflict`) |
| `query` | `query` | `{kind, params?}` → `{result}` |
| `capture` | `capture` | `{kind, levelId?, sectionId?, sheetId?, width?, height?}` → `CaptureResult` |
| `selection` | `selection` | `{ids?, mode?}` → sessão atual |
| `cursor` | `cursor` | `{x?, y?, label?, visible?}` → sessão atual |
| `undo` | `undo` | `{}` → `{ok, rev}` ou erro `undo_not_mine` |

`session.open|close|list|info|cursor|selection|view|lock|follow|stop` já existem no app. Os demais entram por
`sessions.registerRpc(...)`; **enquanto não forem registrados, o bridge propaga `not_found`/`internal` do app** com
a mensagem recebida — nunca cai no mock em silêncio.

## Chat (fase 2, contrato em `packages/action-api/src/chat.ts`)

O painel do app guarda a conversa e o bridge é o único que fala com o provedor. Diferente das tools do agente, o
**app inicia** o pedido: `chat.info`, `chat.models`, `chat.configure`, `chat.send` e `chat.cancel` chegam pelo mesmo
WS 1.2 pareado, e o bridge responde `{rpc:"1.2", id, result}` / `error` e empurra `chat.event` para a conexão
pareada.

O jeito recomendado é **configurar pelo painel**: escolha provedor/modelo e cole a chave uma vez. Antes de salvar, o
painel pode chamar **`chat.models`** com a `baseUrl`/`apiKey` digitadas para listar os modelos e montar um seletor; a
chamada não altera a configuração atual nem a conversa em andamento. O
`chat.configure` aplica tudo **em memória** no bridge e vale no próximo `chat.send`, sem reiniciar processo e sem
editar env. As variáveis `HESTIA_CHAT_*` continuam servindo de **padrão de boot** (e de fallback quando o painel
ainda não configurou nada). A chave do painel não é gravada em disco: reiniciar o bridge volta ao env ou exige colar
de novo. Trocar `baseUrl`/`model` cancela as streams em andamento; trocar só a chave não interrompe a conversa.
`apiKey` vazio é aceito para provedores locais (Ollama/LM Studio) e, nesse caso, o header `Authorization` é omitido.
`apiKey` ausente mantém a chave já carregada (env ou configure anterior).

| Método/evento | Direção | Forma |
|---|---|---|
| `chat.info` | app → bridge | `{}` → `{configured, model, host?}` (sem chave/sem segredo) |
| `chat.models` | app → bridge | `{baseUrl, apiKey?}` → `{models:[{id, ownedBy?}]}`; `GET {baseUrl}/models`, até 500, sem chave |
| `chat.configure` | app → bridge | `{baseUrl, model, apiKey?}` → `{configured, model, host?}`; valida `http(s)` sem credenciais, modelo 1..120 e chave até 4096 |
| `chat.send` | app → bridge | `{threadId, projectId, messages}` → `{threadId}`; a resposta sai **antes** do stream |
| `chat.cancel` | app → bridge | `{threadId}` → `{threadId, cancelled:true}` |
| `chat.event` | bridge → app | `{type:"delta", threadId, text}` · `{type:"done", threadId}` · `{type:"error", threadId, message}` |

Exemplo (pedido do app, depois eventos do bridge):

```json
{"rpc":"1.2","id":"c0","method":"chat.configure","params":{"baseUrl":"https://api.openai.com/v1","model":"gpt-4o-mini","apiKey":"sk-..."}}
{"rpc":"1.2","id":"c0","result":{"configured":true,"model":"gpt-4o-mini","host":"api.openai.com"}}
{"rpc":"1.2","id":"c1","method":"chat.send","params":{"threadId":"th_1","projectId":"p1","messages":[{"id":"m1","role":"user","text":"Oi","at":1}]}}
{"rpc":"1.2","id":"c1","result":{"threadId":"th_1"}}
{"rpc":"1.2","event":"chat.event","data":{"type":"delta","threadId":"th_1","text":"Olá"}}
{"rpc":"1.2","event":"chat.event","data":{"type":"done","threadId":"th_1"}}
```

O bridge faz `POST {baseUrl}/chat/completions` com `{model, messages, stream:true}` e `Authorization:
Bearer <chave>` (quando há chave), e lê SSE (`data: {...}` até `data: [DONE]`). Só `choices[0].delta.content` vira
`delta`; qualquer erro HTTP/JSON vira `chat.event` `error` com a mensagem do provedor **redigida** (a chave é
removida). O histórico passa por `fitChatHistory` e o texto acumulado para em `CHAT_LIMITS.maxReplyChars` (corta e
emite `done`). Um novo `chat.send` no mesmo `threadId` cancela o anterior; `chat.cancel` aborta a requisição sem
emitir `done`/`error`.

`chat.models` faz `GET {baseUrl}/models` (timeout de 15 s, `accept: application/json`, `Bearer` só quando há chave) e
aceita os dois formatos usuais: OpenAI/OpenRouter (`{data:[{id, owned_by}]}`) e Ollama (`{models:[{name}]}`, inclusive
com `/v1` na base). A resposta é normalizada: `id` texto não vazio, sem duplicatas, em ordem de `id` e no máximo 500;
`ownedBy` só aparece quando o provedor informa `owned_by`. A chave nunca volta na resposta nem no erro (401 vira
`invalid_params` com a mensagem do provedor redigida; base/JSON inválidos viram `invalid_params`/`internal`).
A configuração do chat e as streams seguem intactas — a listagem é só leitura.

```json
{"rpc":"1.2","id":"c1","method":"chat.models","params":{"baseUrl":"https://api.openai.com/v1","apiKey":"sk-..."}}
{"rpc":"1.2","id":"c1","result":{"models":[{"id":"gpt-4o","ownedBy":"openai"},{"id":"gpt-4o-mini","ownedBy":"openai"}]}}
{"rpc":"1.2","id":"c2","method":"chat.models","params":{"baseUrl":"http://127.0.0.1:11434/v1"}}
{"rpc":"1.2","id":"c2","result":{"models":[{"id":"llama3:8b"},{"id":"qwen2.5-coder:7b"}]}}
```

Imagens (`images: [{mime:"image/png", base64}]`) viram o formato multimodal da OpenAI:
`content: [{type:"text", text}, {type:"image_url", image_url:{url:"data:image/png;base64,..."}}]`. Se o provedor
recusar (HTTP não-2xx), o erro inclui a dica de que o modelo pode não aceitar imagens. Limites de `CHAT_LIMITS`
são validados no bridge; no máximo `maxImages` por mensagem e `maxImageBase64` por imagem.

> **Chave protegida:** a chave vinda de `chat.configure` fica só na memória do processo do bridge; `HESTIA_CHAT_API_KEY`
> é o padrão de boot. Ela não aparece em `chat.info`, em `chat.configure`, em `chat.event` nem nos logs (stderr). O app
> recebe apenas `configured`, `model` e `host`. No modo `mock` não há socket, então o chat só funciona com
> `HESTIA_TRANSPORT=ws`.

> **Ensaio no modo WS:** `action` só calcula e o bridge guarda a proposta. `apply` é atômico no app. Como o contrato
> congelado não tem um método de ensaio, o `dryRun` local devolve contagens zeradas sem chamar o app (chamar `apply`
> sem `dryRun` aplicaria de verdade). O ensaio completo no host é TODO de convergência.

## Exemplo de sessão (stdio)

Envie cada linha; as respostas saem na ordem.

```json
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"opencode","version":"0"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"schema","arguments":{"action":"nivel.criar"}}}
{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"action","arguments":{"id":"nivel.criar","params":{"name":"Cobertura","elevation":6}}}}
{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"apply","arguments":{"proposalId":"prop_1_ses_1","rev":1}}}
{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{"name":"capture","arguments":{"kind":"plan","levelId":"lv_0","width":800,"height":600}}}
{"jsonrpc":"2.0","id":7,"method":"tools/call","params":{"name":"undo","arguments":{}}}
```

Erros de execução (regra de negócio, `rev` vencida, proposta desconhecida) voltam como resultado com
`isError: true` e `structuredContent.error = { code, message, details? }`. Requisição malformada, tool desconhecida
ou argumentos fora do schema voltam como erro JSON-RPC (`-32602`); ferramenta chamada antes de `initialize`, `-32002`.

## Mock vs. o que falta

**Funciona de ponta a ponta (mock):** `initialize` → `tools/list` → `schema`/`query` → `action` (dryRun) →
`apply`/`mutate` → `capture` → `selection`/`cursor` → `undo` por sessão. O mock tem 3 ações (`projeto.resumo`,
`nivel.criar`, `parede.criar`) e 3 comandos (`upsertLevel`, `addWall`, `deleteElements`), com `rev`, ensaio,
aplicação atômica e pilha de desfazer.

**Pronto no bridge, pendente no app:** o servidor WS, o handshake, o pareamento 1.1, o framing e o
`WsTransport` estão implementados e testados. O app precisa registrar os handlers `schema.list`,
`schema.describe`, `action`, `apply`, `query`, `capture`, `cursor`, `selection` e `undo` em `sessions.registerRpc`
(mais o cliente `apps/web/src/session/wsClient.ts` conectando no endereço/token certos). Sem isso, cada tool no modo
`ws` devolve o erro do app com a mensagem clara.

### TODO de convergência com `@hestia/plugin-api` (1.1)

O formato do agent host foi congelado pelo app e **difere** do pareamento de suplementos:

| Item | Agent host (este bridge/app) | `@hestia/plugin-api` |
|---|---|---|
| token mínimo | 16 caracteres | 32 caracteres (`TOKEN_MIN_CHARS`) |
| nonces | 16 bytes em **hex minúsculo** (32 chars) | 16 bytes em **base64** |
| prova | **hex**, `HMAC(token, "hestia-agent/1.1\n<server>\n<client>")` | **base64**, `HMAC(token, "<label>|<nonceP>|<nonceH>")` |
| rótulos | protocolo `hestia-agent/1.1` como prefixo | `hestia-host` / `hestia-plugin` |
| mão única | só o app prova (o bridge já é local) | provas mútuas (host e plugin) |
| verificação | `node:crypto` + `timingSafeEqual` | WebCrypto + `constantTimeEqual` |

Convergir os dois protocolos (hex/base64, rótulos, mínimo de 32 e prova mútua) é TODO de contrato. Até lá, não
misture tokens: o token do agent host é o que o app guarda só em memória.

## Testes

```sh
npx vitest run tests/mcp
npx tsc -p tools/hestia-mcp/tsconfig.json --noEmit
npx eslint tools/hestia-mcp/src tests/mcp
```

`tests/mcp/bridge.test.ts` cobre o caminho em processo (initialize, 10 tools, dryRun sem mudar `rev`, `apply`
mudando, conflito de `rev`, captura PNG, `undo` por sessão). `tests/mcp/chat.test.ts` cobre o chat sem rede externa
(`chat.info` sem chave, `chat.configure` em memória e RPC/`invalid_params`, SSE local em ordem/cancelamento, troca de
provedor cancelando a stream, erro HTTP sem vazar a chave, truncamento do histórico, imagem como `image_url`, RPC
`chat.send`/`chat.event`, `chat.models` nos formatos OpenAI e Ollama com ordenação/deduplicação/limite de 500 e erro
401 sem ecoar a chave, e o pedido do app pelo WS). `tests/mcp/wsServer.test.ts` cobre o servidor real com
um cliente `net` (handshake/aceite, pareamento certo/errado/ausente, Host/Origin, uma conexão por vez, pedido e
resposta por `id`, ping/pong/close, payload grande e `WsTransport` contra um app fake com `session.info`,
`schema.list`, `apply` e erro propagado). `tests/mcp/transports.test.ts` mantém o portão do servidor e a fumaça por
stdio. `tests/mcp/assistente-config.test.ts` sobe **exatamente** o `command` + `args` gerados pela configuração do app
e confere `initialize`/`tools/list`, além de garantir que o código de pareamento não aparece em stdout nem stderr.

## Arquivos

| Arquivo | Papel |
|---|---|
| `src/main.ts` | stdio: buffer de linhas, fila serial, JSON-RPC sem `console.log`, fecha o WS no fim do stdin |
| `src/bridge.ts` | `McpBridge`: `initialize`/`ping`/`tools/list`/`tools/call`, propostas em memória, RPC do chat |
| `src/chat.ts` | `ChatService`: `configure` em memória, POST SSE, deltas/`done`/`error`, cancelamento e imagens |
| `src/chatModels.ts` | `chat.models`: validação do pedido, `GET {base}/models`, formatos OpenAI/Ollama e normalização |
| `src/chatConfig.ts` | configuração do chat: env de boot, validação/normalização de `chat.configure` e `baseUrl` sem credenciais |
| `src/tools.ts` | as 10 tools, `inputSchema` e validação pelos argumentos |
| `src/support.ts` | leitura de argumentos, resultados, diff e JSON Schema |
| `src/host.ts` | `HostTransport`, `MockTransport`, `WsTransport` (RPC 1.2), `transportFromEnv`, sessão única |
| `src/pairing.ts` | token 1.1, `Host`/`Origin`, nonce e prova HMAC (`AgentHostGate`) |
| `src/wsServer.ts` | servidor WS: conexão única, pareamento, framing, pedido/resposta por `id`, RPC app→bridge e `sendEvent` |
| `src/wsRpc.ts` | envelopes do RPC 1.2: resposta do app (`settlePending`) e pedidos app→bridge (`RpcInbound`) |
| `src/wsHttp.ts` | parsing e validação do handshake HTTP e respostas de erro |
| `src/wsFrames.ts` | framing RFC 6455 (encode/decode, máscara, close/ping/pong) |
