# Guia prático da plataforma de plugins (Ondas 1–2)

Guia para quem escreve suplementos **e** para IA gerar plugins válidos no Hestia. O contrato normativo está em
[11-plataforma.md](11-plataforma.md); a especificação base em [08-suplementos-v2.md](08-suplementos-v2.md); o
passo a passo curto em [09-guia-do-autor.md](09-guia-do-autor.md); a referência de tipos, comandos e códigos de erro
em [10-referencia-da-api.md](10-referencia-da-api.md). Assets WebAssembly: [12-wasm.md](12-wasm.md).

Estado honesto desta página: **Ondas 1 e 2 implementadas** (cena no `script`, `ctx.fs`, dados por elemento, escrita
ampliada, `ctx.events`, `ctx.jobs`, painel webview e `.wasm`). As portas de **geometria/overlay** (Onda 3) e o
`net.fetch` ainda não estão expostos ao script — veja [§12](#12-ainda-não-exposto--ondas-seguintes).

Unidades: comprimento em **metro (m)**, área em **m²**, volume em **m³**, ângulo em **radiano (rad)**, tempo em
**milissegundos (ms)**, memória em **MiB** e tamanho de arquivo em **bytes** ou **MiB**.

## 1. Manifesto 2.x e capabilities

O manifesto só **pede** permissões; o usuário **concede** (total ou parcialmente) na tela de suplementos. O host
confere a concessão **a cada chamada** de porta e recebe o `ctx` já sem as portas não concedidas. Instalar não executa
nada.

### 1.1 Tabela de capabilities atualizada

`Exige` são dependências que precisam estar também em `capabilities` (senão o manifesto é recusado com
`missing_dependency`). O runtime `declarative` não executa código e não pode pedir as de script/external.

| Capability | Exige | Runtime | Porta / uso |
|---|---|---|---|
| `scene.read` | — | script, external | `ctx.scene.read()`, `ctx.scene.texture(id)`; input `scene` em exportadores **script** |
| `model.read` | — | todos | `ctx.model.read()` (cópia imutável do `Project`) |
| `model.write` | `model.read` | script, external | `ctx.model.apply(label, commands)`, `ctx.model.newId(prefix)` |
| `plugindata.rw` | — | todos | `ctx.data.*` e `ctx.data.element.*` (dados do próprio plug-in no projeto) |
| `io.export` | `model.read` | todos | `contributes.exporters[]`; handler recebe `{ project, fileName, scene? }` |
| `io.import` | `model.write` | script, external | `contributes.importers[]`; handler recebe `{ name, bytes }` e devolve comandos |
| `io.file` | — | script, external | `ctx.fs` (`pick`, `saveBegin/saveChunk/saveEnd/saveAbort`, `save`) — arquivos mediados pelo usuário |
| `events.model` | `model.read` | script, external | `ctx.events.on(kind, fn)` — recebe eventos e pode devolver `{ commands, label }` |
| `jobs.run` | — | script, external | `ctx.jobs.run({ name, run(signal, progress) })` — tarefa em segundo plano com progresso/cancelar |
| `ui.webview` | `ui.panels` | script, external | `contributes.panels[].webview = { entry }` — painel HTML em iframe sandbox |
| `geometry.query` | `model.read` | script, external | **Onda 3 (em implementação):** `ctx.geometry` ainda não exposto |
| `geometry.kernel` | `geometry.query` | script, external | **Onda 3 (em implementação):** operações de kernel ainda não expostas |
| `view.overlay` | `model.read` | script, external | **Onda 3 (em implementação):** overlay no viewport ainda não exposto |
| `ui.commands` | — | todos | `contributes.commands[]` (busca de comandos) |
| `ui.ribbon` | `ui.commands` | todos | `contributes.ribbon` (aba **Suplementos**) |
| `ui.panels` | — | todos | `contributes.panels[]` com visão declarativa (`view`) ou webview (`webview`) |
| `ui.dialogs` | — | todos | `contributes.dialogs[]` |
| `ui.tools` | `model.write` | script, external | `contributes.tools[]` |
| `checks.run` | `model.read` | todos | `contributes.checks[]` |
| `content.families` | — | todos | `contributes.families[]` |
| `content.materials` | — | todos | `contributes.materials[]` |
| `content.schedules` | `model.read` | todos | `contributes.schedules[]` |
| `actions.model` / `project` / `docs` / `content` | `model.read` | script, external | chamar ações do host por grupo via `ctx.actions.run(id, params)` |
| `actions.contribute` | `model.read` | script, external | publicar `contributes.actions[]` no catálogo do host (`<pluginId>:<id>`) |
| `view.capture` | — | script, external | `ctx.capture(request)` — PNG de planta/corte/3D/prancha |
| `session.own` | — | script, external | `ctx.session.*` — cursor/seleção/vista de sessões próprias (nunca as do humano) |
| `net.fetch` | — | — | **reservada**: manifesto que a pede é recusado (script não acessa a rede) |
| `camera.read`, `camera.write`, `overrides.write`, `events.subscribe` | conforme tabela base | external/renderizador | capacidades 1.x do renderizador externo; `camera.write` exige `camera.read`, `overrides.write` exige `scene.read` |

Regras:

- Até **40** capabilities, sem repetição; nome desconhecido ou dependência ausente recusam o manifesto.
- `runtime: "script"` **não pode** pedir `camera.read`, `camera.write`, `overrides.write` nem `net.fetch`.
- `runtime: "declarative"` só usa `ui.*` (menos `ui.tools`), `content.*`, `checks.run`, `io.export` declarativo,
  `plugindata.rw` e `model.read`.
- `runtime: "external"` não pode pedir `net.fetch`.
- Peça o **mínimo**. Se o usuário conceder só parte, as contribuições sem permissão ficam escondidas e seu código
  deve testar a existência da porta (`if (!ctx.scene) ...`).

### 1.2 Exemplo de manifesto (script)

```json
{
  "manifestVersion": 2,
  "id": "com.exemplo.exportador",
  "name": "Exportador de exemplo",
  "version": "1.0.0",
  "hestiaApi": "1.0",
  "runtime": "script",
  "entry": "main.js",
  "description": "Lê o modelo e a cena, exporta um arquivo e reage a commits.",
  "author": "Equipe Exemplo",
  "license": "MIT",
  "capabilities": [
    "model.read", "scene.read", "io.export", "io.file",
    "events.model", "jobs.run", "plugindata.rw",
    "ui.commands", "ui.ribbon"
  ],
  "limits": { "timeoutMs": 30000, "memoryMiB": 128, "maxCommandsPerAction": 5000 },
  "dataSchema": 1,
  "contributes": {
    "commands": [
      { "id": "gerar", "title": { "pt": "Gerar arquivo", "en": "Generate file" },
        "run": { "type": "handler", "ref": "gerarArquivo" } }
    ],
    "exporters": [
      { "id": "meu-formato", "title": { "pt": "Meu formato (.mfm)", "en": "My format (.mfm)" },
        "extension": "mfm", "mime": "application/octet-stream", "handler": "exportar" }
    ],
    "ribbon": {
      "panels": [ { "id": "principal", "title": { "pt": "Exemplo", "en": "Example" },
        "items": [ { "command": "gerar", "size": "large", "icon": "component" } ] } ]
    }
  }
}
```

O `limits` só existe em `script`: `timeoutMs` padrão 2000 / teto 30000; `memoryMiB` padrão 64 / teto 256;
`maxCommandsPerAction` padrão 5000 / teto 50000 (o host ainda limita a 5000 por lote). O host nunca amplia além do
teto.

## 2. `ctx.scene` e o input `{ project, scene, fileName }`

Disponível com `scene.read` no runtime `script` (e no `external`):

```ts
interface HestiaScene {
  read(): Promise<HestiaSceneContent>;
  texture(id: string): Promise<{ mime: string; bytes: Uint8Array } | null>;
}
```

`HestiaSceneContent` é a mesma cena tesselada do contrato (`SceneContent`): `projectId`, `projectName`, `entities[]`
(`id`, `kind`, `name?`, `levelId?`, `materialIds?`, `transform` 4×4 column-major, `mesh` com `positions`, `indices`,
`normals?`, `uvs?`, `groups` por material, `hash`, `visible`), `materials[]` (`id`, `name`, `color`, `gloss`,
`opacity`, `textures?`, `textureMapping?`) e `textures[]` (`id`, `mime`, `hash`, `uri`). Entidades de todos os `kind`,
inclusive `generic` (IFC/MEP), com `levelId`, `name` e `materialIds`.

- `read()` devolve **cópia congelada**; o script nunca altera o projeto nem a cena.
- `texture(id)` devolve os bytes da textura referenciada por `SceneTexture.id` (ou `null` se não existir/indisponível).
- A cena é montada sob demanda pela mesma extração da GPU (`buildSceneContent`); sem cena aberta, `mesh` pode vir
  `null` (agrupadores também têm `mesh: null`).

No **exportador**, o input é:

```ts
export async function exportar(ctx, { project, scene, fileName }) { ... }
```

- `project` é cópia imutável do modelo (`Project`).
- `fileName` é o nome sugerido (`<nome do projeto>.<extensão>`).
- `scene` **só entra no input se `scene.read` foi concedida e o host tem a cena**; sem a permissão, a chave `scene`
  não existe (diferente de `ctx.scene`, que também some sem a permissão).
- O handler devolve texto, `Uint8Array`/`ArrayBuffer` ou `{ data, name? }`; o resultado do exportador é limitado a
  **64 MiB** e o nome/extensão são conferidos pelo host.

Exemplo mínimo real (baseado em `plugins-exemplo/exportar-ingetrazo/`, que lê `scene` com malhas e texturas,
gera `.igz` JSON ou ZIP e é validado contra o IngeTrazo 0.6.6):

```js
// manifest: capabilities ["model.read", "scene.read", "io.export"], contributes.exporters[].handler = "exportar"
export async function exportar(ctx, { project, scene, fileName }) {
  const linhas = [`# ${scene.projectName} (${scene.projectId})`];
  for (const e of scene.entities) {
    const tris = e.mesh ? Math.floor(e.mesh.indices.length / 3) : 0;
    linhas.push(`${e.id};${e.kind};${e.name ?? ''};${e.levelId ?? ''};${tris}`);
  }
  for (const m of scene.materials) linhas.push(`# material ${m.id} ${m.color}`);
  return linhas.join('\n'); // texto vira arquivo .txt/.csv/.mfm conforme a extensão do exportador
}
```

Para gerar bytes próprios (ZIP, binário etc.), devolva `Uint8Array`; para embutir texturas, use
`await ctx.scene.texture(m.textures[0].textureId)`. O `exportar-ingetrazo/main.js` é a referência completa de
exportador com cena, malhas, materiais, texturas e ZIP stored — **não** é preciso `ctx.scene.read()` dentro de um
exportador que já recebeu `scene`, pois o host monta a mesma cena.

## 3. `ctx.fs` (`io.file`) — arquivos mediados pelo usuário

Disponível com `io.file` no runtime `script`/`external`. Toda leitura/gravação é **mediada pelo usuário**: o host abre
o seletor e só grava no destino escolhido. O script nunca recebe um caminho livre do disco.

```ts
interface HestiaFs {
  pick(opts?: { title?: string; extensions?: string[] }): Promise<{ name: string; bytes: Uint8Array } | null>;
  saveBegin(opts: { name: string; mime?: string }): Promise<{ id: string } | null>;
  saveChunk(id: string, bytes: Uint8Array): Promise<void>;
  saveEnd(id: string): Promise<{ name: string }>;
  saveAbort(id: string): Promise<void>;
  save(name: string, bytes: Uint8Array | string, mime?: string): Promise<{ name: string }>;
}
```

- `pick` abre o seletor com `title` (até 120 caracteres) e `extensions` (sem ponto; até 20; normalizadas em
  minúsculas). Devolve `{ name, bytes }` ou `null` se cancelou. Limite: **512 MiB** por arquivo.
- `saveBegin` abre o destino; devolve `{ id }` ou `null` se o usuário cancelou. `saveChunk` escreve um bloco (até
  **8 MiB**); `saveEnd` conclui e devolve `{ name }` final; `saveAbort` descarta a sessão (idempotente).
- `save(name, bytes|string, mime?)` é o atalho: no Worker, fatiar os bytes em blocos de **2 MiB**, chama
  `saveBegin`/`saveChunk`/`saveEnd` e faz `saveAbort` se algo falhar. Se o usuário cancelar no `saveBegin`, lança
  `Error("cancelled: gravação cancelada pelo usuário")`. String é convertida em UTF-8.
- Nome: só o basename é usado; caracteres de controle, `/`, `\`, `..`, `:` etc. são limpos/recusados; máx. 200
  caracteres. MIME até 100 caracteres.
- Sessões presas ao `pluginId`: um plugin nunca usa o `id` de gravação de outro. Quando o Worker para/falha/timeout, as
  sessões abertas do plugin são descartadas (`release`).

**Fallback navegador/desktop:**

- **Navegador com File System Access** (`showSaveFilePicker`): grava em stream direto no arquivo escolhido; se a API
  não existir ou o picker falhar (gesto/segurança), acumula os blocos em memória e entrega o arquivo inteiro por
  download em `saveEnd`.
- **Desktop (Tauri)**: usa os comandos Rust `fs_salvar_iniciar`, `fs_salvar_bloco`, `fs_salvar_fim`,
  `fs_salvar_abortar` (arquivo `.part` + renomeação atômica).
- O teto total de `ctx.fs` é **512 MiB**; o retorno de handler exportador continua limitado a **64 MiB**.

```js
export async function escolherEContar(ctx) {
  const arq = await ctx.fs.pick({ title: 'Escolha um CSV', extensions: ['csv'] });
  if (!arq) return 'Cancelado';
  const texto = new TextDecoder().decode(arq.bytes);
  return `${arq.name}: ${texto.split(/\r?\n/).length} linha(s)`;
}

