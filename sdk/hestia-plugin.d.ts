/**
 * Tipos TypeScript das portas de um suplemento de script do Hestia (SDK, fase J do ADR 0057).
 *
 * Uso em JavaScript, no começo do `main.js`:
 *   // @ts-check
 *   /** @param {import('./hestia-plugin').HestiaContext} ctx *\/
 *   export async function contar(ctx) { ... }
 *
 * O `ctx` só traz as portas que o usuário CONCEDEU: sem `model.read` e sem `model.write` não existe `ctx.model`; sem
 * `plugindata.rw` não existe `ctx.data`; sem `io.file` não existe `ctx.fs`. Toda porta é assíncrona. Unidades do modelo: comprimento em metro (m), área em
 * metro quadrado (m2), volume em metro cúbico (m3), ângulo em radiano (rad). Este arquivo NÃO entra no `.hestiapkg`.
 */

/** Texto visível: uma string vale para os dois idiomas; ou `{ pt, en }`. */
export type HestiaText = string | { pt: string; en: string };

/** JSON puro (sem `undefined`, funções, `NaN`, `Infinity`). */
export type HestiaJson = null | boolean | number | string | HestiaJson[] | { [k: string]: HestiaJson };

/** Registro por suplemento (anel de 500 entradas, até 500 caracteres cada). Nunca registre dados do modelo. */
export interface HestiaLog {
  info(text: unknown): void;
  warn(text: unknown): void;
  error(text: unknown): void;
}

/** Cópia imutável do projeto (`model.read`). O formato é o `Project` do Hestia; aqui fica solto de propósito. */
export interface HestiaProject {
  readonly levels: ReadonlyArray<{ id: string; name: string; elevation: number; [k: string]: unknown }>;
  readonly elements: { readonly [id: string]: { id: string; kind: string; [k: string]: unknown } };
  readonly [k: string]: unknown;
}

/** Malha triangulada da cena (mesma forma de `SceneMesh` do contrato de cena). */
export interface HestiaMesh {
  vertexCount: number;
  indexCount: number;
  positions: number[];
  normals?: number[];
  uvs?: number[];
  indices: number[];
  /** Um grupo por material (intervalo do índice). */
  groups: Array<{ start: number; count: number; materialId: string | null }>;
  hash: string;
}

/** Entidade da cena tesselada (`SceneEntity`); `kind` livre, inclusive `generic` (IFC/MEP). */
export interface HestiaSceneEntity {
  id: string;
  kind: string;
  name?: string;
  levelId?: string;
  materialIds?: string[];
  /** Matriz local→mundo, 16 números em ordem de colunas. */
  transform: number[];
  /** null = entidade sem geometria própria (agrupador). */
  mesh: HestiaMesh | null;
  visible: boolean;
}

export interface HestiaSceneMaterial {
  id: string;
  name: string;
  /** #rrggbb */
  color: string;
  gloss: number;
  opacity: number;
  textures?: Array<{ slot: 'color' | 'normal' | 'roughness'; textureId: string }>;
  textureMapping?: {
    scaleMeters: number;
    rotationDeg: number;
    offsetMeters: [number, number];
    repeat: boolean;
  };
}

export interface HestiaSceneTexture {
  id: string;
  mime: string;
  hash: string;
  uri: string;
}

/** Conteúdo da cena tesselada (`scene.read` e input `scene` do exportador). */
export interface HestiaSceneContent {
  projectId: string;
  projectName: string;
  entities: HestiaSceneEntity[];
  materials: HestiaSceneMaterial[];
  textures: HestiaSceneTexture[];
}

/** Bytes de uma textura referenciada por `SceneTexture.id`. */
export interface HestiaSceneTextureData {
  mime: string;
  bytes: Uint8Array;
}

