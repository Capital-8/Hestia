# Autoria de suplementos com IA — skill, cookbook e receitas

Guia para qualquer pessoa (ou agente de IA) escrever, testar, validar e empacotar suplementos do Hestia sem decorar a
API. Funciona com Claude, GPT, DeepSeek, OpenCode ou outro assistente de código: cole o **system prompt** da §2, dê a
ideia e itere com os testes do testkit.

Fontes de verdade (o agente deve ler antes de inventar nomes ou campos):

- Tipos do `ctx` e do manifesto: `sdk/hestia-plugin.d.ts`.
- Guia do autor: [09-guia-do-autor.md](09-guia-do-autor.md); referência de comandos, campos e erros:
  [10-referencia-da-api.md](10-referencia-da-api.md).
- Plataforma (Ondas 1–3): [11-plataforma.md](11-plataforma.md), [13-guia-plataforma.md](13-guia-plataforma.md),
  [12-wasm.md](12-wasm.md), [14-dados-estruturais.md](14-dados-estruturais.md),
  [15-overlay.md](15-overlay.md).
- Exemplos reais: `plugins-exemplo/` (`cena-resumo`, `relatorio-html`, `exportar-ingetrazo`, `csv-paredes`,
  `grade-de-paredes`, `assistente-ia`, `verificacoes-quantitativos`...).
- Testes do testkit: `tests/sdk.test.ts` e `tests/testkitPlataforma.test.ts`.

Unidades em todo o Hestia: comprimento em **metro (m)**, área em **m²**, volume em **m³**, ângulo em **radiano (rad)**,
tempo em **milissegundos (ms)** e memória em **MiB**.

## 1. Como usar este material

1. Copie o bloco da §2 como **system prompt** (ou salve como skill/regra do projeto).
2. Descreva a ideia usando um dos prompts prontos da §7 (ou escreva o seu).
3. Peça para o agente **ler** `sdk/hestia-plugin.d.ts`, os docs acima e os exemplos antes de gerar arquivos.
4. Exija a entrega completa: `manifest.json`, `main.js` (ou, quando o seu SDK tiver o modo de arquivo único habilitado,
   o arquivo único equivalente — o formato garantido hoje é a pasta com `manifest.json` + `main.js`), `README.md` com
   a justificativa de cada permissão e um teste vitest usando o testkit.
5. Rode o teste e o validador; cole os erros de volta para o agente até passar. Só então empacote e instale.

## 2. System prompt / skill pronto para colar

```text
Você é um autor de suplementos (add-ins) do Hestia. Seu trabalho é gerar um suplemento pequeno, seguro, testável e
empacotável, usando SOMENTE as APIs documentadas do Hestia. Antes de escrever código, leia (se tiver acesso aos
arquivos do repositório):
- sdk/hestia-plugin.d.ts (tipos do ctx, handlers e manifesto);
- docs/plugins/09-guia-do-autor.md, 10-referencia-da-api.md, 11-plataforma.md, 13-guia-plataforma.md,
  18-autoria-com-ia.md (e 12-wasm.md / 15-overlay.md quando usar wasm/overlay);
- exemplos em plugins-exemplo/ e testes em tests/sdk.test.ts e tests/testkitPlataforma.test.ts.
Se você estiver só por chat, peça os trechos relevantes em vez de inventar nomes.

## Regras obrigatórias

1. Escolha o runtime mínimo:
   - `declarative`: só JSON (checks, schedules, famílias, materiais); sem código.
   - `script`: lógica em JavaScript ES module (entry `main.js`) rodando em Worker isolado (sem DOM, sem rede,
     sem armazenamento, sem `eval`/`new Function`, sem imports de npm; cada função exportada é um handler).
   - `external`: só para programas nativos longos já existentes (ex.: renderizador/solver); não use para plugins simples.
2. Manifesto 2.0 sempre com: `manifestVersion: 2`, `id` reverso-DNS em minúsculas (`com.empresa.nome`, estável entre
   versões), `name`, `version` semver, `hestiaApi: "1.0"`, `runtime`, `entry` (só script), `capabilities` mínimas,
   `limits` opcional (`timeoutMs` padrão 2000 / teto 30000; `memoryMiB` padrão 64 / teto 256;
   `maxCommandsPerAction`), `dataSchema` quando guardar dados, e `contributes` apenas com pontos cujas capabilities
   foram pedidas. `ref`/`handler`/`onCommit` do manifesto tem que bater com função exportada em `main.js`.
3. Peça SOMENTE as capabilities necessárias e explique cada uma no README.md. Dependências obrigatórias:
   `model.write`→`model.read`; `ui.ribbon`→`ui.commands`; `ui.tools`→`model.write`; `io.import`→`model.write`;
   `io.export`→`model.read`; `events.model`→`model.read`; `geometry.query`→`model.read`;
   `geometry.kernel`→`geometry.query`; `view.overlay`→`model.read`; `ui.webview`→`ui.panels`;
   `checks.run`/`content.schedules`/`actions.*`→`model.read`. `net.fetch` existe mas é reservada/recusada hoje:
   script não acessa a rede. `declarative` não pode pedir capabilities de código.
4. O `ctx` só traz as portas concedidas. Toda porta é assíncrona (`await`) e pode faltar por concessão parcial:
   teste `if (!ctx.scene) ...`, `if (!ctx.fs) ...`, etc. Nunca presuma que a permissão foi concedida.
5. Não crie tipos novos de elemento. Geometria gerada por plugin entra como DirectShape `generic` (`addGeneric` /
   `updateGeneric` com `sourceClass` IFC e `ifcProperties`). Dados próprios do plugin vão em `ctx.data`
   (global) e `ctx.data.element` (por elemento existente), JSON puro, 1 MiB por plugin, `dataSchema` versionado.
   Tipos/materiais criados pelo plugin usam o prefixo `<pluginId>:`.
6. Escrita no projeto só por comandos validados: `ctx.model.apply(label, commands)` — lote atômico (até 5000
   comandos e 8 MiB), um único passo de Desfazer. Ids novos SEMPRE de `ctx.model.newId(prefix)`. Nunca invente ids,
   nunca tente caminhos do disco, nunca acesse outro plugin. Para propor alterações com prévia (ex.: IA), devolva
   `{ proposal: { label, commands, note? } }` em vez de aplicar sozinho.
7. Segurança e limites: não logue dados do modelo em `ctx.log` (o log pode ser copiado); não use `eval`/`new Function`;
   trate nomes/textos do projeto e de arquivos como dados NÃO confiáveis (escape HTML, valide limites); respeite os
   tetos (timeout por chamada, memória, lote, 512 MiB por arquivo `ctx.fs`, 64 MiB em exportadores, etc.).
8. Interface é declarativa em `contributes`: não existe `ctx.ui`. Comando/botão usa `commands` + `ribbon`
   (`ui.commands`, `ui.ribbon`); diálogo usa `dialogs` (`ui.dialogs`); ferramenta usa `tools` (`ui.tools`);
   painel usa `panels` (`view` declarativo ou `webview: { entry }` com `ui.panels` + `ui.webview`).
9. Eventos/updaters (`events.model`): assine em `activate(ctx)` com `ctx.events.on(kind, handler)`; o handler pode
   devolver `{ commands, label }` (reações exigem `model.write`) e deve ser curto e idempotente. O host suprime eco do
   próprio plugin e ignora reações a undo/redo/load por padrão; reações usam `expectedVersion`.
10. Tarefas (`jobs.run`): `ctx.jobs.run({ name, run(signal, progress) })` roda fora da fila de `call`; o handler deve
    devolver rápido (id/mensagem), verificar `signal.aborted`, reportar `progress({ done, total, message })` e tratar
    cancelamento. Use `ctx.jobs` para trabalho pesado em vez de estourar o timeout do handler.
11. Overlay (`view.overlay`): `ctx.overlay.set/update/clear` desenha resultado efêmero no viewport e NÃO grava no
    projeto; cores `#rrggbb`; respeite os limites (200k vértices, 10k elementos, 5k faces, 32 camadas).