export async function salvarRelatorio(ctx) {
  const html = '<!doctype html><meta charset="utf-8"><h1>Relatório</h1>';
  const r = await ctx.fs.save('relatorio.html', html, 'text/html');
  return { title: { pt: 'Relatório', en: 'Report' }, message: { pt: `Salvo como ${r.name}`, en: `Saved as ${r.name}` } };
}
```

## 4. `ctx.data.element` — dados do plugin por elemento

Com `plugindata.rw`, o espaço de dados do próprio plugin (o mesmo `ctx.data` que já existia) ganhou dados ligados a
um **elemento existente**:

```ts
interface HestiaDataElement {
  get(elementId: string, key: string): Promise<HestiaJson | undefined>;
  keys(elementId: string): Promise<string[]>;
  set(elementId: string, key: string, value: HestiaJson): Promise<void>;
  delete(elementId: string, key: string): Promise<void>;
}
```

```js
export async function anotarCarga(ctx, valores) {
  const projeto = await ctx.model.read();
  const parede = Object.values(projeto.elements).find((e) => e.kind === 'wall');
  if (!parede) return 'Projeto sem paredes';
  await ctx.data.element.set(parede.id, 'analise', { kN: valores.carga, nota: 'revisão 1' });
  const lido = await ctx.data.element.get(parede.id, 'analise');
  return lido;
}
```

Formato no arquivo do projeto (aditivo, sem trocar `SCHEMA_VERSION`):

```ts
project.plugins.data[pluginId] = {
  schema: 1,                    // = dataSchema do manifesto
  version: "1.0.0",
  values: { ... },              // chave global do plugin
  elements: {                   // opcional; id do elemento -> chave -> JSON
    "w1": { "analise": { "kN": 12, "nota": "revisão 1" } }
  }
};
```

Regras e limites (os mesmos dos dados globais):

- `elementId` precisa existir no projeto; chave de 1 a 64 caracteres; só **JSON puro** (sem `undefined`, funções,
  `NaN`/`Infinity`), profundidade 16; chaves proibidas (`__proto__`, `constructor`, `prototype`).
- Teto **1 MiB por plugin** somando `values` + `elements`, e **4 MiB por projeto** somando todos os plugins.
- Se o projeto vier de uma versão **mais nova** do plugin (`schema` salvo > `dataSchema` instalado), writes são
  recusados (somente leitura).
- Quando um elemento é apagado (inclusive em cascata, como aberturas da parede), os dados de todos os plugins ligados
  a ele são removidos em cascata (`prunePluginElementData`).
- Também dá para gravar pelo lote de comandos (`model.write`): `{ type: 'setElementPluginData', elementId, key, value }`
  e `{ type: 'deleteElementPluginData', elementId, key }` — o host força `pluginId`, `schema` e `version`; o elemento
  precisa existir (inclusive um criado no mesmo lote).

## 5. `ctx.events` + reações/updaters

Com `events.model` (+ `model.read`; e `model.write` para **aplicar** reações), o script assina eventos do modelo:

```ts
interface HestiaEvents {
  on(kind: HestiaModelEventKind, handler: (change: HestiaModelChange) => HestiaModelReaction | void | null | Promise<...>): () => void;
}
```

Eventos: `model.change`, `model.commit`, `model.undo`, `model.redo`, `document.open`, `document.save`.

`change` entregue ao ouvinte:

```ts
{
  kind: 'model.commit',
  version: 42,                     // versão do store no instante do evento
  origin: 'user' | 'plugin' | 'remote' | 'undo' | 'redo' | 'load' | 'save',
  committed: true,
  label?: string,
  touchedIds?: string[],
  pluginId?: string                // preenchido quando origin === 'plugin'
}
```

O ouvinte pode devolver uma **reação**: `{ commands: Command[], label?: string }`. O host valida e aplica o lote
**atomicamente como um passo de desfazer**, com o prefixo `<nome do suplemento>: <label>`.

```js
export async function activate(ctx) {
  if (!ctx.events) return;
  ctx.events.on('model.commit', async (change) => {
    // não reagir ao próprio plugin (o host também suprime eco por origin+pluginId)
    if (change.origin === 'plugin' && change.pluginId === ctx.pluginId) return;
    if (!change.touchedIds?.length) return;
    const comandos = [];
    for (const id of change.touchedIds) {
      // exemplo: guarda a versão vista em cada elemento tocado
      comandos.push({ type: 'setElementPluginData', elementId: id, key: 'vistoEm', value: change.version });
    }
    return comandos.length ? { label: 'marcar elementos tocados', commands: comandos } : undefined;
  });
}
```

Regras que o broker garante:

- **Sem eco:** o plugin não recebe de volta alteração com `origin: 'plugin'` e `pluginId` igual ao seu; a reação
  aplicada com origem `plugin` também não volta para ele.
- **Sem reação a undo/redo/load por padrão:** eventos de origem `undo`, `redo` e `load` podem ser entregues, mas a
  reação é **ignorada** (o broker loga e descarta). `document.save`/`model.commit` de origem `user`/`remote` reagem
  normalmente.
- **`model.write` é conferido na hora da reação:** sem `model.write` concedido (e `model.read`), a reação é recusada
  com aviso no log.
- **`expectedVersion`:** a reação é aplicada com a versão do evento; se o modelo já mudou desde então, o lote é
  recusado como revisão desatualizada (nada muda). Por isso, reações devem ser curtas e idempotentes.
- **Atomicidade:** lote inválido (lista branca, `validateProject`, ids) é recusado por inteiro e logado; não derruba o
  app.
- **Limites:** 64 assinaturas por plugin; profundidade de cadeia 8; 20 reações/segundo por plugin; 1000 eventos
  pendentes; `label` até 200 caracteres; `touchedIds` até 10000 ids (cada id até 200 caracteres).
- Vários ouvintes do mesmo evento no mesmo plugin têm as listas de comandos combinadas em **uma** reação (o último
  `label` não vazio prevalece).
- `ctx.events.on` devolve a função de cancelamento; ao desativar/parar o Worker, todas as assinaturas são limpas.

## 6. `ctx.jobs` — tarefas em segundo plano

Com `jobs.run`:

```ts
const job = await ctx.jobs.run({ name: 'Calcular', run: async (signal, progress) => { /* ... */ } });
// job.id: string; job.done: Promise<resultado>
```

- `name` é obrigatório, 1 a 80 caracteres (após trim); `run(signal, progress)` roda **fora da fila serial de `call`**,
  mas no mesmo Worker.
- `progress` aceita `progress(0.5)`, `progress(0.5, 'mensagem')`, `progress({ done: 3, total: 10, message: '...' })`
  ou `fraction` explícita (0..1). Campos permitidos: `fraction`, `done`, `total`, `message`; mensagem até 160
  caracteres; payload até 2048 bytes.
- `signal` é um `AbortSignal`: no cancelamento (botão na barra de status ou timeout) ele é abortado com
  `Error('cancelado')`, e `job.done` rejeita com `cancelado`. Verifique `signal.aborted` entre passos e faça `await`
  periódico para o Worker atender mensagens.
- `run` devolve o resultado (até **8 MiB**); erro vira `state: 'failed'` com mensagem (até 500 caracteres). O estado
  final aparece no gerenciador de tarefas/barra de status (`queued`, `running`, `cancelling`, `succeeded`, `failed`,
  `cancelled`).
- **Limites:** 16 ativas por plugin, 64 ativas no total; 2 rodando ao mesmo tempo por plugin, 4 no total (o excedente
  entra na fila); timeout padrão 10 min, mínimo 1 s, máximo 1 h; histórico concluído mantém 20 por plugin; progresso
  publicado no máximo a cada ~50 ms.
- Se o Worker for encerrado (desativar, timeout, falha), todas as tarefas ativas do plugin viram `failed` ("suplemento
  encerrado").
- Dica: um handler comum tem `timeoutMs` (padrão 2 s). Inicie o job e devolva o `id`/mensagem em vez de `await
  job.done` num handler longo; `job.done` pode ser observado por `.then`/`.catch` para logar/guardar em `ctx.data`.

```js
export async function iniciarCalculo(ctx) {
  if (!ctx.jobs) return 'Falta a permissão "Rodar tarefas"';
  const job = await ctx.jobs.run({
    name: 'Calcular volumes',
    run: async (signal, progress) => {
      const projeto = await ctx.model.read();
      const ids = Object.keys(projeto.elements);
      let total = 0;
      for (let i = 0; i < ids.length; i++) {
        if (signal.aborted) throw new Error('cancelado');
        total += 1;
        progress({ done: i + 1, total: ids.length, message: ids[i] });
        if (i % 50 === 0) await new Promise((r) => setTimeout(r, 0)); // devolve o controle ao Worker
      }
      return { total };
    },
  });
  job.done.catch((e) => ctx.log.warn(String(e?.message ?? e)));
  return { title: { pt: 'Tarefa iniciada', en: 'Task started' }, message: { pt: `Tarefa ${job.id}`, en: `Task ${job.id}` } };
}
```

## 7. `ctx.assets` e arquivos `.wasm` no pacote

Não pede permissão extra: o `.wasm` é um asset **do próprio pacote**, como o `entry`. Formato e validação completos em
[12-wasm.md](12-wasm.md).

- Coloque o arquivo na pasta do suplemento (ex.: `wasm/calc.wasm`). O nome é relativo com `/`, ASCII simples
  `[A-Za-z0-9_][A-Za-z0-9._-]*`, extensão `.wasm` minúscula, até 240 caracteres, sem `..`/segmento oculto/nome
  reservado do Windows.
- Cabeçalho obrigatório: 8 bytes `00 61 73 6d 01 00 00 00` (`\0asm`, versão 1). Nada executa no empacotamento nem na
  instalação; o pacote é recusado com `wasm`/`bad_path`/`too_big_file`/`too_big_total`/`too_many_files` se inválido.
- Limites: **8 MiB por `.wasm`**, **16 MiB somados os `.wasm`**, no máximo **200** assets; valem também os limites do
  pacote (200 arquivos, 8 MiB/arquivo, 16 MiB no total).
- O Worker pede os bytes ao host por porta assíncrona (`assets.list`, `assets.get`), sem capability extra; o host
  valida de novo nome/bytes/hash e devolve cópia.

```js
export async function calcula(ctx) {
  const nomes = await ctx.assets?.list?.();
  const bytes = await ctx.assets?.bytes?.('wasm/calc.wasm');
  if (!bytes) throw new Error('asset wasm ausente');
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return { message: String(instance.exports.soma(2, 3)), assets: nomes };
}
```

`ctx.assets` existe sempre no runtime `script` (o host liga as portas do pacote). `list()` devolve nomes ordenados;
`bytes(name)` devolve `Uint8Array` ou `null` (nome fora do padrão rejeita). O `.wasm` entra no `.hestiapkg` pelo
empacotador (`npm run suplementos:empacotar`); `*.d.ts`, testes e `dist` continuam fora.

## 8. Painel webview (`ui.webview` + `webview: { entry }`)

O painel webview é declarado em `contributes.panels[]` com `webview: { entry }` (exatamente um entre `view` e
`webview`). Exige `ui.panels` **e** `ui.webview` (e não é permitido em `declarative`).

```json
{
  "capabilities": ["ui.panels", "ui.webview", "model.read", "model.write"],
  "contributes": {
    "panels": [
      {
        "id": "painel",
        "title": { "pt": "Meu painel", "en": "My panel" },
        "dock": "properties",
        "webview": { "entry": "ui/painel.html" }
      }
    ]
  }
}
```

- `entry`: caminho relativo do pacote, `.html` minúsculo, até 200 caracteres, sem `/` inicial, `\`, `..`, `?`, `#`,
  esquema ou caractere de controle. O HTML deve estar no pacote; os assets que ele referencia ficam no próprio pacote.
  O leitor de pacote (`PKG_ALLOWED_EXT` em `packages/io/src/pkg.ts`) aceita `html`, `css`, `js`, `mjs`, `json`, `svg`,
  `png`, `jpg`, `jpeg`, `gif`, `webp`, `md`, `txt` e `wasm`.