/** Porta da cena tesselada (`scene.read`): tudo é cópia; o script não altera o projeto. */
export interface HestiaScene {
  /** Cópia da cena atual: cena + id estável do projeto. */
  read(): Promise<HestiaSceneContent>;
  /** Bytes de uma textura referenciada por `SceneTexture.id` (ou null se não existir/indisponível). */
  texture(id: string): Promise<HestiaSceneTextureData | null>;
}

/** Caixa alinhada aos eixos, em metros (coordenadas de mundo). */
export interface HestiaGeometryBBox {
  min: [number, number, number];
  max: [number, number, number];
}

export interface HestiaGeometryRaycastOptions {
  /** Distância máxima do raio, em metros. */
  maxDistance?: number;
}

/** Primeiro triângulo atingido pelo raio (direção normalizada pelo host; distância em metros). */
export interface HestiaGeometryRaycastHit {
  elementId: string;
  distance: number;
  point: [number, number, number];
  /** Índice do triângulo atingido na malha (0 = primeiro triângulo). */
  faceIndex: number;
}

/** Polígono 2D em metros: anel externo seguido de furos; cada anel é uma lista de `[x, y]` (sem repetir o 1º no fim). */
export type HestiaGeometryPolygon = Array<Array<[number, number]>>;
/** Conjunto de polígonos 2D (MultiPolygon), em metros. */
export type HestiaGeometryMultiPolygon = HestiaGeometryPolygon[];

export interface HestiaGeometryFaceInfo {
  face: string;
  kind: 'wall' | 'floor' | 'slab';
}

/** Face paramétrica desdobrada em 2D `(u, v)` (metros), com furos e aberturas. */
export interface HestiaGeometryFace {
  elementId: string;
  elementKind: 'wall' | 'floor' | 'slab';
  face: string;
  layer: number | 'all';
  width: number;
  height: number;
  isCurved: boolean;
  curveRadius: number | null;
  concave: boolean;
  defaultMaterialId: string;
  /** Contorno 2D da face em (u, v); furos dentro de cada polígono. */
  boundary: HestiaGeometryMultiPolygon;
  openings: Array<{
    openingId: string;
    kind: string;
    rect: { u0: number; v0: number; u1: number; v1: number };
    label: string;
  }>;
  layerDividers: Array<{ layerIndex: number; label: string; materialId: string; u0: number; v0: number; u1: number; v1: number }>;
  crossWalls: Array<{ wallId: string; u0: number; u1: number; v0: number; v1: number }>;
}

/**
 * Kernel geométrico 2D (`ctx.geometry.kernel`, capability `geometry.kernel`): booleanas e offset sobre MultiPolygon
 * em metros. **Só 2D** — não há booleanas 3D nem fillet neste kernel.
 */
export interface HestiaGeometryKernel {
  union(a: HestiaGeometryMultiPolygon, b: HestiaGeometryMultiPolygon): Promise<HestiaGeometryMultiPolygon>;
  difference(a: HestiaGeometryMultiPolygon, b: HestiaGeometryMultiPolygon): Promise<HestiaGeometryMultiPolygon>;
  intersection(a: HestiaGeometryMultiPolygon, b: HestiaGeometryMultiPolygon): Promise<HestiaGeometryMultiPolygon>;
  /** Dilata (`delta > 0`) ou contrai (`delta < 0`) o contorno, em metros. */
  offset(m: HestiaGeometryMultiPolygon, delta: number): Promise<HestiaGeometryMultiPolygon>;
  /** Fecha folgas menores que `eps` metros (padrão do kernel: 3e-6). */
  closeGaps(m: HestiaGeometryMultiPolygon, eps?: number): Promise<HestiaGeometryMultiPolygon>;
  /** Área líquida em m² (soma dos polígonos menos os furos). */
  area(m: HestiaGeometryMultiPolygon): Promise<number>;
}

/**
 * Consultas espaciais/geométricas (`ctx.geometry`, capabilities `geometry.query` + `model.read`). A cena vem
 * triangulada e em coordenadas de mundo; sem `geometry.query` concedida `ctx.geometry` não existe. Sem
 * `geometry.kernel` concedida, `ctx.geometry.kernel` não existe.
 */
