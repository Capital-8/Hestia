# Chat nativo do Hestia

Estado: **MVP implementado** (2026-11-22). Contrato: `packages/action-api/src/chat.ts`. Bridge: `tools/hestia-mcp/src/chat.ts`.
Painel: `apps/web/src/ui/agent/ChatPanel.tsx`.

## O que é

Um painel de conversa **do host** (não é plugin) que:

- guarda o histórico em **várias sessões por projeto** (IndexedDB `hestia-chat` v2, armazém `sessoes`, com fallback `localStorage`); o seletor do painel lista só as sessões do projeto aberto e **Nova sessão** abre uma conversa vazia;
- mostra a conversa inteira, com autor e hora, e sobrevive a recarregar o app;
- recebe a resposta em **streaming** (`chat.event` → `delta` → `done`);
- permite parar, limpar e **exportar `.md`**;
- permite **configurar provedor/modelo e colar a chave pelo painel**, sem reiniciar o bridge (a chave fica em memória);
- **lista os modelos do provedor** (`chat.models`) para escolher num seletor, em vez de digitar o nome;
- deixa a **chave do modelo somente no bridge** — o app nunca a vê.

O modelo **não** recebe o histórico inteiro para sempre: o app aplica `fitChatHistory` (200 mensagens, 200 mil caracteres)
e o bridge corta a resposta em 100 mil caracteres.

## Como ligar

1. **Bridge com WS e token** (o chat em si pode ser configurado depois, pelo painel):

```bash
HESTIA_TRANSPORT=ws \
HESTIA_AGENT_PORT=8791 \
HESTIA_AGENT_TOKEN='token-de-16-a-256-caracteres' \
npx vite-node tools/hestia-mcp/src/main.ts
```

2. **No app**: abra o editor, clique em **Arquiteto** (barra de título), informe porta (`8791`) e token e conecte.
   No painel, escolha o provedor/modelo e cole a chave uma vez; isso envia `chat.configure` ao bridge e passa a valer
   **sem reiniciar** o processo. Se preferir, defina `HESTIA_CHAT_BASE_URL`, `HESTIA_CHAT_MODEL` e
   `HESTIA_CHAT_API_KEY` no boot: elas são o **padrão** até o painel configurar algo.

3. **Launcher** (atalho para testar): `bash scripts/ia/assistente.sh` sobe app + bridge e abre
   `http://127.0.0.1:5173/?agent=1&token=<token>&port=8791`. O painel lê `token`/`port` da URL **só em
   localhost/127.0.0.1**, conecta uma vez (sem pedir porta/token), preenche os campos e não loga nem grava o token.
   Se o pareamento falhar, o erro normal aparece e a conexão manual continua disponível.

```bash
# opcional: padrão de boot (o painel sobrepõe em memória)
HESTIA_CHAT_BASE_URL='https://api.openai.com/v1' \
HESTIA_CHAT_MODEL='<modelo>' \
HESTIA_CHAT_API_KEY='<chave>' \
HESTIA_TRANSPORT=ws HESTIA_AGENT_TOKEN='...' \
npx vite-node tools/hestia-mcp/src/main.ts
```

3. A conversa fica salva por projeto; “Limpar” apaga as duas cópias (banco e fallback); “Exportar” gera o `.md`.

### Wizard do painel

- Quando `chat.info.configured` é falso, o wizard abre sozinho ao abrir o painel; a engrenagem (⚙) reabre a qualquer
  hora e “configurar depois” fecha sem salvar.
- Presets preenchem URL base e modelo: OpenAI `https://api.openai.com/v1`, OpenRouter
  `https://openrouter.ai/api/v1`, Ollama `http://127.0.0.1:11434/v1`, LM Studio `http://127.0.0.1:1234/v1` e Custom.
- **Listar modelos**: o botão **Buscar modelos** (vira **Atualizar** depois da primeira lista) chama `chat.models` com
  a URL base e a chave digitadas e preenche um `<datalist>`; digitar filtra a lista nativamente. Nada é buscado ao abrir
  o painel. Ollama/LM Studio buscam sem chave; OpenAI/OpenRouter exigem a chave digitada antes (o wizard avisa). Se a
  busca falhar, o erro aparece e o campo continua aceitando o nome digitado. Trocar de provedor/URL base descarta a
  lista, que **não é persistida**. A chamada é só leitura: não salva a configuração, não cancela a conversa e a chave
  não volta na resposta (o app recebe apenas `{id, ownedBy?}`).
- Ao salvar, o cabeçalho mostra “Configurado: <modelo>”, a chave sai da tela e o formulário fecha. Falha do
  `chat.configure` vira uma mensagem no próprio wizard (ele continua aberto para corrigir).