- Recursos relativos do HTML (relativos à pasta do `entry`): `<script src>` e `<link rel="stylesheet">` são
  **embutidos inline** pelo host; `<img src>` vira `data:` URL (png/jpg/jpeg/gif/webp/svg/bmp/ico). Não há rede.
- O iframe é montado com `sandbox="allow-scripts"` (origem opaca, sem formulários, popups, navegação do topo, sem
  acessar o app) e CSP restritiva:
  `default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; connect-src 'none'`.
  Por isso use botões/divs em vez de `<form>` para interação.
- A página recebe o objeto congelado `window.HestiaWebview` **antes** dos scripts da página:

```js
window.HestiaWebview = {
  protocol: 'hestia.webview/1',
  nonce: '...',
  // chama um método permitido no host; devolve Promise; erro tem .code
  call(method, params) { /* ... */ },
  // registra ouvinte de eventos empurrados pelo host: fn(topic, payload) -> unsubscribe
  onEvent(fn) { /* ... */ },
};
```

Exemplo de painel com tabela e chat (o HTML fica em `ui/painel.html`):

```html
<!doctype html>
<html lang="pt">
<head><meta charset="utf-8"><title>Painel</title></head>
<body>
  <table><thead><tr><th>Tipo</th><th>Qtd.</th></tr></thead><tbody id="tabela"></tbody></table>
  <div id="chat">
    <input id="pergunta" placeholder="Pergunte..."><button id="enviar">Enviar</button>
  </div>
  <pre id="resposta"></pre>
  <script>
    const api = window.HestiaWebview;
    api.call('plugin.call', { handler: 'resumo', args: [] }).then((tabela) => {
      document.getElementById('tabela').innerHTML = tabela
        .map((r) => `<tr><td>${r.kind}</td><td>${r.total}</td></tr>`).join('');
    });
    document.getElementById('enviar').onclick = async () => {
      const texto = document.getElementById('pergunta').value;
      const r = await api.call('plugin.call', { handler: 'conversar', args: [texto] });
      document.getElementById('resposta').textContent = r;
    };
  </script>
</body>
</html>
```