export interface HestiaGeometry {
  /** BBox das entidades (sem ids = todas com malha); entidades sem malha ficam de fora do objeto. */
  bbox(ids?: string[]): Promise<Record<string, HestiaGeometryBBox>>;
  /** Cópia da malha da entidade em coordenadas de mundo (triângulos), ou null se não existir/sem malha. */
  mesh(id: string): Promise<HestiaMesh | null>;
  /** Ids das entidades cuja bbox intersecta a caixa (inclusive). */
  inBox(min: [number, number, number], max: [number, number, number]): Promise<string[]>;
  /** Primeiro triângulo atingido pelo raio (direção não precisa ser unitária); null se nada for atingido. */
  raycast(
    origin: [number, number, number],
    direction: [number, number, number],
    opts?: HestiaGeometryRaycastOptions,
  ): Promise<HestiaGeometryRaycastHit | null>;
  /** Faces paramétricas disponíveis da entidade (paredes, pisos e lajes). */
  faceList(id: string): Promise<HestiaGeometryFaceInfo[]>;
  /** Face desdobrada em 2D `(u, v)`, com furos e aberturas; null se não existir/não for desdobrável. */
  face(id: string, face: string, layer?: number | 'all'): Promise<HestiaGeometryFace | null>;
  /** Operações de kernel 2D; só existe com `geometry.kernel` concedida. */
  readonly kernel?: HestiaGeometryKernel;
}

export interface HestiaFsPickOptions {
  /** Título sugerido ao seletor do host. */
  title?: string;
  /** Extensões aceitas (sem ponto, ex.: `["csv", "json"]`); vazio/ausente = qualquer arquivo. */
  extensions?: string[];
}

/** Arquivo escolhido pelo usuário (cópia dos bytes). */
export interface HestiaFsPickedFile {
  name: string;
  bytes: Uint8Array;
}

export interface HestiaFsSaveOptions {
  name: string;
  mime?: string;
}

/**
 * Porta de arquivos (`io.file`): toda leitura/gravação é mediada pelo usuário. A gravação em blocos escreve
 * direto no destino escolhido (no desktop, arquivo `.part` + renomeação atômica); no navegador, sem a File System
 * Access API, os blocos são acumulados em memória e entregues como download ao final de `saveEnd`.
 */
export interface HestiaFs {
  /** Abre o seletor do host e devolve o arquivo escolhido (cópia dos bytes) ou null. */
  pick(opts?: HestiaFsPickOptions): Promise<HestiaFsPickedFile | null>;
  /** Inicia uma gravação mediada pelo usuário. Devolve um id de escrita ou null se cancelou. */
  saveBegin(opts: HestiaFsSaveOptions): Promise<{ id: string } | null>;
  /** Escreve um bloco (Uint8Array, até 8 MiB); resolve quando o host aceitou o bloco. */
  saveChunk(id: string, bytes: Uint8Array): Promise<void>;
  /** Conclui a gravação e devolve o nome final. */
  saveEnd(id: string): Promise<{ name: string }>;
  /** Cancela e descarta a gravação em andamento. */
  saveAbort(id: string): Promise<void>;
  /** Atalho: arquivo inteiro numa chamada (fatia em blocos de 2 MiB no Worker; sem o teto de 64 MiB do retorno de handler). */
  save(name: string, bytes: Uint8Array | string, mime?: string): Promise<{ name: string }>;
}

/** Resultado de `model.apply`: lote aplicado inteiro (um passo de Desfazer) ou recusado inteiro. */
export type HestiaApplyResult = { ok: true; applied: number } | { ok: false; index: number; error: string };