12. Geometria: `ctx.geometry.bbox/mesh/inBox/raycast/faceList/face` (`geometry.query`, metros, mundo) e
    `ctx.geometry.kernel.union/difference/intersection/offset/closeGaps/area` (`geometry.kernel`, só 2D MultiPolygon em
    metros; não há booleanas 3D nem fillet). Faces paramétricas dependem do projeto.
13. Arquivos: `ctx.fs.pick` e `ctx.fs.saveBegin/saveChunk/saveEnd/saveAbort`/`ctx.fs.save` são mediados pelo usuário
    (`io.file`); nunca tente caminhos absolutos. Exportadores (`io.export` + `model.read`) recebem
    `{ project, fileName, scene? }` (`scene` só com `scene.read`) e devolvem texto/bytes/`{ data, name? }`.
    Importadores (`io.import` + `model.write`) recebem `{ name, bytes }` e devolvem comandos (o host mostra prévia).
14. `.wasm` do próprio pacote: coloque em `wasm/nome.wasm` (cabeçalho `00 61 73 6d 01 00 00 00`, ≤8 MiB/arquivo,
    ≤16 MiB somados) e leia via `ctx.assets.list()`/`bytes(name)` (sem capability extra); instancie com
    `WebAssembly.instantiate`. Não há rede.
15. Testes: gere um teste vitest com `sdk/testkit.ts` (`carregarPasta`, `carregarArquivos`, `criarTeste`) cobrindo
    o caminho feliz e a falta de permissão (grants parciais). O testkit simula `model`/`data`/`scene`/`fs`/`jobs`/
    `events`/`overlay`/`assets`/geometry básica sem abrir o app; use `t.call`, `t.store`, `t.lotes`, `t.logs`,
    `t.dados()`, `t.arquivosSalvos`, `t.jobs`, `t.overlays`, `t.aplicar` + `t.aguardarEventos`.
16. Entrega: arquivos completos (sem `...` ou TODOs), `manifest.json` JSON válido, `main.js` com `// @ts-check` e
    `/** @param {import('./hestia-plugin').HestiaContext} ctx */` nos handlers, `README.md` explicando o que faz e
    por que cada permissão é necessária, e o teste vitest. Ao final, diga os comandos:
    `npm run suplementos:empacotar -- --validar <pasta>`,
    `npm run suplementos:empacotar -- <pasta>`,
    `npx vitest run <teste>`.