```js
// main.js: handlers chamados pelo painel via plugin.call
export async function resumo(ctx) {
  const p = await ctx.model.read();
  const cont = {};
  for (const e of Object.values(p.elements ?? {})) cont[e.kind] = (cont[e.kind] ?? 0) + 1;
  return Object.entries(cont).map(([kind, total]) => ({ kind, total }));
}

export async function conversar(ctx, texto) {
  // exemplo sem IA: no plugin real, uma permissão de rede (hoje reservada) ou processo externo faria a chamada
  return `Recebi: ${String(texto).slice(0, 200)}`;
}
```

**Métodos permitidos** em `call` (qualquer outro nome é `unknown_method`; cada método confere também sua capability,
além de `ui.webview`):

| Método | Exige | Parâmetros / retorno |
|---|---|---|
| `model.read` | `model.read` | sem parâmetros; devolve cópia do projeto |
| `model.apply` | `model.write` | `{ label: string (≤120), commands: [] }`; aplica lote atômico |
| `jobs.run` | `jobs.run` | parâmetros repassados ao provedor de jobs |
| `jobs.cancel` | `jobs.run` | `{ id }` (ou parâmetro do provedor) |
| `jobs.list` | `jobs.run` | lista tarefas do plugin |
| `events.subscribe` | `events.model` | assinatura de evento (forma do provedor) |
| `plugin.call` | `ui.webview` | `{ handler: string, args?: JsonValue[] (≤50) }`; chama o handler do script |