- **Lembrado no app**: apenas URL base e modelo (`localStorage`, chave `hestia.chat.provedor`), para retomar o
  seletor no próximo carregamento. **Nunca lembrados**: a chave e o token do bridge.

### Configurar pelo painel

- A chave é enviada ao bridge **uma vez** e fica só na memória do processo; não é gravada em disco nem no projeto.
- Sem `apiKey` no pedido, a chave já carregada é mantida; string vazia remove a chave (provedores locais como
  Ollama/LM Studio, que não recebem `Authorization`).
- Trocar `baseUrl` ou `model` **cancela as streams em andamento** e vale no próximo `chat.send`.
- `chat.info` continua devolvendo apenas `{configured, model, host?}`. Para provedor local sem chave,
  `configured: true` significa “base e modelo definidos”, não “chave presente”.
- Persistência entre execuções do bridge fica fora do MVP: ao reiniciar, valem de novo as variáveis de ambiente (ou
  é preciso colar a chave outra vez).

## Protocolo (RPC 1.2 no WS do agente)

| Método | Envia | Recebe |
|---|---|---|
| `chat.info` | `{}` | `{ configured, model, host? }` |
| `chat.models` | `{ baseUrl?, apiKey? }` | `{ models: [{ id, ownedBy? }], baseUrl?, provider? }` (`invalid_params`/`internal` se a base, a chave ou a resposta forem inválidas). Só `apiKey`: o bridge detecta o provedor (OpenCode Go/Zen, OpenRouter via `GET /key`, OpenAI, DeepSeek, Groq, Mistral, Gemini), um por vez em HTTPS, e devolve base + nome; sem nada: usa a chave que o bridge já tem (ambiente), só na base dela |
| `chat.policy` | `{ confirmBeforeApply: boolean }` | `ChatInfo` (inclui `confirmBeforeApply`); o painel reenvia a escolha a cada conexão (padrão: ligado) |
| `chat.decide` | `{ proposalId, apply }` | `{ decided }`; resposta ao cartão do evento `proposal` |
| `chat.undo` | `{}` | `{ ok: true, rev }` ou `{ ok: false, code: 'empty' \| 'undo_not_mine', message }`; desfaz o pedido inteiro |
| `chat.configure` | `{ baseUrl, model, apiKey? }` | `{ configured, model, host?, baseUrl?, keyOnBridge?, provider? }` (`invalid_params` se a URL/modelo/chave forem inválidos) |
| `chat.send` | `{ threadId, projectId, messages }` | `{ threadId }` (a resposta vem por evento) |
| `chat.cancel` | `{ threadId }` | `{ threadId, cancelled: true }` |

`chat.models` faz `GET {baseUrl}/models` com `accept: application/json`, `Authorization: Bearer <chave>` quando há
chave e timeout de 15 s. Aceita os dois formatos comuns:

```json
// OpenAI / OpenRouter
{"object":"list","data":[{"id":"gpt-4o","owned_by":"openai"},{"id":"gpt-4o-mini","owned_by":"openai"}]}
// Ollama (GET /v1/models)
{"models":[{"name":"llama3:8b"},{"name":"qwen2.5-coder:7b"}]}
```

A resposta ao app é normalizada: `id` texto não vazio, sem duplicatas, em ordem de `id`, no máximo 500 itens;
`ownedBy` vem de `owned_by` quando existir. Erro HTTP 4xx (ex.: 401 de chave errada) vira `invalid_params` e 5xx/rede
viram `internal` — nos dois casos a mensagem do provedor é redigida, sem a chave. A listagem não altera a
configuração nem a stream em andamento.

```json
{"rpc":"1.2","id":"m1","method":"chat.models","params":{"baseUrl":"https://api.openai.com/v1","apiKey":"sk-..."}}
{"rpc":"1.2","id":"m1","result":{"models":[{"id":"gpt-4o","ownedBy":"openai"},{"id":"gpt-4o-mini","ownedBy":"openai"}]}}
{"rpc":"1.2","id":"m2","method":"chat.models","params":{"baseUrl":"http://127.0.0.1:11434/v1"}}
{"rpc":"1.2","id":"m2","result":{"models":[{"id":"llama3:8b"},{"id":"qwen2.5-coder:7b"}]}}
```

O painel chama `chat.models` **antes** de `chat.configure` (com o que está digitado no wizard) e usa o `id` escolhido
como `model` no configure. Se o provedor não implementar `/models` ou a busca falhar, o erro fica visível e o campo de
texto continua aceitando o nome digitado.

Eventos servidor→app:

```json
{"rpc":"1.2","event":"chat.event","data":{"type":"delta","threadId":"t1","text":"..."}}
{"rpc":"1.2","event":"chat.event","data":{"type":"done","threadId":"t1"}}
{"rpc":"1.2","event":"chat.event","data":{"type":"error","threadId":"t1","message":"..."}}
```

## Limites do MVP

- Sessões: criar, abrir, apagar; sem renomear nem busca. A identidade do projeto é pasta da biblioteca > `projectUid` > rascunho (único por abertura; o primeiro envio grava um `projectUid`, então a conversa sobrevive ao F5 e a "Salvar como").
- Tool calling funciona (ver "Gravação" abaixo); o prompt de modelagem está em `tools/hestia-mcp/src/chatTools.ts`.
- **Sem renderização de markdown/HTML**; texto simples com quebras.
- **Imagens**: o contrato aceita `ChatImage` e o bridge envia `image_url`, mas o painel ainda não anexa nem mostra.
- **Sem reconexão automática**; o token não é persistido.
- **Configuração do provedor em memória**: reiniciar o bridge volta ao env do boot. Guardar a config (sem a chave)
  entre execuções é opcional e ficou fora do MVP.
- Provedor precisa ser **OpenAI-compatible** (`/chat/completions` com `stream: true`).

## Privacidade

- A chave fica **só na memória** do processo do bridge (ou no env de boot); o painel a envia uma vez pelo loopback e o
  app **não a persiste** (nem `localStorage`, nem IndexedDB, nem projeto, nem histórico). `chat.info` nunca a devolve.
- O que sai da máquina é o histórico enviado ao provedor escolhido por você.
- O WS é loopback com pareamento 1.1; o token prova identidade, não cifra o canal.


## Chave presa à base e escolha do modelo só com a chave

- A chave (ambiente ou painel) vale **somente para a base em que foi informada** e só segue por HTTPS (ou loopback).
  `chat.configure` com outra base e sem `apiKey` descarta a chave anterior; ela nunca vai ao novo host.
- Painel: se `chat.info` traz `keyOnBridge: true`, a lista de modelos aparece direto, sem digitar chave. Sem chave
  salva, o painel só pede a **chave**; o bridge detecta o provedor e lista os modelos que ela libera; a chave detectada
  fica presa à base detectada até o `chat.configure` seguinte (que a efetiva sem reenviá-la). "Avançado: endereço
  personalizado" mantém o formulário completo. As respostas ao app trazem só ids, base e nome do provedor.
- Detectar por tentativa envia a chave aos hosts conhecidos, um por vez, parando no primeiro que a aceita; chaves com
  prefixo característico (`sk-or-`, `gsk_`, `AIza`) tentam o provedor provável primeiro.
- Permissões do RPC bridge→app (`apps/web/src/session/bridgeGuard.ts`): só métodos do contrato do agente, só em sessões
  abertas pelo próprio bridge, sem `pluginId` forjado; as sessões fecham quando a conexão cai.

## Gravação: confirmar antes de aplicar e um passo de desfazer por pedido

- Toda gravação do chat é precedida de um ensaio (`dryRun`) do mesmo lote; o prompt não manda mais pular o ensaio.
- "Confirmar antes de aplicar" (ligado por padrão, lembrado no `localStorage`): na primeira gravação do pedido o bridge
  emite `chat.event` `proposal` e espera `chat.decide`. **Aplicar** vale para o pedido inteiro (os passos seguintes dependem
  dos anteriores); **Descartar** (ou parar/cancelar/5 min sem resposta) bloqueia as gravações restantes do pedido e o modelo
  recebe `discarded:true`. Desligado, grava direto depois do ensaio.
- Todos os lotes de um `chat.send` levam o mesmo `group` no `apply`; o app os junta num único passo de Desfazer enquanto
  forem o topo do histórico. O evento `applied` habilita "Desfazer este pedido" (`chat.undo`), que o app recusa
  (`undo_not_mine`) se o humano editou depois. O modelo também tem `hestia_undo`.

## Modelagem: contorno pelas paredes (face, não eixo)

`piso.criar`, `laje.criar`, `forro.criar` e `cobertura.criar` aceitam `modo:"perimetro"` (face EXTERNA da edificação; laje e
piso acompanham as paredes como a ferramenta "Por perímetro") ou `modo:"ambiente"` + `ambienteId` (face INTERNA do cômodo;
o forro acompanha o ambiente). `contorno` literal continua valendo, mas a IA é instruída a nunca usar o eixo das paredes.
`piso.criar` aceita `sobreLaje:true` (piso apoiado na face de cima da laje; evita o aviso `slab-floor-overlap`).
Timeouts do bridge: app 30 s por pedido, pareamento 15 s; teto de 24 rodadas de ferramentas por pedido.