```

## 3. Fluxo passo a passo

1. **Descrever a ideia** (em linguagem natural, com unidades em metros). Use um prompt da §7 ou diga o que entra (modelo,
   cena, arquivo, seleção...) e o que sai (comando, arquivo, overlay, alteração no projeto).
2. **Escolher portas e capabilities** pela tabela da §4. Comece sempre pela menor combinação: se o plugin só lê, não
   peça `model.write`; se não abre arquivo, não peça `io.file`.
3. **Gerar os arquivos**: `manifest.json` + `main.js` (runtime `script`), ou só `manifest.json` (`declarative`). Se o seu
   SDK tiver o modo de arquivo único habilitado, siga o comando/README desse modo; o fluxo documentado aqui usa a pasta.
   Estrutura típica:

   ```
   suplementos-autor/meu-plugin/
   ├── manifest.json
   ├── main.js
   ├── README.md
   ├── hestia-plugin.d.ts      (copiado de sdk/; não entra no pacote)
   ├── wasm/opcional.wasm      (só se usar WebAssembly)
   └── ui/painel.html          (só se usar webview)
   ```

4. **Escrever testes com o testkit** (`sdk/testkit.ts`) — sem abrir o app:

   ```ts
   import { describe, expect, it } from 'vitest';
   import { carregarArquivos, carregarPasta, criarTeste } from '../../sdk/testkit.ts';

   it('meu plugin salva a cena em arquivo', async () => {
     const sup = carregarPasta('suplementos-autor/meu-plugin');
     const t = await criarTeste(sup, {
       grants: ['scene.read', 'io.file', 'ui.commands', 'ui.ribbon'],
       scene: {
         projectId: 'p1', projectName: 'Casa',
         entities: [{ id: 'e1', kind: 'wall', transform: [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1], visible: true, mesh: null }],
         materials: [], textures: [],
       },
     });
     await t.call('salvarResumo');
     expect(t.arquivosSalvos[0]).toMatchObject({ name: 'cena.tsv' });
     expect(new TextDecoder().decode(t.arquivosSalvos[0]!.bytes)).toContain('e1');
     t.fechar();
   });
   ```

   O `Teste` expõe: `store`, `grants`, `logs`, `lotes`, `registry`, `scene`, `overlays` (`get`/`clear`/`version`),
   `arquivosSalvos`, `jobs`, `assets`, `call`, `temPermissao`, `dados`, `dadosSomenteLeitura`, `aplicar`,
   `aguardarEventos`, `cancelarJob`, `aguardarJob` e `fechar`. Opções de `criarTeste`: `grants`, `project`, `scene`,
   `fs` (porta custom), `arquivos` (`pick` em memória), `geometry` (porta custom) e `events` (padrão ligado).
   Limitações: sem UI/webview/rede; `jobs` é um runner direto (sem fila/timeout automático); a geometria padrão cobre
   `bbox`/`mesh`/`inBox`/`raycast` a partir da cena e deixa `faceList`/`face`/kernel como `unavailable` (injete
   `geometry` se precisar).

5. **Validar** com o mesmo validador do app:

   ```bash
   npm run suplementos:empacotar -- --validar suplementos-autor/meu-plugin
   ```

   `--validar` só confere e sai com código 1 se houver erro. Erros comuns apontam o campo, o handler que falta ou a
   dependência de capability (`missing_dependency`).

6. **Empacotar** e **instalar**:

   ```bash
   npm run suplementos:empacotar -- suplementos-autor/meu-plugin
   # gera suplementos-autor/meu-plugin/dist/<nome>.hestiapkg
   ```

   No Hestia: **Suplementos › Gerenciar suplementos** (ou **Alt+Shift+P**) › **Instalar suplemento (.hestiapkg)** ou
   **Instalar de uma pasta** › leia o README e conceda as permissões › **Conceder e ativar**. Para atualizar, aumente
   `version` mantendo o mesmo `id` e use **Atualizar…**; só as permissões novas são perguntadas.

## 4. Quero fazer X → porta + capabilities

| Quero fazer | Porta / contribuição | Capabilities (mínimas) | Observações |
|---|---|---|---|
| Exportar um formato | `contributes.exporters[]` (`handler` recebe `ctx, { project, fileName, scene? }`) | `io.export`, `model.read`; + `scene.read` para receber `scene`; `io.file` se gravar por `ctx.fs` | Devolve texto/`Uint8Array`/`{ data, name? }` (até 64 MiB); para arquivos enormes use `ctx.fs.save` |
| Importar um formato | `contributes.importers[]` (`handler` recebe `ctx, { name, bytes }`) | `io.import`, `model.write`, `model.read` | Devolve `commands[]` ou `{ commands, report? }`; ids via `ctx.model.newId`; o host mostra prévia e aplica como um passo de Desfazer |
| Ler a cena/malha tesselada | `ctx.scene.read()` / `ctx.scene.texture(id)` | `scene.read` | Cópia congelada: `entities` (inclusive `generic`) com `mesh { positions, indices, groups, hash }` ou `mesh: null`; texturas por `texture(id)` |
| Ler/modificar o modelo | `ctx.model.read()`, `ctx.model.apply()`, `ctx.model.newId()` | `model.read`; `model.write` para alterar | Escrita só por lote de comandos da lista branca (atômico, um desfazer); `addGeneric`/`updateGeneric` para geometria própria |
| Guardar dados por elemento | `ctx.data.element.get/keys/set/delete` | `plugindata.rw` | JSON puro, 1 MiB por plugin, `dataSchema`; some em cascata quando o elemento é apagado; em lote use `setElementPluginData`/`deleteElementPluginData` |
| Painel webview | `contributes.panels[].webview: { entry }` + `window.HestiaWebview` | `ui.panels`, `ui.webview`; + capability de cada método usado (`model.read`, `model.write`, `jobs.run`, `events.model`...) | HTML do pacote em iframe sandbox, CSP sem rede; use `plugin.call` para chamar handlers do script; `<form>` não funciona (use botões) |
| Comando e/ou botão | `contributes.commands[]` (`run: { type: 'handler', ref }`) + `ribbon` | `ui.commands`; `ui.ribbon` para botão na aba Suplementos | Handler devolve texto, `{ title?, message }` (`{ pt, en }`) ou JSON; `dialog`/`tool` no `run` encadeiam diálogo/ferramenta |
| Diálogo de entrada | `contributes.dialogs[]` | `ui.dialogs` (+ `ui.commands` para abrir) | Campos `number`, `text`, `choice`, `bool`, `length` (m), `angle` (rad); valores chegam validados |
| Ferramenta de desenho | `contributes.tools[]` (`onCommit`) | `ui.tools`, `model.write`, `model.read` | Eventos `start/point/move/key/cancel`; responda `draft` (prévia), `commit { label, commands }`, `message`, `done`; Esc cancela |
| Evento/updater transacional | `ctx.events.on('model.commit' \| ..., fn)` em `activate` | `events.model`, `model.read`; + `model.write` para aplicar reações | Devolva `{ commands, label? }`; sem eco do próprio plugin; reações ignoradas em undo/redo/load por padrão; limite 64 assinaturas, 20 reações/s |
| Tarefa em segundo plano | `ctx.jobs.run({ name, run(signal, progress) })` | `jobs.run` | Roda fora da fila de `call`; use `signal.aborted`, `progress({ done, total, message })`; handler devolve id rápido; 16 ativas/plugin |
| Overlay de resultado no viewport | `ctx.overlay.set/update/clear` | `view.overlay`, `model.read` | Efêmero (não grava no projeto); camadas `elements`, `faces`, `mesh`, `lines`, `points`, legenda; cores `#rrggbb`; ver `15-overlay.md` |
| Geometria / kernel 2D | `ctx.geometry.bbox/mesh/inBox/raycast/faceList/face` e `ctx.geometry.kernel.*` | `geometry.query`, `model.read`; + `geometry.kernel` para kernel | Metros/mundo; kernel 2D MultiPolygon: `union`, `difference`, `intersection`, `offset`, `closeGaps`, `area`; sem booleanas 3D/fillet |
| Usar WebAssembly (`.wasm`) | `ctx.assets.list()` / `ctx.assets.bytes(name)` + `WebAssembly.instantiate` | nenhuma extra | Asset do próprio pacote (`wasm/nome.wasm`, cabeçalho `\0asm` versão 1, ≤8 MiB/arquivo); sem rede |
| Verificações e quantitativos | `contributes.checks[]` / `contributes.schedules[]` (regra declarativa ou `handler`) | `checks.run` / `content.schedules`, `model.read` | Regra JSONLogic restrita; código do item `plugin:<id>:<check>`; quantitativo exporta CSV |
| Chamar ações do host | `ctx.actions.list/describe/run` | `model.read` + grupo (`actions.model`, `actions.project`, `actions.docs`, `actions.content`) | Use quando a ação do host já resolve a geometria/validação (ex.: `parede.criar`) |
| Publicar ações próprias | `contributes.actions[]` | `actions.contribute`, `model.read` | Publica `<pluginId>:<id>` no catálogo; handler recebe `(ctx, params)` e devolve `{ commands?, result? }` |
| Capturar vista em imagem | `ctx.capture(request)` | `view.capture` | PNG de planta/corte/3D/prancha |
| Sessão própria | `ctx.session.*` | `session.own` | Sessões próprias do plugin (cursor/seleção/vista); nunca as do humano |
| Ler/gravar arquivo escolhido | `ctx.fs.pick` / `ctx.fs.save` (ou `saveBegin/saveChunk/saveEnd/saveAbort`) | `io.file` | Mediado pelo usuário; 512 MiB por arquivo; `save` fatia em blocos de 2 MiB; retorno de handler ainda limitado a 64 MiB |
| Rede externa | — | `net.fetch` (reservada/recusada) | Não disponível para `script`; para integrar serviço externo use runtime `external` com token de pareamento (`07-pareamento-por-token.md`) |