/** Porta do modelo. `read` exige `model.read`; `apply` e `newId` exigem `model.write` (que exige `model.read`). */
export interface HestiaModel {
  read?(): Promise<HestiaProject>;
  /**
   * Aplica uma lista de comandos de `packages/model` (lista branca; ver docs/plugins/10-referencia-da-api.md). Atômico.
   * `index: -1` = o lote todo foi recusado (formato, tamanho ou permissão).
   */
  apply?(label: string, commands: HestiaCommand[]): Promise<HestiaApplyResult>;
  /** Pede um id novo ao Hestia (`prefix`: letras minúsculas e dígitos, até 16). Ids inventados pelo script são recusados. */
  newId?(prefix: string): Promise<string>;
}

/** Um comando de modelo: objeto com `type` (ex.: `addWall`) e os campos daquele comando. */
export interface HestiaCommand {
  type: string;
  [k: string]: unknown;
}

/** Dados do próprio suplemento ligados a um elemento existente (mesmo `plugindata.rw` e mesmos limites). */
export interface HestiaDataElement {
  get(elementId: string, key: string): Promise<HestiaJson | undefined>;
  keys(elementId: string): Promise<string[]>;
  set(elementId: string, key: string, value: HestiaJson): Promise<void>;
  delete(elementId: string, key: string): Promise<void>;
}

/** Espaço de dados do PRÓPRIO suplemento (`plugindata.rw`): JSON puro, 1 MiB por suplemento, chaves de até 64 caracteres. */
export interface HestiaData {
  get(key: string): Promise<HestiaJson | undefined>;
  /** Rejeita se o espaço estiver somente leitura (o projeto traz um `dataSchema` maior que o instalado) ou passar do limite. */
  set(key: string, value: HestiaJson): Promise<void>;
  delete(key: string): Promise<void>;
  /** Dados do produto ligados a um elemento existente (mesmo `plugindata.rw` e limites). */
  readonly element: HestiaDataElement;
}

/**
 * Assets `.wasm` do próprio pacote (docs/plugins/12-wasm.md): sem permissão extra, o host só entrega os arquivos
 * `.wasm` validados do próprio suplemento. `bytes` devolve uma cópia e rejeita/nunca aceita nomes fora do padrão.
 */
export interface HestiaAssets {
  /** Nomes dos assets `.wasm` do pacote, em ordem alfabética (ex.: `wasm/calc.wasm`). */
  list(): Promise<string[]>;
  /** Bytes de um asset `.wasm` do pacote (cópia) ou `null` se não existir. */
  bytes(name: string): Promise<Uint8Array | null>;
}

/** Eventos do modelo que `ctx.events.on` aceita assinar (`events.model`, exige também `model.read`). */
export type HestiaModelEventKind =
  | 'model.change'
  | 'model.commit'
  | 'model.undo'
  | 'model.redo'
  | 'document.open'
  | 'document.save';

/** Evento entregue ao ouvinte de `ctx.events.on`. */
export interface HestiaModelChange {
  kind: HestiaModelEventKind;
  /** Versão do store do modelo no instante do evento. */
  version: number;
  origin: 'user' | 'plugin' | 'remote' | 'undo' | 'redo' | 'load' | 'save';
  /** true em commit/save/open/undo/redo/remote; false em `model.change` incremental. */
  committed: boolean;
  label?: string;
  touchedIds?: string[];
  /** Preenchido quando `origin === 'plugin'`. */
  pluginId?: string;
}

/** Reação opcional de um updater: comandos validados, aplicados pelo host como UM passo de desfazer. */
export interface HestiaModelReaction {
  commands: HestiaCommand[];
  label?: string;
}

/** Porta de eventos do modelo (`ctx.events`, capability `events.model` + `model.read`). */
export interface HestiaEvents {
  /** Assina um evento; o ouvinte pode devolver `{ commands, label }` para reagir de forma transacional. */
  on(kind: HestiaModelEventKind, handler: (change: HestiaModelChange) => HestiaModelReaction | void | null | Promise<HestiaModelReaction | void | null>): () => void;
}

/** Progresso de um job: número 0..1 ou objeto com fração/contagem/mensagem. */
export type HestiaJobProgress = number | { fraction?: number; done?: number; total?: number; message?: string };