Observação de implementação atual: o provedor ligado em `supRuntime.ts` expõe `model.read`, `model.apply`,
`jobs.list`, `jobs.cancel` e `plugin.call`. `jobs.run` e `events.subscribe` estão na allowlist/protocolo, mas ainda
não têm handler no provedor do app (retornam `unavailable`).

Limites da ponte (`WEBVIEW_LIMITS`):

| Item | Limite |
|---|---|
| HTML do `entry` | 512 KiB |
| cada asset embutido | 2 MiB |
| total de assets embutidos | 4 MiB |
| requisição (`rpc.request`) | 1 MiB caracteres; JSON puro, profundidade 12 |
| resposta (`rpc.response`) | 8 MiB caracteres |
| evento (`event`) | 256 KiB caracteres |
| taxa | 30 requisições por 1000 ms por painel |
| em voo | 8 requisições simultâneas |
| timeout de RPC | 10 s |
| métodos/ids/tópicos | 64 caracteres; erro ≤ 200 caracteres |

Erros da ponte (`error.code`): `bad_message`, `bad_nonce`, `not_ready`, `unknown_method`, `forbidden`,
`invalid_params`, `too_large`, `rate_limited`, `too_many_inflight`, `timeout`, `unavailable`, `handler_error`,
`bad_result`, `disposed`. A página também recebe erros de RPC com `.code` e `.message` (cortada).

`onEvent(fn)` registra um ouvinte para mensagens `event { topic, payload }` que o host empurra (tópico no formato
`a.b` minúsculo, ≤ 64 caracteres); devolve a função de cancelamento. `ready` é enviado automaticamente ao carregar
(o host só aceita RPC depois do `ready`).

## 9. Comandos de escrita ampliados (`model.write`)

Regras gerais (todas as épocas):

- `ctx.model.apply(label, commands)` recebe um lote; o host valida cada comando contra a **lista branca**, confere
  ids novos emitidos por `ctx.model.newId`, ensaia numa cópia, roda `validateProject`, aplica tudo ou nada e grava
  **um** passo de desfazer com rótulo `<nome do plugin>: <label>`.
- Lote: até **5000** comandos e **8 MiB** de JSON; profundidade máxima 64; lote inválido devolve
  `{ ok: false, index, error }` (`index: -1` = lote todo recusado). `maxCommandsPerAction` do manifesto só reduz o
  teto.
- Ids novos de elementos, anotações, linhas de cortina etc. **precisam** vir de `ctx.model.newId(prefix)`
  (`prefix` `[a-z][a-z0-9]{0,15}`); ids inventados são recusados.
- Tipos e materiais só podem ser criados/editados sob o prefixo `<pluginId>:` do próprio plugin; o host força
  `pluginId`/`schema`/`version` dos comandos de dados.