## 5. Receitas curtas copiáveis

Os recortes abaixo são mínimos: copie para `manifest.json`/`main.js`, acrescente `README.md` e o teste. Confirme sempre
com `npm run suplementos:empacotar -- --validar <pasta>`.

### 5.1 Comando que lê o modelo e conta elementos

`manifest.json` (mínimo):

```json
{
  "manifestVersion": 2,
  "id": "com.exemplo.contador",
  "name": "Contador",
  "version": "1.0.0",
  "hestiaApi": "1.0",
  "runtime": "script",
  "entry": "main.js",
  "capabilities": ["model.read", "ui.commands", "ui.ribbon"],
  "contributes": {
    "commands": [
      { "id": "contar", "title": { "pt": "Contar elementos", "en": "Count elements" },
        "run": { "type": "handler", "ref": "contar" } }
    ],
    "ribbon": {
      "panels": [
        { "id": "contador", "title": { "pt": "Contador", "en": "Counter" },
          "items": [{ "command": "contar", "size": "large", "icon": "component" }] }
      ]
    }
  }
}
```

`main.js`:

```js
// @ts-check
/** @param {import('./hestia-plugin').HestiaContext} ctx */
export async function contar(ctx) {
  if (!ctx.model?.read) {
    return { message: { pt: 'Falta a permissão "Ler o modelo".', en: 'The "Read the model" permission is missing.' } };
  }
  const projeto = await ctx.model.read();
  const total = Object.keys(projeto.elements ?? {}).length;
  return {
    title: { pt: 'Contagem', en: 'Count' },
    message: { pt: `${total} elemento(s) no projeto.`, en: `${total} element(s) in the project.` },
  };
}
```