/** Trabalho em segundo plano (`ctx.jobs.run`, capability `jobs.run`): roda fora da fila de chamadas do script. */
export interface HestiaJobSpec<Result = unknown> {
  name: string;
  run(signal: AbortSignal, progress: (progress: HestiaJobProgress, message?: string) => void): Promise<Result> | Result;
}

export interface HestiaJobHandle<Result = unknown> {
  id: string;
  done: Promise<Result>;
}

export interface HestiaJobs {
  run<Result = unknown>(spec: HestiaJobSpec<Result>): Promise<HestiaJobHandle<Result>>;
}

/** Sobreposição efêmera de resultado no viewport (`ctx.overlay`, `view.overlay` + `model.read`). */
export interface HestiaOverlay {
  /** Substitui a sobreposição; devolve a revisão global. */
  set(overlay: unknown): Promise<number>;
  /** Atualiza partes da sobreposição atual (`{ layers?, legend? }`); `legend: null` remove a legenda. */
  update(patch: unknown): Promise<number>;
  /** Remove a sobreposição do plugin. */
  clear(): Promise<void>;
}

/** O que cada handler recebe como primeiro argumento. */
export interface HestiaContext {
  readonly pluginId: string;
  readonly log: HestiaLog;
  /** Só existe com `scene.read` concedida no runtime `script`. */
  readonly scene?: HestiaScene;
  /** Só existe com `io.file` concedida no runtime `script`/`external`. */
  readonly fs?: HestiaFs;
  readonly model?: HestiaModel;
  readonly data?: HestiaData;
  /** Runtime `script`: assets `.wasm` do próprio pacote (presente quando o host liga a porta). */
  readonly assets?: HestiaAssets;
  /** Só existe com `events.model` (e `model.read`) concedidas no runtime `script`/`external`. */
  readonly events?: HestiaEvents;
  /** Só existe com `jobs.run` concedida no runtime `script`/`external`. */
  readonly jobs?: HestiaJobs;
  /** Só existe com `geometry.query` (+ `model.read`) concedida; `kernel` só com `geometry.kernel`. */
  readonly geometry?: HestiaGeometry;
  /** Só existe com `view.overlay` (e `model.read`) concedidas no runtime `script`. */
  readonly overlay?: HestiaOverlay;
}

// ---- resultados dos handlers ----

/** Resultado de um handler de comando/botão: texto, `{ title?, message }`, ou qualquer JSON (mostrado como texto). */
export type HestiaHandlerResult = void | null | HestiaText | { title?: HestiaText; message: HestiaText } | HestiaJson;

/** Valores validados de um diálogo (`length` em metro, `angle` em radiano). */
export type HestiaDialogValues = Record<string, number | string | boolean>;

/** Handler de ação: comando, botão de diálogo ou de painel. `values` só existe quando vem de diálogo/painel. */
export type HestiaHandler<V = HestiaDialogValues | undefined> = (ctx: HestiaContext, values: V) => HestiaHandlerResult | Promise<HestiaHandlerResult>;

/** Item que um handler de verificação (`checks[].handler`) devolve: a lista vira itens do painel de problemas. */
export interface HestiaCheckIssue {
  elementId?: string;
  /** Sem `message`, vale a da verificação preenchida com os campos do elemento. */
  message?: string;
}
export type HestiaCheckHandler = (ctx: HestiaContext) => HestiaCheckIssue[] | Promise<HestiaCheckIssue[]>;

/**
 * Exportador (`exporters[].handler`): recebe o projeto, o nome sugerido e (só com `scene.read` concedida) a cena
 * tesselada; devolve texto/bytes ou `{ data, name? }`.
 */
export type HestiaExporter = (
  ctx: HestiaContext,
  input: { project: HestiaProject; fileName: string; scene?: HestiaSceneContent },
) => string | Uint8Array | { data: string | Uint8Array; name?: string } | Promise<string | Uint8Array | { data: string | Uint8Array; name?: string }>;

