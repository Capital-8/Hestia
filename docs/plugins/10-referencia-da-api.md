# Referência da API de suplementos

Complementa o [guia do autor](09-guia-do-autor.md), a [especificação](08-suplementos-v2.md), o [guia prático da plataforma](13-guia-plataforma.md) e o guia de [autoria com IA](18-autoria-com-ia.md). Contrato das capacidades novas: [11](11-plataforma.md). Assets `.wasm`: [12](12-wasm.md). Tipos TypeScript: `sdk/hestia-plugin.d.ts`. Unidades: comprimento em metro (m), área em metro quadrado (m2), volume em metro cúbico (m3), ângulo em radiano (rad), tempo em milissegundos (ms), memória em mebibytes (MiB), tamanhos em bytes.

## 1. Versão da API

`hestiaApi` no manifesto é `"major.minor"`. O Hestia aceita o mesmo `major` e `minor` menor ou igual ao seu (hoje `"1.0"`). `"2.0"` é recusado (`api_incompatible`).

## 2. O `ctx` do script

Primeiro argumento de **todo** handler. Objeto congelado; criado a cada chamada com as portas concedidas.

| Membro | Existe se | Descrição |
|---|---|---|
| `ctx.pluginId` | sempre | id do manifesto |
| `ctx.log.info/warn/error(texto)` | sempre | entrada no log do suplemento (visível só no gerenciador); 500 caracteres |
| `ctx.scene.read()` | `scene.read` | `Promise<HestiaSceneContent>`: cópia congelada da cena tesselada (`projectId`, `projectName`, `entities[]` com malha/materiais, `materials[]`, `textures[]`); ver [13 §2](13-guia-plataforma.md#2-ctxscene-e-o-input--project-scene-filename) |
| `ctx.scene.texture(id)` | `scene.read` | `Promise<{ mime, bytes: Uint8Array } \| null>`: bytes de uma textura referenciada |
| `ctx.fs.pick(opts?)` | `io.file` | `Promise<{ name, bytes } \| null>`; `opts`: `{ title?, extensions? }` (até 20 extensões); arquivo até 512 MiB |
| `ctx.fs.saveBegin(opts)` / `saveChunk(id, bytes)` / `saveEnd(id)` / `saveAbort(id)` | `io.file` | gravação mediada: `saveBegin` devolve `{ id }` ou `null` (cancelou); `saveChunk` até 8 MiB; `saveEnd` devolve `{ name }` |
| `ctx.fs.save(name, bytes\|string, mime?)` | `io.file` | atalho: fatia em 2 MiB no Worker e usa begin/chunk/end; lança `cancelled` se cancelar |
| `ctx.model.read()` | `model.read` | `Promise<Project>`: cópia imutável do projeto (`levels`, `elements`, tipos, materiais...) |
| `ctx.model.apply(label, commands)` | `model.write` (e `model.read`) | `Promise<{ ok: true, applied } \| { ok: false, index, error }>`; atômico; **um** passo de Desfazer com o rótulo `<nome do suplemento>: <label>` |
| `ctx.model.newId(prefix)` | `model.write` (e `model.read`) | `Promise<string>`; prefixo `[a-z][a-z0-9]{0,15}`; ids novos **precisam** vir daqui |
| `ctx.data.get(key)` | `plugindata.rw` | `Promise<json \| undefined>` |
| `ctx.data.set(key, value)` | `plugindata.rw` | `Promise<void>`; rejeita se somente leitura (projeto com `dataSchema` maior) ou se passar dos limites |
| `ctx.data.delete(key)` | `plugindata.rw` | `Promise<void>` |
| `ctx.data.element.get(elementId, key)` / `keys(elementId)` / `set(elementId, key, value)` / `delete(elementId, key)` | `plugindata.rw` | dados por elemento existente; mesmos limites/somente-leitura; ver §2.1 |
| `ctx.assets.list()` / `ctx.assets.bytes(name)` | runtime `script`, sempre (assets `.wasm` do próprio pacote; sem permissão extra; ver [12-wasm.md](12-wasm.md)) | `Promise<string[]>` / `Promise<Uint8Array \| null>` (cópia dos bytes) |
| `ctx.events.on(kind, handler)` | `events.model` (e `model.read`) | assina `model.change`, `model.commit`, `model.undo`, `model.redo`, `document.open` ou `document.save`; devolve função de cancelamento; o ouvinte recebe `{ kind, version, origin, committed, label?, touchedIds?, pluginId? }` e pode devolver `{ commands, label? }`; aplicar reação exige `model.write` |
| `ctx.jobs.run({ name, run(signal, progress) })` | `jobs.run` | `Promise<{ id, done }>`; `name` 1..80; `run` roda fora da fila serial de `call`; `progress(number \| { fraction?, done?, total?, message? }, msg?)`; cancelamento aborta `signal` |
| `ctx.actions.list()` / `describe(id)` / `run(id, params?)` | `model.read`; `run` exige a capability do grupo da ação (`actions.model/project/docs/content`, ou `model.read` para `query`) | catálogo e execução de ações do host; `run` devolve `{ commands?, result? }` |
| `ctx.session.open/close/list/info/cursor/selection` | `session.own` | sessões próprias do suplemento (cursor/seleção/vista); nunca as do humano |
| `ctx.capture(request)` | `view.capture` | `Promise<{ kind, mime: 'image/png', base64, width, height }>` (planta/3D/corte/prancha) |

`ctx.assets` é a única porta sem capability própria (o pacote é do próprio script). As demais só existem quando a permissão correspondente foi concedida e o host tem o serviço; caso contrário a porta falta no `ctx` (ou a chamada de porta falha com `permission_denied`/`unavailable`). `scene`/`fs`/`events`/`jobs`/webview são de `script`/`external`; `ctx.geometry` (`geometry.query` + `model.read`, kernel 2D só com `geometry.kernel`), `ctx.overlay` (`view.overlay` + `model.read`) e `ctx.assets` já estão expostos ao runtime `script`.

Não existe `ctx.ui`: a interface é **declarada** em `contributes` (comandos, botões, painéis, diálogos, ferramentas) e o Hestia a desenha; o script só reage por handlers. O host confere a permissão **a cada chamada** de porta, além de o `ctx` esconder as portas não concedidas.

Funções exportadas especiais: `activate(ctx)` é opcional e chamada ao ativar (erro = suplemento "falhou"). As demais exportações são handlers chamados pelo manifesto.

### 2.1 Formato dos dados do suplemento (incluindo por elemento)

O espaço do próprio suplemento no projeto (`Project.plugins.data[pluginId]`) é aditivo e não muda `SCHEMA_VERSION`:

```ts
interface PluginDataSpace {
  schema: number;              // = dataSchema do manifesto que gravou
  version: string;             // versão do suplemento que gravou por último
  values: Record<string, JsonValue>;                       // ctx.data.get/set/delete
  elements?: Record<Id, Record<string, JsonValue>>;       // ctx.data.element (id do elemento -> chave -> JSON)
}
```

- Limites: **1 MiB por plugin** (`values` + `elements` juntos), **4 MiB no projeto** (todos os plugins); chave de 1 a 64 caracteres; JSON puro (sem `undefined`/funções/`NaN`/`Infinity`), profundidade 16; chaves `__proto__`, `constructor`, `prototype` proibidas.
- `elementId` precisa existir; ao apagar o elemento, os dados de todos os plugins ligados a ele são removidos em cascata.
- Se o projeto vier com `schema` maior que o `dataSchema` instalado, o espaço (inclusive `elements`) é **somente leitura**.
- Comandos equivalentes no lote (`model.write`): `setElementPluginData` (`{ elementId, key, value }`) e `deleteElementPluginData` (`{ elementId, key }`); o host força `pluginId`, `schema` e `version`.
- `ctx.data` global e `ctx.data.element` exigem `plugindata.rw`; o host fixa o `pluginId` (um plugin não lê nem grava o espaço de outro). Detalhes e exemplos em [13 §4](13-guia-plataforma.md#4-ctxdataelement--dados-do-plugin-por-elemento).

## 3. Handlers: argumentos e convenção do resultado

| Origem | Assinatura | O que devolver |
|---|---|---|
| `commands[].run`, `dialogs[].actions[].run`, botão de painel (`{ type: 'handler' }`) | `(ctx, valores?)` | resultado de handler (abaixo) |
| `tools[].onCommit` | `(ctx, evento)` | `{ draft?, commit?, message?, done? }` |
| `checks[].handler` | `(ctx)` | `[{ elementId?, message? }]` |
| `exporters[].handler` | `(ctx, { project, fileName, scene? })` | texto, `Uint8Array`/`ArrayBuffer` ou `{ data, name? }`; `scene` só existe com `scene.read` concedida (ver [13 §2](13-guia-plataforma.md#2-ctxscene-e-o-input--project-scene-filename)) |
| `importers[].handler` | `(ctx, { name, bytes })` | `commands[]` ou `{ commands, report? }` |
| `contributes.actions[].handler` | `(ctx, params)` | `{ commands?, result? }` (ação headless do catálogo; o host segue o caminho único de ensaio/prévia/aplicação) |

**Resultado de handler de ação** (dado não confiável, só vira texto): `string`; `{ title?, message }` com `PluginText`; ou qualquer JSON (mostrado formatado, até 4000 caracteres). `null` ou `undefined` não abre caixa. `PluginText` é `string` (vale para os dois idiomas) ou `{ pt, en }`.

**`valores`** (diálogo ou painel): objeto `chave -> valor` já validado (tipo, `min`/`max`, opção válida, texto até 200 caracteres). `length` chega em metro e `angle` em radiano, mesmo que o usuário digite nas unidades do projeto. Botão de painel recebe também `$selection` (ids dos elementos selecionados).

**Eventos de ferramenta** (`tools`): `start` (`tool`, `prompts`, `values?`), `point` (`key`, `kind`, `point {x, y}` em metro, `elementId?`, `complete`, `collected` por `key`), `move` (`key`, `point`, `collected`), `key` (`Enter`, `Tab` ou `Space`) e `cancel` (Esc). Tipos de `prompts[].kind`: `point`, `line` (2 cliques), `polyline` (termina com Enter) e `pick-element`. Movimentos seguidos se fundem no último. **Resposta**: `draft { lines[], points[], labels[] }` (até 500 linhas, 500 pontos, 50 rótulos de 80 caracteres; coordenadas finitas até 1e6 m), `commit { label (até 80), commands }` (vai por `model.apply`), `message` (até 200 caracteres, barra de estado) e `done`. Respostas atrasadas são ignoradas.

**Verificação por handler**: sem `message`, vale a da verificação preenchida com os campos do elemento; `elementId` inexistente perde o vínculo; até 200 itens por verificação.

## 4. Comandos permitidos em `model.apply`

Lista branca de `Command` de `packages/model` (`PLUGIN_ALLOWED_COMMANDS` em `pluginCommands.ts`; qualquer outro tipo recusa o lote inteiro com `index` do item). Máximo de **5000 comandos** e **8 MiB** de JSON por lote; profundidade 64. Ids novos de elementos, anotações e linhas de cortina precisam ter sido emitidos por `model.newId`; ids inventados são recusados. Upserts/deletes de tipos só valem sob o prefixo `<pluginId>:` do próprio suplemento.

- **Criar elemento** (`id` emitido por `model.newId`): `addWall`, `addCadDrawing`, `addGeneric`, `addOpening`, `addFloor`, `addSlab`, `addRoof`, `addCeiling`, `addRoom`, `addStair`, `addRamp`, `addGuardaCorpo`, `addColumn`, `addBeam`, `addFooting`, `addTerrain`, `addTerrainRegion`, `addLot`, `addMass`; `addCeilings` (lista de forros).
- **DirectShape (`generic`)**: `addGeneric` (`generic` com `kind: 'generic'`, `levelId` existente, `name`, `sourceClass` IFC não vazio, `mesh { positions, indices }` com posições finitas múltiplas de 3 e índices válidos múltiplos de 3, `color` `#rrggbb`, `opacity` 0..1, `outline?`, `predefinedType?`, `objectType?`, `ifcProperties?`; sem `order` no objeto — o host atribui) e `updateGeneric` (`{ id, patch }`, patch parcial sem `id`/`kind`/`order`, revalidado). Detalhes e exemplo em [13 §9.1](13-guia-plataforma.md#91-directshape-generic).
- **Atualizar `{ id, patch }`**: `updateCadDrawing`, `updateGeneric`, `updateCeiling`, `updateRoom`, `updateGuardaCorpo`, `updateTerrain`, `updateTerrainRegion`, `updateLot`, `updateMass`. `patch` não altera `id`, `kind` nem `order` (os comandos específicos de anotação têm regras próprias).
- **Sobre elemento existente**: `detachOutline`, `relinkOutline`, `setWallEnds`, `updateElements`, `deleteElements`, `transform` (com `copy.idMap` se copiar), `splitWall`, `setJoin`, `setOpeningHost`, `setOpeningPlane`, `setElementLevel`, `setFacePaint`, `removeFacePaint`, `removeCeiling`, `detachCeilingRoom`, `removeRoom`, `deleteGuardaCorpo`, `setRoomReference`, `setRoomLabel`, `setTerrainRegionContorno`, `setMassSecoes`, `setMassArranjo`, `setLotContorno`, `editTerrainFontes`, `duplicateCeilingType`, `relinkCeilingRoom`.
- **Parede cortina**: `addGridLine`, `moveGridLine`, `lockGridLine`, `removeGridLine`, `removeSegment`, `restoreSegment`, `setLineMullion`, `clearLineOverride`, `setCellPanel`, `clearCellOverride`, `normalizarSobrescritas`, `setCellOpening`, `updateCellOpening`, `removeCellOpening`, `setCurtainHost`, `clearCurtainHost`.
- **Anotações** (id novo emitido por `model.newId`; update `{ id, patch }`; remove `{ id }`, com `levelId`/`planId`/`sectionId` conforme o comando): `addDimension`/`updateDimension`/`removeDimension`, `addText`/`updateText`/`removeText`, `addRoomSeparator`/`updateRoomSeparator`/`removeRoomSeparator`, `addDetailLine`/`updateDetailLine`/`removeDetailLine`, `addDetailRegion`/`updateDetailRegion`/`removeDetailRegion`, `addTag`/`updateTag`/`removeTag`, `addSpot`/`updateSpot`/`removeSpot`, `addRevisionCloud`/`updateRevisionCloud`/`removeRevisionCloud`, `addSymbol`/`updateSymbol`/`removeSymbol`, `addRoomTag`/`updateRoomTag`/`removeRoomTag`. Exemplos e campos em [13 §9.3](13-guia-plataforma.md#93-anotações).
- **Estruturais**: `addColumn`/`addBeam`/`addFooting` (id novo, nível e tipo existentes), `addPile` (id novo, nível e tipo existentes, comprimento finito e positivo; aceita campos estruturais/armadura validados) e `upsertColumnType`/`upsertBeamType`/`upsertFootingType`, `deleteColumnType`/`deleteBeamType`/`deleteFootingType` (objeto do tipo / id sob `<pluginId>:`). Terreno também tem `upsertTerrainType`/`removeTerrainType`.
- **Instalações, componentes e conjuntos**: `addComponent` (id novo; nível, família, tipo e hospedeiro existentes no projeto ou criados antes no lote), `updateComponent` (`{ id, patch }`, patch parcial sem `id`/`kind`/`order`/`groupId`), `connectComponents` e `disconnectComponents` (componentes existentes); `upsertFamily` aceita família nova sob `<pluginId>:` ou família da biblioteca somente com conteúdo idêntico ao da biblioteca, e nunca sobrescreve família diferente já gravada no projeto; `deleteFamily` só sob `<pluginId>:`; `upsertComponentGroup`, `moveComponentGroup` e `rotateComponentGroup` (conjunto existente ou com id novo emitido, membros existentes).
- **Circuitos, quadro e comandos elétricos**: `addCircuitoEletrico` (id novo emitido, pontos e quadro existentes), `updateCircuitoEletrico`, `renameCircuitoEletrico`, `moveCircuitoEletrico`, `removeCircuitoEletrico`, `assignPontoCircuito` (`{ circuitoId, ponto }`), `removePontoCircuito`, `addComandoEletrico`/`updateComandoEletrico`/`removeComandoEletrico` e `addModuloQuadro`/`updateModuloQuadro`/`moveModuloQuadro`/`removeModuloQuadro`/`setModulosQuadro`, além de `renameQuadroEletrico` e `setCaixaDoDispositivo` (dispositivo e caixa existentes; caixa nula solta): todo id citado (circuito, componente, quadro, módulo e comandos) precisa existir no projeto ou ter sido criado antes no mesmo lote.
- **Eixos**: `addGrid` (id novo emitido), `updateGrid` e `removeGrid` (grade existente); `addGridType`/`updateGridType`/`removeGridType` só com id sob o prefixo `<pluginId>:`.
- **Níveis**: `upsertLevel` só cria nível com id novo emitido e elevação/intervalo de vista finitos; editar nível existente e `deleteLevel` continuam recusados.
- **Tipos e materiais** (só sob o prefixo `<pluginId>:`): `upsertWallType`, `upsertCeilingType`, `upsertRoofType`, `upsertStairType`, `upsertRampType`, `upsertSlabType`, `upsertFloorType`, `upsertOpeningType`, `upsertTipoGuardaCorpo`, `upsertMullionType`, `upsertCurtainPanelType`, `upsertMaterial`, `upsertPerfilNorma`, `upsertTerrainType`; e `deleteWallType`, `deleteCeilingType`, `deleteRoofType`, `deleteStairType`, `deleteRampType`, `deleteSlabType`, `deleteFloorType`, `deleteTipoGuardaCorpo`, `deleteMullionType`, `deleteCurtainPanelType`, `deleteOpeningType`, `deleteMaterial`, `deletePerfilNorma`, `removeTerrainType`.
- **Dados do suplemento**: `setPluginData`, `deletePluginData`, `setElementPluginData`, `deleteElementPluginData` (o host força `pluginId`, `schema` e versão; `elementId` precisa existir no projeto ou no próprio lote; prefira `ctx.data`/`ctx.data.element` para dados fora de lote).

Fora da lista: apagar níveis, importar em massa, abrir `batch`, mexer em dados de outro suplemento, alterar `id`/`kind`/`order` por patch. Depois de aplicar numa cópia, o host roda `validateProject`; erro novo recusa o lote (nada muda e nada entra no histórico). Detalhes de cada família de comandos e exemplos em [13 §9](13-guia-plataforma.md#9-comandos-de-escrita-ampliados-modelwrite).

## 5. Verificações e quantitativos: expressões e campos

**Expressões** (`rule`, `filter`, `columns[].expr`) são JSONLogic **restrito**: JSON puro, operadores em inglês, sem laços, sem recursão, sem sintaxe própria. Até 500 caracteres, profundidade 12, 20000 nós avaliados.

Operadores: `var`, `+`, `-`, `*`, `/`, `==`, `!=`, `===`, `!==` (todos **estritos**, sem coerção), `<`, `<=`, `>`, `>=`, `and`, `or`, `!`, `!!`, `if`, `in`, `round`, `min`, `max`, e as agregações `sum` e `count` (só em quantitativos). Campo ausente vale `null`; aritmética com `null` dá `null`, comparação com `null` dá `false`; divisão por zero dá `null`; falsos: `null`, `false`, `0`, `""`, `[]`. `var` só enxerga os campos abaixo (nunca o projeto nem protótipos).

**Campos consultáveis** (`applyTo` de `checks`; `source` de `schedules`). Medidas em m, m2 e m3.

| Origem | Campos |
|---|---|
| todas (`common`) | `id`, `kind`, `mark`, `levelId`, `levelName` |
| `wall` | `typeId`, `typeName`, `length`, `height`, `thickness`, `area`, `volume`, `material`, `materials`, `cost`, `thermalU`, `acousticRw` |
| `opening` (porta e janela), `door`, `window` | `typeId`, `typeName`, `typeCode`, `hostId`, `width`, `height`, `sill`, `area`, `leaves` |
| `floor` | `typeId`, `typeName`, `area`, `material`, `materials` |
| `room` | `name`, `number` |
| qualquer outro `kind` | só os campos comuns |

**Verificações (`checks`)**: `{ id, title, severity: 'info' | 'warning' | 'error', applyTo, message, rule? | handler? }`. **Regra FALSA gera um item** no painel de problemas (para cada elemento de `applyTo`); a regra descreve o que está certo. Código do item: `plugin:<id do suplemento>:<id da verificação>`. `message` aceita `{campos}` do elemento (ex.: `{mark}`, `{width}`). Até 200 itens por verificação; mensagem até 300 caracteres. Expressão inválida ignora a verificação e registra no log do suplemento.

**Quantitativos (`schedules`)**: `{ id, title, source, columns[{ key, title, expr, unit?, total?: 'sum' | 'count' }], filter?, groupBy?: [chave de coluna] }`. Sem `groupBy`, uma linha por elemento; com `groupBy`, uma por grupo e `sum`/`count` agregam. `total` gera a linha de totais. Até 5000 linhas (a tabela avisa o corte). Célula que falha vira vazia e é contada. A tela exporta CSV.

## 6. Declarações de interface

**`dialogs[]`**: `{ id, title, fields[{ key, label, type, default?, min?, max?, options? }], actions[{ id, label, run }] }`. Tipos de campo: `number`, `text` (até 200 caracteres), `choice` (`options` obrigatório), `bool`, `length` (m), `angle` (rad).

**`panels[]`**: `{ id, title, dock: 'properties' | 'browser', when?: { kind, minSelected? }, view }` **ou** `webview: { entry }` (exatamente um dos dois). `view` é uma lista de blocos: `{ type: 'text', text }`, `{ type: 'value', field, label?, unit?: 'length' | 'angle' }`, `{ type: 'row', children }`, `{ type: 'table', columns[{ title, field, unit? }] }`, `{ type: 'button', label, run }` e `{ type: 'input', key, label, input: <tipo de campo>, default?, min?, max?, options? }`. Profundidade 6, 200 nós, texto até 400 caracteres. `field` é caminho de propriedades próprias (`a.b`), nunca `__proto__`, `constructor` nem `prototype`.

**`panels[].webview`**: `{ "entry": "ui/painel.html" }` — página HTML do pacote em iframe sandbox (`sandbox="allow-scripts"`, CSP sem rede), exige `ui.panels` e `ui.webview` (nunca em `declarative`). O entry é relativo, `.html`, até 200 caracteres, sem `..`/`/` inicial/esquema. A página recebe `window.HestiaWebview` (`call(method, params?)`, `onEvent(fn)`); métodos permitidos: `model.read`, `model.apply`, `jobs.run`, `jobs.cancel`, `jobs.list`, `events.subscribe`, `plugin.call` (cada um confere sua capability e `ui.webview`). Protocolo, limites, CSP e observação sobre a extensão `.html` no leitor de pacote em [13 §8](13-guia-plataforma.md#8-painel-webview-uiwebview--webview--entry).

**`actions[]`** (capability `actions.contribute`, exige `model.read`): `{ id, title, group: 'model' | 'project' | 'docs' | 'content' | 'query', params?: <JSON Schema>, mutates: boolean, handler: <nome> }`; o host publica `<pluginId>:<id>` e o handler devolve `{ commands?, result? }` (não aplica comandos diretamente).

**Ações** (`run`): `{ type, ref }`, com `type` em `handler`, `dialog`, `tool`, `exporter`, `importer`, `check`, `schedule`. `ref` é o id da contribuição (ou o nome da função, em `handler`). Ação sem suporte avisa e o app segue.

**`ribbon`**: sempre vai para a aba **Suplementos** (o suplemento não escolhe a aba). **`families[]`**: `{ id, category: wall | opening | floor | slab | ceiling | roof | stair | ramp, types[] }`; os tipos passam pelo validador do app e entram sob `<pluginId>:<id>` quando o usuário clica em **Carregar conteúdo**. **`materials[]`**: `{ id, name, color: '#rrggbb', gloss?, opacity? }` (0 a 1).

## 7. Códigos de erro

**Validação do manifesto** (`npm run suplementos:empacotar`, instalação): `not_object`, `manifest_too_large` (256 KiB), `bad_manifest_version`, `bad_field`, `unknown_capability`, `bad_api_version`, `api_incompatible`, `capability_not_allowed`, `missing_dependency`, `too_many`, `duplicate_id`, `unknown_ref`, `missing_capability`, `runtime_conflict`; do empacotador: `handler_missing`.

**Pacote** (`openPackage`): `not_zip`, `zip64`, `encrypted`, `corrupt`, `too_many_files`, `too_big_file`, `too_big_total`, `too_big_pkg`, `bad_path`, `no_manifest`, `manifest_big`, `manifest_json`, `manifest_field`, `file_type`, `wasm` (`.wasm` com cabeçalho/versão inválidos), `entry_missing`.

**Instalação e gerenciador**: `manifest_invalid`, `id_mismatch` (atualizar com pacote de outro id), `unexpected`; ao conceder: `unknown`, `not_requested` (permissão que o manifesto não pede), `missing_dependency` (`model.write -> model.read`), `activation_failed`.

**Script** (`ScriptError.code`): `timeout` (passou de `timeoutMs`; o Worker é encerrado e recriado), `cancelled` (o usuário cancelou; não conta como falha), `memory` (passou de `memoryMiB`), `script_error` (exceção do handler), `load_failed` (código inválido), `failed` (suplemento em "falhou"), `stopped` (desativado), `worker_error`. Três falhas em 60000 ms levam ao estado "falhou".

**Portas**: `permission_denied: <permissão>` (porta sem concessão, inclusive nas dependências); `unavailable: <porta>` (serviço não injetado no host); `model.apply` devolve `{ ok: false, index, error }` (`index: -1` = lote inteiro: formato, tamanho, permissão/revisão).

**Arquivos (`ctx.fs`)**: `pick` devolve `null` se cancelar; `saveBegin` devolve `null` se cancelar; `save` lança `cancelled: gravação cancelada pelo usuário`; erros de limite/forma: `bloco acima de 8 MiB`, `arquivo acima de 512 MiB`, `nome de arquivo inválido`, `id de gravação inválido`, `sessão de gravação desconhecida`, `permission_denied: sessão de gravação de outro suplemento`.

**Eventos (`ctx.events`)**: `Evento de modelo desconhecido`, `O tratador do evento precisa ser uma função`; no broker: `Reação inválida ...`, `Reação de <plugin> recusada ...: falta model.write`, `Reação de <plugin> ignorada durante <evento> (origem undo/redo/load)`, `Revisão desatualizada: esperava a versão X, o modelo está na Y` (via `expectedVersion`), limites de assinaturas/cadeia/taxa.

**Tarefas (`ctx.jobs`)**: `permission_denied: jobs.run`; `nome do job inválido` / `jobs.run espera { name, run }`; recusas do host: `limite de 16 tarefa(s) ativa(s) do suplemento`, `limite de 64 tarefa(s) ativa(s)`, `tempo esgotado`, `cancelado`, `suplemento encerrado`; progresso inválido é descartado (payload até 2048 bytes, mensagem até 160 caracteres).

**Painel webview** (`WebviewErrorCode`/RPC): erros de carga `bad_entry`, `missing_entry`, `bad_files`, `too_large`, `bad_nonce`, `no_blob`, `disposed`; erros de RPC com `error.code` em `bad_message`, `bad_nonce`, `not_ready`, `unknown_method`, `forbidden`, `invalid_params`, `too_large`, `rate_limited`, `too_many_inflight`, `timeout`, `unavailable`, `handler_error`, `bad_result`, `disposed`.

**Importar e exportar** (`PluginIoCode`): `too_large` (64 MiB), `bad_bytes`, `bad_name`, `bad_extension`, `bad_result`, `too_many_commands` (5000), `no_commands`; no host: `handler`, `denied`, `unknown`, `busy`, `apply`.

## 8. Estados no gerenciador

`active` (ativo), `disabled` (desativado), `needs-grant` (nada concedido, tendo o manifesto pedido), `failed` (falhou; veja o motivo e **Reativar**), `installed` (instalado, ainda não ativado). Concessão parcial ativa só o concedido.

## 9. SDK

| Item | Onde | Uso |
|---|---|---|
| Tipos | `sdk/hestia-plugin.d.ts` | `import('./hestia-plugin').HestiaContext` |
| Modelo | `sdk/template/` | `npm run suplementos:novo -- <id>` (manifesto, `main.js` e `LEIA-ME.md` comentados com as portas novas) |
| Validador | `sdk/validar.ts` (`validarArquivos`, `descreverProblema`) | usado pelo empacotador e pelo testkit |
| Testkit | `sdk/testkit.ts` (`carregarPasta`, `carregarArquivos`, `criarTeste`) | `t.call`, `t.store`, `t.lotes`, `t.logs`, `t.registry`, `t.dados()`, `t.temPermissao()`, `t.scene`, `t.overlays`, `t.arquivosSalvos`, `t.jobs`, `t.assets`, `t.aplicar`/`t.aguardarEventos`, `t.cancelarJob`/`t.aguardarJob`, `t.fechar()`; cobre `model`/`data`/permissões/registro e simula `scene`/`fs`/`events`/`jobs`/`overlay`/`assets`/`geometry` básico (`OpcoesTeste`: `scene`, `fs`/`arquivos`, `geometry`, `events`); webview/UI seguem no app/integração |
| Empacotador | `npm run suplementos:empacotar -- [--validar] [pasta]` | valida e gera `.hestiapkg` |
| Guia da plataforma | [13-guia-plataforma.md](13-guia-plataforma.md) | capabilities, `ctx.scene/fs/events/jobs/assets/data.element`, webview, receitas e fluxo de autoria com IA |
| Autoria com IA | [18-autoria-com-ia.md](18-autoria-com-ia.md) | system prompt/skill, tabela porta × capability, receitas copiáveis, erros comuns e prompts prontos |

Exemplos novos da plataforma: `plugins-exemplo/cena-resumo/` (`ctx.scene`) e `plugins-exemplo/relatorio-html/` (`ctx.fs.save`); o exportador completo de referência, com janela, escolha do destino (`ctx.fs`) e tarefa longa (`ctx.jobs`), é `plugins-exemplo/exportar-ingetrazo/`.

## 10. Manifesto 2.x e limites relevantes

Campos do manifesto 2.0 (`PluginManifestV2`; detalhes em [08 §2](08-suplementos-v2.md#2-manifesto-20-manifestjson) e [13 §1](13-guia-plataforma.md#1-manifesto-2x-e-capabilities)): `manifestVersion` (`2`), `id` (reverso-DNS, ≤100), `name` (≤80), `version` (semver, ≤40), `hestiaApi` (`"major.minor"`, hoje `"1.0"`), `runtime` (`declarative | script | external`), `description?` (≤400), `author?` (≤120), `homepage?` (`https://`, ≤200), `license?` (≤40), `capabilities[]` (≤40, únicas, com dependências), `entry?` (só `script`, `.js`/`.mjs` ≤200), `limits?` (só `script`), `external?` (só `external`), `dataSchema?` (1..9999, padrão 1), `contributes?` (≤200 entradas no total), `i18n?` (até 4 línguas, `pt`/`en` obrigatórios, 200 chaves, 200 caracteres). Campos desconhecidos são ignorados e descartados; o manifesto é dado não confiável (≤256 KiB).

| Limite | Valor |
|---|---|
| Worker `script` — tempo por chamada | padrão 2000 ms; teto 30000 ms (`limits.timeoutMs`; tempo esperando o host em porta não conta) |
| Importador/exportador — tempo do handler | 10 min, fixo do app (não usa `limits.timeoutMs`); janela com andamento e Cancelar. Para trabalho longo em outras ações, use `ctx.jobs` |
| Worker `script` — memória | padrão 64 MiB; teto 256 MiB (`limits.memoryMiB`; medido por código + mensagens) |
| Falhas | 3 em 60000 ms levam a `failed`/desativação |
| Lote `model.apply` | 5000 comandos e 8 MiB de JSON; profundidade 64; `maxCommandsPerAction` do manifesto só reduz (teto do manifesto 50000, teto efetivo do host 5000) |
| `ctx.fs` (`io.file`) | 512 MiB por arquivo lido/gravado; bloco `saveChunk` até 8 MiB; atalho `save` fatia em 2 MiB no Worker; até 20 extensões no `pick` |
| `ctx.jobs` (`jobs.run`) | 16 ativas/plugin, 64 no total; 2 rodando/plugin, 4 no total; timeout padrão 10 min (1 s a 1 h); nome ≤80; progresso ≤2048 bytes e mensagem ≤160; resultado ≤8 MiB; erro ≤500; 20 concluídas guardadas/plugin |
| `ctx.events` (`events.model`) | 64 assinaturas/plugin; profundidade de cadeia 8; 20 reações/s por plugin; 1000 eventos pendentes; `label` ≤200; `touchedIds` ≤10000 |
| `ctx.data` / `ctx.data.element` | 1 MiB/plugin, 4 MiB/projeto; chave ≤64; profundidade 16; JSON puro |
| Webview (`ui.webview`) | HTML 512 KiB; asset 2 MiB; total embutido 4 MiB; requisição 1 MiB; resposta 8 MiB; evento 256 KiB; profundidade JSON 12; 30 req/s; 8 em voo; RPC 10 s |
| Importar/exportar | arquivo até 64 MiB; importador até 5000 comandos |
| `.wasm` / pacote | 8 MiB por arquivo, 16 MiB no total, 200 arquivos/assets; `.wasm` 8 MiB/arquivo, 16 MiB somados, ≤200 assets ([12-wasm.md](12-wasm.md)) |
| Dados/Diversos | resultado de handler 4000 caracteres; verificação 200 itens/300 caracteres; quantitativo 5000 linhas; log 500 entradas × 500 caracteres; importação/exportação 64 MiB |