### 5.2 Exportador CSV com a cena tesselada

```json
{
  "capabilities": ["model.read", "scene.read", "io.export"],
  "limits": { "timeoutMs": 30000, "memoryMiB": 128 },
  "contributes": {
    "exporters": [
      { "id": "cena-csv", "title": { "pt": "Cena em CSV", "en": "Scene as CSV" },
        "extension": "csv", "mime": "text/csv", "handler": "exportarCena" }
    ]
  }
}
```

```js
// @ts-check
/** @param {import('./hestia-plugin').HestiaContext} ctx */
export async function exportarCena(_ctx, { project, scene }) {
  if (!scene) throw new Error('Conceda "Ler a cena" (scene.read) para exportar a cena tesselada.');
  const linhas = ['id;kind;vertices;triangulos'];
  for (const e of scene.entities) {
    const v = e.mesh ? Math.floor(e.mesh.positions.length / 3) : 0;
    const t = e.mesh ? Math.floor(e.mesh.indices.length / 3) : 0;
    linhas.push([e.id, e.kind, v, t].join(';'));
  }
  return { data: linhas.join('\n') + '\n', name: `cena-${scene.projectId}.csv` };
}
```

### 5.3 Ler a cena e gravar arquivo com `ctx.fs.save`

```json
{
  "capabilities": ["scene.read", "io.file", "ui.commands", "ui.ribbon"],
  "contributes": {
    "commands": [
      { "id": "salvar", "title": { "pt": "Salvar cena (.tsv)", "en": "Save scene (.tsv)" },
        "run": { "type": "handler", "ref": "salvarCena" } }
    ],
    "ribbon": {
      "panels": [
        { "id": "cena", "title": { "pt": "Cena", "en": "Scene" },
          "items": [{ "command": "salvar", "size": "large", "icon": "component" }] }
      ]
    }
  }
}
```

```js
// @ts-check
/** @param {import('./hestia-plugin').HestiaContext} ctx */
export async function salvarCena(ctx) {
  if (!ctx.scene) return 'Falta a permissão "Ler a cena" (scene.read).';
  if (!ctx.fs) return 'Falta a permissão "Ler e gravar arquivos" (io.file).';
  const cena = await ctx.scene.read();
  const linhas = cena.entities.map((e) => `${e.kind}\t${e.id}\t${e.name ?? ''}`);
  const r = await ctx.fs.save('cena.tsv', linhas.join('\n'), 'text/tab-separated-values');
  return { title: { pt: 'Cena', en: 'Scene' }, message: { pt: `Salvo como ${r.name}.`, en: `Saved as ${r.name}.` } };
}
```

### 5.4 DirectShape (`generic`) + dados por elemento

```json
{
  "capabilities": ["model.read", "model.write", "plugindata.rw", "ui.commands", "ui.ribbon"],
  "dataSchema": 1,
  "contributes": {
    "commands": [
      { "id": "criar", "title": { "pt": "Criar peça genérica", "en": "Create generic shape" },
        "run": { "type": "handler", "ref": "criarPeca" } }
    ],
    "ribbon": {
      "panels": [
        { "id": "peca", "title": { "pt": "Peça", "en": "Shape" },
          "items": [{ "command": "criar", "size": "large", "icon": "component" }] }
      ]
    }
  }
}
```

```js
// @ts-check
/** @param {import('./hestia-plugin').HestiaContext} ctx */
export async function criarPeca(ctx) {
  if (!ctx.model?.read || !ctx.model?.apply) return 'Faltam permissões model.read/model.write.';
  const projeto = await ctx.model.read();
  const nivel = projeto.levels?.[0]?.id;
  if (!nivel) return 'O projeto precisa de ao menos um nível.';

  const id = await ctx.model.newId('gen');
  const r = await ctx.model.apply('criar peça', [
    {
      type: 'addGeneric',
      generic: {
        id, kind: 'generic', levelId: nivel, name: 'Peça de exemplo', sourceClass: 'IfcBuildingElementProxy',
        mesh: { positions: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] },
        color: '#336699', opacity: 1,
        ifcProperties: [{ pset: 'Pset_Plugin', name: 'Origem', value: ctx.pluginId }],
      },
    },
  ]);
  if (!r.ok) return { message: `Lote recusado (${r.index}): ${r.error}` };

  if (ctx.data) await ctx.data.element.set(id, 'analise', { criadoPor: ctx.pluginId, revisao: 1 });
  return { title: { pt: 'Peça criada', en: 'Shape created' }, message: { pt: `Id ${id}.`, en: `Id ${id}.` } };
}
```

### 5.5 Updater transacional (`events.model`)

```json
{
  "capabilities": ["events.model", "model.read", "model.write", "plugindata.rw"],
  "limits": { "timeoutMs": 5000, "memoryMiB": 64 }
}
```