Comandos adicionados/ampliados na plataforma (lista completa e campos em [10-referencia-da-api.md](10-referencia-da-api.md#4-comandos-permitidos-em-modelapply)):

### 9.1 DirectShape (`generic`)

`addGeneric` cria um objeto genérico com malha triangular em coordenadas de mundo; `updateGeneric` recebe
`{ id, patch }` (patch parcial, sem alterar `id`/`kind`/`order`). `genericIssue` valida: `kind: 'generic'`, nível
existente, `name` não vazio, `sourceClass` (classe IFC) não vazio, `predefinedType`/`objectType` texto se presentes,
`color` `#rrggbb`, `opacity` 0..1, `outline` com ≥3 pontos finitos, `ifcProperties` lista de `{ name, value, pset? }`
(valor texto/booleano/número finito), `mesh.positions` múltiplo de 3 e finito, `mesh.indices` múltiplo de 3 com
índices inteiros válidos no range dos vértices. `addGeneric` não aceita `order` no objeto (o host atribui).

```js
const id = await ctx.model.newId('gen');
const r = await ctx.model.apply('Meu plugin: tubo', [
  {
    type: 'addGeneric',
    generic: {
      id, kind: 'generic', levelId: 'lv_0', name: 'Tubo P-01', sourceClass: 'IfcPipeSegment',
      mesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] },
      color: '#336699', opacity: 0.8,
      ifcProperties: [{ pset: 'Pset_PipeCommon', name: 'Reference', value: 'P-01' }],
    },
  },
]);
```

### 9.2 Estruturais

- Criar: `addColumn` (`column`), `addBeam` (`beam`), `addFooting` (`footing`) — id novo emitido, nível e tipo
  existentes (`typeId` pode ser padrão do projeto ou um tipo criado sob `<pluginId>:`). Exemplo de pilar:
  `{ type: 'addColumn', column: { id, kind: 'column', typeId: 'ct_conc_20x40', levelId, baseOffset: 0, topLevelId: null, topOffset: 0, height: 2.8, at: { x: 0, y: 0 }, rotation: 0, mark: '', comments: '' } }`.
  Viga: `{ type: 'addBeam', beam: { id, kind: 'beam', typeId, levelId, a, b, sag: 0, zOffset: 0, justify: 'center', mark: '', comments: '' } }`.
  Sapata: `{ type: 'addFooting', footing: { id, kind: 'footing', typeId, levelId, at, rotation: 0, heightOffset: 0, eccentricityX: 0, eccentricityY: 0, columnId: null, mark: '', comments: '' } }`.
- Tipos: `upsertColumnType`, `upsertBeamType`, `upsertFootingType` (objeto do tipo com `id` sob `<pluginId>:`);
  `deleteColumnType`, `deleteBeamType`, `deleteFootingType` (recusa tipo em uso/último tipo).
- Também há comandos de terreno/lote/massa: `addTerrain`, `updateTerrain`, `addTerrainRegion`, `updateTerrainRegion`,
  `addLot`, `updateLot`, `addMass`, `updateMass`, `setTerrainRegionContorno`, `setMassSecoes`, `setMassArranjo`,
  `setLotContorno`, `editTerrainFontes`, `removeTerrainType`.

### 9.3 Anotações

Criam objetos com id novo (obtido por `ctx.model.newId`) e nível/vista; update recebe `{ id, patch }`, remove recebe
`{ id }` (mais `levelId`/`planId`/`sectionId` conforme o comando):

- `addDimension`/`updateDimension`/`removeDimension` (objeto `dimension`; exemplo mínimo: `{ id, a: {x,y}, b: {x,y}, offset: 0.5 }` + `levelId`).
- `addText`/`updateText`/`removeText` (`text`: `{ id, at, text, height, rotation }` + `levelId`).
- `addRoomSeparator`/`updateRoomSeparator`/`removeRoomSeparator` (`separator`).
- `addDetailLine`/`updateDetailLine`/`removeDetailLine` (`item`), `addDetailRegion`/`updateDetailRegion`/`removeDetailRegion` (`item`), `addTag`/`updateTag`/`removeTag` (`item`), `addSpot`/`updateSpot`/`removeSpot` (`item`), `addRevisionCloud`/`updateRevisionCloud`/`removeRevisionCloud` (`item`), `addSymbol`/`updateSymbol`/`removeSymbol` (`item`).
- Etiquetas de ambiente: `addRoomTag`, `updateRoomTag`, `removeRoomTag` (`tag`/`planId`).

### 9.4 Dados do plugin por elemento (comando)

`setElementPluginData` (`{ elementId, key, value }`) e `deleteElementPluginData` (`{ elementId, key }`) — mesmas
regras/limites de `ctx.data.element`; o host força `pluginId`, `schema` e `version`. O elemento precisa existir no
projeto ou no próprio lote.

### 9.5 Outros comandos já existentes na lista branca

Criar/atualizar/remover elementos nativos (`addWall`, `addCadDrawing`, `addOpening`, `addFloor`, `addSlab`, `addRoof`,
`addCeiling`/`addCeilings`, `addRoom`, `addStair`, `addRamp`, `addGuardaCorpo`, updates/removes correspondentes),
`updateElements`, `deleteElements`, `transform` (com `copy.idMap` se copiar), `splitWall`, `setJoin`, `setWallEnds`,
`setOpeningHost`, `setOpeningPlane`, `setElementLevel`, `setFacePaint`, `removeFacePaint`, `detachOutline`,
`relinkOutline`, `detachCeilingRoom`, `relinkCeilingRoom`, `duplicateCeilingType`, comandos de parede cortina
(`addGridLine`, `moveGridLine`, `lockGridLine`, `removeGridLine`, `removeSegment`, `restoreSegment`, `setLineMullion`,
`clearLineOverride`, `setCellPanel`, `clearCellOverride`, `normalizarSobrescritas`, `setCellOpening`,
`updateCellOpening`, `removeCellOpening`, `setCurtainHost`, `clearCurtainHost`), upserts/desletes de tipos
(`upsertWallType`, `upsertCeilingType`, `upsertRoofType`, `upsertStairType`, `upsertRampType`, `upsertSlabType`,
`upsertFloorType`, `upsertOpeningType`, `upsertTipoGuardaCorpo`, `upsertMullionType`, `upsertCurtainPanelType`,
`upsertMaterial`, `upsertPerfilNorma`, `upsertTerrainType` e seus `delete*`/`removeTerrainType`) e
`setPluginData`/`deletePluginData` (prefira `ctx.data`).

Fora da lista branca: apagar níveis, importar em massa, mexer nos dados de outro plugin, alterar `order`/`id`/`kind`
por patch etc. A lista viva é `PLUGIN_ALLOWED_COMMANDS` em `packages/model/src/pluginCommands.ts`.

## 10. Receitas prontas

### 10.1 Criar um exportador (usa `project` + `scene`)

Manifesto (recorte):

```json
{
  "capabilities": ["model.read", "scene.read", "io.export"],
  "limits": { "timeoutMs": 30000, "memoryMiB": 128 },
  "contributes": {
    "exporters": [
      { "id": "csv-cena", "title": { "pt": "Cena em CSV", "en": "Scene as CSV" },
        "extension": "csv", "mime": "text/csv", "handler": "exportarCena" }
    ]
  }
}
```

```js
export async function exportarCena(ctx, { project, scene, fileName }) {
  if (!scene) throw new Error('Conceda "Ler a cena" para exportar a cena tesselada.');
  const linhas = ['id,kind,vertices,triangulos'];
  for (const e of scene.entities) {
    const v = e.mesh ? Math.floor(e.mesh.positions.length / 3) : 0;
    const t = e.mesh ? Math.floor(e.mesh.indices.length / 3) : 0;
    linhas.push([e.id, e.kind, v, t].join(','));
  }
  return { data: linhas.join('\n') + '\n', name: fileName }; // ou só o texto/Uint8Array
}
```

Referência completa: `plugins-exemplo/exportar-ingetrazo/` (malhas, polígonos fundidos, materiais, texturas via
`ctx.scene.texture`, tags IFC e ZIP). Sem `scene.read`, o input não contém `scene`; o exportador não deve ligar `ctx.scene`
se não recebeu a permissão.

### 10.2 Ler a cena e gerar arquivo com `ctx.fs.save` (streaming)

Para arquivos maiores que 64 MiB (até 512 MiB) use `ctx.fs`, que grava em blocos mediados pelo usuário:

```json
{ "capabilities": ["scene.read", "io.file", "ui.commands", "ui.ribbon"] }
```

```js
export async function salvarResumo(ctx) {
  if (!ctx.scene) return 'Falta a permissão "Ler a cena".';
  const cena = await ctx.scene.read();
  const linhas = cena.entities.map((e) => `${e.kind}\t${e.id}\t${e.name ?? ''}`);
  const r = await ctx.fs.save('cena.tsv', linhas.join('\n'), 'text/tab-separated-values');
  return { title: { pt: 'Cena', en: 'Scene' }, message: { pt: `Salvo em ${r.name}`, en: `Saved as ${r.name}` } };
}

// streaming manual (blocos de até 8 MiB; o atalho `save` fatia em 2 MiB)
export async function salvarGrande(ctx, gerarBlocos) {
  const sessao = await ctx.fs.saveBegin({ name: 'grande.bin', mime: 'application/octet-stream' });
  if (!sessao) return 'Cancelado pelo usuário';
  try {
    for await (const bloco of gerarBlocos()) await ctx.fs.saveChunk(sessao.id, bloco);
    return (await ctx.fs.saveEnd(sessao.id)).name;
  } catch (e) {
    await ctx.fs.saveAbort(sessao.id).catch(() => {});
    throw e;
  }
}
```

Exemplos prontos no repositório: `plugins-exemplo/cena-resumo/` (lê `ctx.scene` e devolve contagens) e
`plugins-exemplo/relatorio-html/` (lê `ctx.model` e salva um HTML com `ctx.fs.save`).

### 10.3 Painel webview com tabela/chat

Use o manifesto da [§8](#8-painel-webview-uiwebview--webview--entry), com `plugins-exemplo` de base. Para carregar a
tabela sem chamar `plugin.call`, a própria página pode usar `window.HestiaWebview.call('model.read')` se tiver
`model.read`; para transformar os dados no script (e futuramente chamar IA), `plugin.call` é o caminho. O retorno de
`plugin.call` precisa ser **JSON puro** (até 8 MiB caracteres); valide/deduza tamanho antes de responder para não
estourar `too_large`. O painel aparece à direita (recolhível) quando a seleção satisfaz `when` (se declarado) e o
suplemento está ativo com as permissões concedidas.

### 10.4 Verificação reativa (updater transacional)

Manifesto: `capabilities: ["events.model", "model.read", "model.write", "plugindata.rw"]`. No `activate(ctx)`, assine
`model.commit` e devolva comandos. Exemplo: quando um commit do usuário cria/altera paredes, grava no dado do elemento
o número da versão vista e uma marca; a reação é um único passo de desfazer e não gera eco:

```js
export async function activate(ctx) {
  if (!ctx.events || !ctx.model?.read) return;
  ctx.events.on('model.commit', async (change) => {
    if (change.origin !== 'user' && change.origin !== 'remote') return;
    const ids = change.touchedIds ?? [];
    if (!ids.length) return;
    const projeto = await ctx.model.read();
    const paredes = ids.filter((id) => projeto.elements?.[id]?.kind === 'wall');
    if (!paredes.length) return;
    return {
      label: 'registrar revisão das paredes',
      commands: paredes.map((id) => ({
        type: 'setElementPluginData', elementId: id, key: 'revisao', value: change.version,
      })),
    };
  });
}
```

Boas práticas: trate `undo`/`redo`/`load` como não reativos (o host já ignora por padrão); nunca espere que a reação
dispare para o próprio plugin; evite reações em cascata (limite de profundidade 8 e 20/s); para cálculos pesados use
`ctx.jobs`.

### 10.5 Tarefa em segundo plano com progresso e cancelamento

Manifesto: `capabilities: ["jobs.run", "model.read", "ui.commands"]`, contribuição de comando chamando `iniciar`.
Use o exemplo da [§6](#6-ctxjobs--tarefas-em-segundo-plano). Coloque `await new Promise((r) => setTimeout(r, 0))` no
laço para o Worker processar mensagens; verifique `signal.aborted`; reporte progresso com `progress({ done, total })`.
O usuário acompanha na barra de status e pode cancelar (o `signal` é abortado). Se precisar do resultado depois,
guarde-o em `ctx.data` ou logue — o handler inicial não deve ficar bloqueado em `job.done` num `timeoutMs` curto.

### 10.6 Plugin com `.wasm`

Estrutura de pasta:

```
meu-wasm/
├── manifest.json          (runtime script, entry main.js; capabilities vazias ou só ui.*)
├── main.js
└── wasm/calc.wasm         (cabeçalho 00 61 73 6d 01 00 00 00; ≤ 8 MiB)
```

```json
{
  "manifestVersion": 2, "id": "com.exemplo.wasm", "name": "Calculadora WASM",
  "version": "1.0.0", "hestiaApi": "1.0", "runtime": "script", "entry": "main.js",
  "capabilities": ["ui.commands"],
  "contributes": { "commands": [{ "id": "somar", "title": "Somar", "run": { "type": "handler", "ref": "somar" } }] }
}
```

```js
export async function somar(ctx) {
  const bytes = await ctx.assets.bytes('wasm/calc.wasm'); // sem permissão extra; asset do próprio pacote
  if (!bytes) throw new Error('wasm/calc.wasm ausente no pacote');
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return { message: `2 + 3 = ${instance.exports.soma(2, 3)}` };
}
```

Valide com `npm run suplementos:empacotar -- --validar <pasta>`; limites e erros em [12-wasm.md](12-wasm.md).

## 11. Fluxo de autoria com IA (ou pessoa)

1. **Criar a pasta** a partir do template comentado (`sdk/template/`):

   ```bash
   npm run suplementos:novo -- com.minhaempresa.meu-plugin --nome "Meu plugin"
   ```

   Gera `suplementos-autor/meu-plugin/` com `manifest.json`, `main.js`, `README.md` e `hestia-plugin.d.ts` (tipos para
   o editor; não vai para o pacote). Use `// @ts-check` e
   `/** @param {import('./hestia-plugin').HestiaContext} ctx */` nos handlers.

2. **Pedir o mínimo de capabilities** para o que o plugin faz (tabela da §1) e declarar cada handler em
   `contributes` (`ref`/`handler`/`onCommit` precisa bater com uma função exportada em `main.js`). Regras do script:
   - roda em Worker sem DOM, sem rede, sem `fetch`/WebSocket/IndexedDB; toda porta de `ctx` é **assíncrona** (`await`);
   - só existem as portas concedidas — teste `if (!ctx.scene)` etc. e devolva uma mensagem clara;
   - proibido `eval`/`new Function`; não registre dados do modelo no log (`ctx.log` é visível no gerenciador);
   - dados persistentes vão em `ctx.data`/`ctx.data.element` (não em estado global do Worker, que é recriado em
     restart/falha);
   - o handler de ação devolve texto, `{ title?, message }` (textos `{ pt, en }`) ou JSON; `null`/`undefined` não
     abre caixa; proposta de lote de IA segue `{ proposal: { label, commands, note? } }` (o host ensaia e mostra
     prévia; só aplica após confirmação).

3. **Testar sem abrir o app** com o testkit (`sdk/testkit.ts`; exemplo em `tests/sdk.test.ts`):

   ```ts
   import { carregarPasta, criarTeste } from '../../sdk/testkit.ts';

   const sup = carregarPasta('suplementos-autor/meu-plugin');
   const t = await criarTeste(sup, { grants: ['model.read', 'ui.commands'] });
   await t.call('ola', { /* valores */ });
   console.log(t.store.project);   // efeito no projeto em memória
   console.log(t.lotes);           // cada model.apply e o resultado do host
   console.log(t.logs, t.registry, t.temPermissao('model.write'));
   t.fechar();
   ```

   O testkit valida o manifesto com o mesmo validador do app, roda o script no runtime real de Worker (em memória),
   simula `model`/`data` com lista branca, atomicidade e portão de permissões, e expõe `store`, `lotes`, `logs`,
   `dados()`, `dadosSomenteLeitura()`, `registry` e `temPermissao()`. Ele também simula `scene`, `fs` (com
   `arquivosSalvos`), `jobs`, `events` (com `aplicar`/`aguardarEventos`), `overlay`, `assets` e `geometry` básico;
   exemplos em `tests/testkitPlataforma.test.ts`. O que não é simulado (UI/webview/rede, fila/timeout de jobs, faces/kernel
   2D padrão) continua sendo testado no app/integração (`apps/web/src/plugins/platform.integration.test.ts`).
   Guia de autoria com IA e receitas em [18-autoria-com-ia.md](18-autoria-com-ia.md).

4. **Validar e empacotar** com o validador do app:

   ```bash
   npm run suplementos:empacotar -- --validar com.minhaempresa.meu-plugin
   npm run suplementos:empacotar -- com.minhaempresa.meu-plugin
   ```

   O argumento pode ser o caminho da pasta ou o nome dentro de `plugins-exemplo/`. `--validar` só confere e sai com
   código 1 se houver erro; sem `--validar` gera `<pasta>/dist/<nome>.hestiapkg`. Ficam fora do pacote `*.d.ts`,
   `*.test.*`, `testes/`, `node_modules`, `dist`, `.git` e arquivos ocultos. Tipos aceitos hoje pelo leitor de pacote:
   `json`, `js`, `mjs`, `html`, `css`, `svg`, `png`, `jpg`, `jpeg`, `gif`, `webp`, `md`, `txt`, `wasm`.

5. **Exemplos do repositório** (`plugins-exemplo/`): `contador-portas` (model.read + commands/ribbon),
   `grade-de-paredes` (dialogs/tools/panels), `csv-paredes` (exporters/importers), `verificacoes-quantitativos`
   (declarative checks/schedules), `materiais-exemplo`, `familias-exemplo`, `assistente-ia` e `assistente-ambientes`
   (ações e proposta com prévia), `cotas-por-lado` (actions.contribute), `exportar-ingetrazo` (scene.read + io.file + jobs.run + janela),
   **`cena-resumo`** (novo: lê `ctx.scene` e reporta contagens) e **`relatorio-html`** (novo: gera HTML com
   `ctx.fs.save`).

**Atalho — plugin de arquivo único:** para um plugin `script` simples, dá para escrever só um `.js`/`.mjs` com o
manifesto JSON num bloco `/* @hestia-plugin ... */` no topo (sem `manifestVersion`/`runtime`/`entry`/`version`/`name`
explícitos) e empacotar/validar com `npx vite-node scripts/suplementos-unico.mts -- <arquivo.js> [--saida <caminho>] [--validar]`.
O pacote gerado contém `manifest.json` + `main.js` e é aceito pelo testkit e pelo app; formato, defaults, erros e
limitações (sem assets/README/imports relativos) em [17-arquivo-unico.md](17-arquivo-unico.md).

Checklist rápido antes de publicar:

- [ ] `id` reverso-DNS estável, `version` semver, `hestiaApi: "1.0"`, `runtime` correto.
- [ ] cada capability necessária está no manifesto **e** na dependência certa (`model.write`→`model.read`, etc.);
- [ ] todo handler citado no manifesto existe em `main.js`; nenhuma porta usada sem capability correspondente;
- [ ] lote de escrita limitado, ids de `ctx.model.newId`, tipos sob `<pluginId>:` e nada fora da lista branca;
- [ ] mensagens em `{ pt, en }` e `README.md` explicando por que cada permissão é pedida;
- [ ] `npm run suplementos:empacotar -- --validar <pasta>` sem erros;
- [ ] teste no testkit para a lógica de modelo/dados e teste manual/integração para cena/arquivo/eventos/jobs/webview.

## 12. Ainda não exposto / Ondas seguintes

- **Geometria e overlay (Onda 3, implementados):** `ctx.geometry` (`bbox`, `mesh`, `inBox`, `raycast`, `faceList`,
  `face`; kernel 2D `union`/`difference`/`intersection`/`offset`/`closeGaps`/`area` só com `geometry.kernel`) e
  `ctx.overlay` (`set`/`update`/`clear`; `view.overlay`) estão expostos ao runtime `script`. Detalhes em
  [11-plataforma.md](11-plataforma.md) e [15-overlay.md](15-overlay.md); o kernel é 2D (sem booleanas 3D nem fillet).
- **`net.fetch` é reservado:** continua recusado em todos os runtimes; script não acessa a rede. Para integrar um
  modelo de IA/serviço externo hoje, use um suplemento `external` com token de pareamento ([07](07-pareamento-por-token.md)).
- **Sem tipos novos de elemento:** plugins não criam `kind` novo; geometria gerada entra como `generic` (DirectShape)
  com `sourceClass` IFC e propriedades, e dados próprios por elemento vão em `ctx.data.element` (ou `setElementPluginData`).
- **Renderizador externo:** `camera.read`, `camera.write`, `overrides.write` e `events.subscribe` continuam exclusivos
  do runtime `external` (renderizador); `scene.read` já está disponível também no `script`.
- **Webview:** o protocolo `hestia.webview/1` é estável; os métodos `jobs.run`/`events.subscribe` estão na allowlist
  do manifesto/protocolo, mas o provedor atual do app ainda não os liga (retornam `unavailable`). O canal `onEvent`
  está pronto no bootstrap; o empurrão de eventos pelo host depende da evolução da UI. O leitor de pacote já aceita a
  página `.html` e assets `css`/imagens do painel.
- **Limites/SDK:** `sdk/hestia-plugin.d.ts` já traz os tipos de `ctx.geometry`, `ctx.overlay`, `ctx.events`,
  `ctx.jobs`, `ctx.assets` e `ctx.fs`.
- **Ondas 4 e 5:** a Onda 4 entregou testkit completo, plugin de arquivo único (`17-arquivo-unico.md`), skill de
  autoria com IA (`18-autoria-com-ia.md`) e o plugin-vitrine de análise estrutural (`16-analise-estrutural.md`). A
  Onda 5 é endurecimento contínuo: revisão de segurança/limites, performance, catálogo/assinatura. Veja
  [11-plataforma.md](11-plataforma.md).