/** Importador (`importers[].handler`): recebe o arquivo escolhido; devolve um lote de comandos (aplicado só após a prévia). */
export type HestiaImporter = (
  ctx: HestiaContext,
  file: { name: string; bytes: Uint8Array },
) => HestiaCommand[] | { commands: HestiaCommand[]; report?: string } | Promise<HestiaCommand[] | { commands: HestiaCommand[]; report?: string }>;

// ---- ferramentas interativas (`tools`) ----

export interface HestiaPoint {
  /** Metro. */
  x: number;
  y: number;
}
export type HestiaToolCollected = HestiaPoint | HestiaPoint[] | { elementId: string };
export type HestiaPromptKind = 'point' | 'line' | 'polyline' | 'pick-element';

export type HestiaToolEvent =
  | { type: 'start'; tool: string; prompts: Array<{ key: string; kind: HestiaPromptKind }>; values?: HestiaDialogValues }
  | { type: 'point'; key: string; kind: HestiaPromptKind; point: HestiaPoint; elementId?: string; complete: boolean; collected: Record<string, HestiaToolCollected> }
  | { type: 'move'; key: string; point: HestiaPoint; collected: Record<string, HestiaToolCollected> }
  | { type: 'key'; key: 'Enter' | 'Tab' | 'Space' }
  | { type: 'cancel' };

export interface HestiaToolDraft {
  lines: Array<{ a: HestiaPoint; b: HestiaPoint; dashed?: boolean }>;
  points: HestiaPoint[];
  labels: Array<{ at: HestiaPoint; text: string }>;
}

/** Resposta de `onCommit`. Rascunho: até 500 linhas, 500 pontos, 50 rótulos; coordenadas finitas até 1e6 m. */
export interface HestiaToolReply {
  draft?: HestiaToolDraft;
  commit?: { label: string; commands: HestiaCommand[] };
  message?: string;
  done?: boolean;
}
export type HestiaToolHandler = (ctx: HestiaContext, event: HestiaToolEvent) => HestiaToolReply | void | Promise<HestiaToolReply | void>;

// ---- manifesto 2.0 (subconjunto para autocompletar; o validador do Hestia é a fonte de verdade) ----

export type HestiaRuntime = 'declarative' | 'script' | 'external';
export type HestiaCapability =
  | 'scene.read' | 'camera.read' | 'events.subscribe' | 'camera.write' | 'overrides.write'
  | 'model.read' | 'model.write' | 'plugindata.rw'
  | 'ui.commands' | 'ui.ribbon' | 'ui.panels' | 'ui.dialogs' | 'ui.tools'
  | 'io.import' | 'io.export' | 'io.file' | 'events.model' | 'jobs.run'
  | 'ui.webview' | 'geometry.query' | 'geometry.kernel' | 'view.overlay' | 'net.fetch'
  | 'checks.run' | 'content.families' | 'content.materials' | 'content.schedules'
  | 'actions.model' | 'actions.project' | 'actions.docs' | 'actions.content' | 'actions.contribute'
  | 'view.capture' | 'session.own';

export interface HestiaManifest {
  manifestVersion: 2;
  /** Reverso-DNS minúsculo, por exemplo `com.minhaempresa.contador`. */
  id: string;
  name: string;
  /** semver `x.y.z`. */
  version: string;
  /** `major.minor` da API do Hestia (hoje `"1.0"`). */
  hestiaApi: string;
  runtime: HestiaRuntime;
  description?: string;
  author?: string;
  homepage?: string;
  license?: string;
  capabilities: HestiaCapability[];
  /** Só `script`: arquivo `.js`/`.mjs` do pacote. */
  entry?: string;
  limits?: { timeoutMs?: number; memoryMiB?: number; maxCommandsPerAction?: number };
  dataSchema?: number;
  contributes?: { [ponto: string]: unknown };
  i18n?: Record<string, Record<string, string>>;
}