```js
// @ts-check
/** @param {import('./hestia-plugin').HestiaContext} ctx */
export async function activate(ctx) {
  if (!ctx.events) return;
  ctx.events.on('model.commit', (change) => {
    if (change.origin === 'plugin' && change.pluginId === ctx.pluginId) return;
    if (change.origin !== 'user' && change.origin !== 'remote') return;
    const ids = change.touchedIds ?? [];
    if (ids.length === 0) return;
    return {
      label: 'registrar versão vista',
      commands: ids.map((elementId) => ({
        type: 'setElementPluginData', elementId, key: 'vistoEm', value: change.version,
      })),
    };
  });
}
```

### 5.6 Tarefa em segundo plano que termina com overlay

```json
{
  "capabilities": ["model.read", "jobs.run", "view.overlay", "ui.commands", "ui.ribbon"],
  "contributes": {
    "commands": [
      { "id": "analisar", "title": { "pt": "Analisar paredes", "en": "Analyze walls" },
        "run": { "type": "handler", "ref": "analisar" } }
    ],
    "ribbon": {
      "panels": [
        { "id": "analise", "title": { "pt": "Análise", "en": "Analysis" },
          "items": [{ "command": "analisar", "size": "large", "icon": "component" }] }
      ]
    }
  }
}
```

```js
// @ts-check
/** @param {import('./hestia-plugin').HestiaContext} ctx */
export async function analisar(ctx) {
  if (!ctx.jobs) return 'Falta a permissão "Rodar tarefas" (jobs.run).';
  const projeto = await ctx.model.read();
  const ids = Object.keys(projeto.elements ?? {});
  const job = await ctx.jobs.run({
    name: 'Analisar paredes',
    run: async (signal, progress) => {
      const cores = {};
      for (let i = 0; i < ids.length; i++) {
        if (signal.aborted) throw new Error('cancelado');
        const id = ids[i];
        cores[id] = i % 2 === 0 ? '#22c55e' : '#ef4444';
        progress({ done: i + 1, total: ids.length, message: id });
        if (i % 50 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      if (ctx.overlay) {
        await ctx.overlay.set({
          elements: cores,
          legend: { title: 'Resultado', items: [{ color: '#22c55e', label: 'OK' }, { color: '#ef4444', label: 'Atenção' }] },
        });
      }
      return { total: ids.length };
    },
  });
  job.done.catch((e) => ctx.log.warn(String(e?.message ?? e)));
  return { title: { pt: 'Análise iniciada', en: 'Analysis started' }, message: { pt: `Tarefa ${job.id}.`, en: `Task ${job.id}.` } };
}
```

### 5.7 Painel webview com chamada ao script

```json
{
  "capabilities": ["model.read", "ui.panels", "ui.webview"],
  "contributes": {
    "panels": [
      { "id": "painel", "title": { "pt": "Meu painel", "en": "My panel" }, "dock": "properties",
        "webview": { "entry": "ui/painel.html" } }
    ]
  }
}
```

`ui/painel.html` (sem `<form>`; CSP não permite rede):

```html
<!doctype html>
<meta charset="utf-8">
<button id="atualizar">Atualizar</button>
<pre id="saida"></pre>
<script>
  document.getElementById('atualizar').onclick = async () => {
    const r = await window.HestiaWebview.call('plugin.call', { handler: 'resumo', args: [] });
    document.getElementById('saida').textContent = JSON.stringify(r, null, 2);
  };
</script>
```

`main.js`:

```js
// @ts-check
/** @param {import('./hestia-plugin').HestiaContext} ctx */
export async function resumo(ctx) {
  const p = await ctx.model.read();
  const porTipo = {};
  for (const e of Object.values(p.elements ?? {})) porTipo[e.kind] = (porTipo[e.kind] ?? 0) + 1;
  return Object.entries(porTipo).map(([kind, total]) => ({ kind, total }));
}
```

### 5.8 Usar um asset `.wasm` do próprio pacote

Coloque `wasm/calc.wasm` na pasta (cabeçalho `00 61 73 6d 01 00 00 00`; detalhes em [12-wasm.md](12-wasm.md)).

```json
{
  "capabilities": ["ui.commands"],
  "contributes": {
    "commands": [
      { "id": "somar", "title": "Somar (wasm)", "run": { "type": "handler", "ref": "somar" } }
    ]
  }
}
```

```js
// @ts-check
/** @param {import('./hestia-plugin').HestiaContext} ctx */
export async function somar(ctx) {
  const bytes = await ctx.assets?.bytes('wasm/calc.wasm');
  if (!bytes) return 'Asset wasm/calc.wasm ausente no pacote.';
  const { instance } = await WebAssembly.instantiate(bytes, {});
  return { message: `2 + 3 = ${instance.exports.soma(2, 3)}` };
}
```

## 6. Erros comuns e como depurar

| Sintoma / erro | Causa provável | Como corrigir |
|---|---|---|
| `[unknown_capability]` ou `[missing_dependency]` no `--validar` | Nome errado ou falta a permissão exigida (`model.write` exige `model.read` etc.) | Use a tabela da §4; rode `--validar` a cada mudança |
| `[handler_missing]` | `ref`/`handler`/`onCommit` do manifesto não é função exportada em `main.js` | Confira o nome exato (inclusive maiúsculas) e `export` |
| `[api_incompatible]` | `hestiaApi` maior que `"1.0"` | Use `"1.0"` |
| `ctx.scene`/`ctx.fs`/`ctx.jobs`/... é `undefined` | Capability não concedida (concessão parcial) | Teste `if (!ctx.porta)` e devolva mensagem clara; no teste, simule `grants` parciais |
| `permission_denied: <cap>` | Chamada de porta sem a capability (inclusive dependência) | Peça a capability no manifesto e conceda; confira se a dependência está no manifesto |
| `unavailable: <porta>` | O host não injetou o serviço (ex.: `geometry.faceList`/kernel no testkit padrão, webview sem provedor, `ctx.fs` sem fonte) | No app, verifique a integração; no testkit, injete `geometry`/`fs` custom ou simplifique o teste |
| Handler excede `timeout` (2000 ms padrão) ou `memory` | Trabalho longo ou dados grandes dentro de um `call` | Aumente `limits.timeoutMs` (até 30000) e/ou mova trabalho para `ctx.jobs.run`; limite o lote a 5000 comandos/8 MiB |
| Lote recusado `{ ok: false, index, error }` | Comando fora da lista branca, id inventado, tipo fora de `<pluginId>:`, validação do projeto falhou, `expectedVersion` desatualizada | Use `ctx.model.newId`, confira o `index` (`-1` = lote inteiro), não reaja em cascata; nada foi alterado |
| Reação de evento não aplica | Falta `model.write`, evento de undo/redo/load, eco do próprio plugin, ou modelo mudou antes da reação | Assine `model.commit`/`model.change`; devolva `{ commands, label }`; mantenha a reação curta/idempotente |
| `ctx.jobs` não cancela ou `job.done` rejeita | O `run` não verifica `signal.aborted` nem faz `await` periódico | Cheque `signal.aborted` no laço, use `await new Promise(r => setTimeout(r, 0))` e trate erro |
| `OverlayValidationError` / overlay não aparece | Cor fora de `#rrggbb`, campo desconhecido, limite estourado ou falta `view.overlay`+`model.read` | Veja [15-overlay.md](15-overlay.md) e os limites; o app degrada faces desconhecidas em silêncio |
| `.wasm` recusado (`wasm`/`bad_path`/`too_big_*`) | Cabeçalho/versão inválidos, nome fora do padrão ou tamanho acima do teto | Use `\0asm` versão 1, `wasm/nome.wasm`, até 8 MiB/arquivo e 16 MiB no total |
| Webview em branco / `missing_entry` / `forbidden` | HTML fora do pacote, `<form>` bloqueado ou método não permitido | Coloque `ui/painel.html` no pacote, use `window.HestiaWebview.call` com métodos da allowlist e peça as capabilities do método |
| `plugin.call` devolve `too_large` | Retorno não é JSON puro ou passa de 8 MiB | Devolva só dados necessários; pagine/limite antes de responder |
| Mudou o código e o app ainda usa o antigo | O Worker é recriado em restart/permissão, mas o pacote precisa ser atualizado/reinstalado | Reempacote, **Atualizar…** no gerenciador e reative; estado global não sobrevive a reinícios (use `ctx.data`) |

**Depuração sem abrir o app:**

- `npx vitest run tests/seu-teste.test.ts` com o testkit: inspecione `t.logs` (log do script), `t.lotes` (cada
  `model.apply` e o resultado), `t.store.project`, `t.dados()`, `t.arquivosSalvos`, `t.jobs`, `t.overlays.get()`,
  `t.assets.list()`. Para eventos, chame `t.aplicar([...], 'rótulo')` e `await t.aguardarEventos()`.
- `npx vitest run tests/sdk.test.ts tests/testkitPlataforma.test.ts` mostra os padrões das portas novas.
- `npm run suplementos:empacotar -- --validar <pasta>` valida manifesto/pacote sem gerar `.hestiapkg`.
- `npx tsc -p tsconfig.json --noEmit` (no repositório) ou `// @ts-check` no editor pega erros de tipo do handler com
  `sdk/hestia-plugin.d.ts` copiado para a pasta.
- No app, abra o cartão do suplemento em **Gerenciar suplementos** e veja o **Registro** (log) e o motivo de
  `failed`/`Aguardando permissões`.

## 7. Prompts prontos para pedir à IA

Depois de colar o system prompt da §2, use um destes (troque o que está entre `<...>`):

- **Exportador:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` que exporta `<descreva o formato: ex. CSV com id, tipo e área das paredes>` usando `ctx.model.read` e/ou a cena (`ctx.scene`, `io.export`). Gere `manifest.json` (capabilities mínimas), `main.js` e um teste no testkit que mexe num projeto com uma parede e confere o conteúdo exportado. O exportador deve devolver texto ou bytes e recusar com mensagem clara quando faltar permissão.
- **Importador:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` com `importers[]` que lê um arquivo `<formato>` (descreva colunas/linhas), valida os dados e devolve um lote de comandos com ids de `ctx.model.newId`, usando `io.import`, `model.write` e `model.read`. Para cada linha inválida ignore ou reporte; devolva `{ commands, report }`. Escreva um teste no testkit para `carregarArquivos`/`criarTeste` conferindo o lote e o erro de linha inválida. Prefira usar ações do host (`ctx.actions`) se a geometria for complexa.
- **Leitura de modelo / relatório:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` com um comando na busca e um botão na aba Suplementos que lê `ctx.model.read` e mostra `<contagens/relatório>` em `{ title, message }` com textos `{ pt, en }`, e, se eu pedir salvar, grava `<arquivo>` com `ctx.fs.save` (`io.file`). Peça só `model.read`, `ui.commands`, `ui.ribbon` e `io.file` se gravar. Gere `manifest.json`, `main.js`, `README.md` e teste no testkit.
- **Criar/editar geometria (DirectShape):**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` com `model.read`, `model.write` e `plugindata.rw` que cria `<descrição da peça>` como DirectShape `generic` via `addGeneric` (malha triangular em metros, `sourceClass` IFC, `ifcProperties`) com id de `ctx.model.newId`, aplica em um único lote atômico com `ctx.model.apply` e grava `<dados>` por elemento com `ctx.data.element.set`. Não crie tipo novo de elemento. Gere teste no testkit verificando o elemento criado, os dados do elemento e o desfazer/recusa de lote inválido.
- **Diálogo e ferramenta de desenho:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` com um diálogo pedindo `<largura/profundidade/passo>` (`length` em metros) e uma ferramenta de desenho (`ui.tools`, `model.write`) que captura `<pontos/linha>` com prévia `draft` e no commit devolve `commit { label, commands }` criando `<pilares/paredes/etc>` com ids de `model.newId`. Use `grade-de-paredes/` como referência e teste o handler da ferramenta no testkit com eventos `start`, `point` e `point` final.
- **Updater/evento reativo:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` com `events.model`, `model.read`, `model.write` e `plugindata.rw` que em `activate(ctx)` assina `model.commit` e, quando um usuário/remoto altera elementos `<tipo>`, devolve `{ label, commands }` gravando `<dado por elemento>` sem reagir ao próprio plugin nem a undo/redo/load. Explique o limite de reações e escreva teste com `criarTeste`, `t.aplicar(...)` e `t.aguardarEventos()`.
- **Tarefa em segundo plano + overlay:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` com `jobs.run`, `view.overlay`, `model.read`, `ui.commands` e `ui.ribbon` que inicia uma tarefa com `ctx.jobs.run`, reporta progresso e, ao terminar, pinta `<elementos>` no viewport com `ctx.overlay.set` (cores `#rrggbb` e legenda), sem gravar no modelo. O handler deve devolver o id rápido e o `run` deve cooperar com `signal.aborted`. Teste com `t.aguardarJob(id)` e `t.overlays.get()`.
- **Painel webview:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` com `ui.panels` + `ui.webview` e um painel `webview: { entry: "ui/painel.html" }` que mostra `<tabela/resumo>` e um botão para atualizar via `window.HestiaWebview.call('plugin.call', { handler: 'resumo', args: [] })`. Sem `<form>`, sem rede, sem script externo. Inclua `ui/painel.html`, `main.js`, manifesto e teste do handler `resumo` no testkit.
- **Geometria/kernel 2D:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` com `geometry.query` (+ `model.read`) que usa `ctx.geometry.bbox`, `mesh`, `inBox` ou `raycast` para `<consulta>` e, se precisar de booleana/offset/área 2D, `geometry.kernel` com `union`/`difference`/`offset`/`area` sobre MultiPolygon em metros. Não assuma que `faceList`/`face` existem sem testar a disponibilidade. Teste no testkit passando uma `scene` com malha simples e um `geometry` custom se precisar de faces/kernel.
- **WebAssembly:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` que carrega `wasm/<nome>.wasm` pelo `ctx.assets.bytes`, instancia com `WebAssembly.instantiate` e expõe `<função>` por um comando. Sem permissão extra (o `.wasm` é asset do próprio pacote, cabeçalho `\0asm` versão 1, ≤8 MiB); não use rede. Teste no testkit com um `.wasm` mínimo válido.
- **Assistente/IA com proposta e prévia:**
  > Crie um suplemento `script` `com.minhaempresa.<slug>` que transforma `<entrada do usuário>` em uma proposta de alterações usando `ctx.actions.run` do host e devolve `{ proposal: { label, commands, note } }` (prévia confirmada pelo Hestia — não aplique com `ctx.model.apply`). Sem chamar rede/IA real no script (script não tem `net.fetch`); se o modelo de IA for externo, deixe claro que ele viria de um plugin `external` com token de pareamento. Use `plugins-exemplo/assistente-ia/` como referência e teste com o testkit.

## 8. Checklist antes de publicar

- [ ] `id` reverso-DNS estável, `version` semver, `hestiaApi: "1.0"`, `runtime` e `entry` corretos.
- [ ] Cada capability pedida é usada e está na dependência certa; o `README.md` explica por que cada uma é necessária.
- [ ] Todo `ref`/`handler`/`onCommit` do manifesto existe como função exportada.
- [ ] Portas opcionais têm guarda (`if (!ctx.scene)` etc.) e mensagens claras em `{ pt, en }`.
- [ ] Escrita só por `ctx.model.apply` (lote limitado, ids de `ctx.model.newId`, tipos sob `<pluginId>:`); dados em
      `ctx.data`/`ctx.data.element` com `dataSchema`; sem tipos novos de elemento.
- [ ] Sem `eval`/`new Function`, sem rede, sem logar dados do projeto, textos de terceiros escapados em HTML.
- [ ] Jobs cooperativos (`signal.aborted`), reações de eventos curtas/idempotentes, overlay efêmero, limites respeitados.
- [ ] Testes no testkit passam para o caminho feliz e para concessão parcial/falta de permissão.
- [ ] `npm run suplementos:empacotar -- --validar <pasta>` sem erros e pacote gerado/instalado em **Gerenciar
      suplementos**.
