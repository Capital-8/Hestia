import { produce } from 'immer';
import { checkStructuralFields } from './camposEstruturais.ts';
import { applyCommand, type Command } from './commands.ts';
import { footingOutlineIssue } from './footing.ts';
import type { ProjectStore } from './history.ts';
import { newId } from './ids.ts';
import { assertPlainJson } from './pluginData.ts';
import { genericIssue, type Id, type Project } from './types.ts';
import { validateProject } from './validate.ts';
import { MEP_ALLOWED_COMMANDS, checkPluginMepCommand } from './pluginCommandsMep.ts';
/**
 * Escrita de plugins no modelo (docs/plugins/08 §6, decisão 0057). O plugin envia `unknown[]`; o host:
 *  1. confere o formato (JSON puro), o tamanho e a LISTA BRANCA de tipos de `Command` (abaixo);
 *  2. confere os argumentos (ids novos emitidos pelo host, ids existentes, tipos só sob `<pluginId>:`);
 *  3. aplica tudo numa cópia (ensaio) e recusa o lote se algum comando falhar ou surgir erro novo de `validateProject`;
 *  4. só então grava, como UM passo de desfazer. Falha em qualquer ponto = nada muda e nada entra no histórico.
 * O plugin nunca recebe o `Project` mutável nem o `ProjectStore`.
 */
export const PLUGIN_BATCH_LIMITS = {
  /** Comandos por lote. */
  maxCommands: 5000,
  /** 8 mebibytes (8.388.608 bytes) de JSON por lote. */
  maxBytes: 8 * 1024 * 1024,
  /** Profundidade máxima de um comando. */
  maxDepth: 64,
  /** Ids emitidos por plugin que ainda não foram usados. */
  maxIssuedIds: 100_000,
} as const;
export type PluginBatchResult = { ok: true; applied: number } | { ok: false; index: number; error: string };

/** Comandos que criam elemento: tipo -> campo do comando que carrega o elemento (o id do elemento deve ser emitido pelo host). */
const ADD_ELEMENT: Record<string, string> = {
  addWall: 'wall', addCadDrawing: 'cad', addGeneric: 'generic', addOpening: 'opening', addFloor: 'floor', addSlab: 'slab',
  addRoof: 'roof', addCeiling: 'ceiling', addRoom: 'room', addStair: 'stair', addRamp: 'ramp', addGuardaCorpo: 'guardaCorpo',
  addColumn: 'column', addBeam: 'beam', addFooting: 'footing',
  addTerrain: 'terrain', addTerrainRegion: 'regiao', addLot: 'lot', addMass: 'mass',
};
/** Comandos `{ id, patch }` sobre um elemento existente. */
const UPDATE_ONE = new Set([
  'updateCadDrawing', 'updateGeneric', 'updateCeiling', 'updateRoom', 'updateGuardaCorpo',
  'updateTerrain', 'updateTerrainRegion', 'updateLot', 'updateMass',
]);
/** Comandos `{ id }` sobre um elemento existente (além dos campos específicos validados abaixo). */
const ID_ONLY = new Set([
  'detachOutline', 'relinkOutline', 'setWallEnds', 'removeCeiling', 'detachCeilingRoom', 'removeRoom', 'deleteGuardaCorpo',
  'setRoomReference', 'setRoomLabel', 'setTerrainRegionContorno', 'setMassSecoes', 'setMassArranjo', 'setLotContorno',
]);
/** Tipos e materiais: tipo de comando -> campo que carrega o objeto (cujo `id` deve começar por `<pluginId>:`). */
const UPSERT_TYPE: Record<string, string> = {
  upsertWallType: 'wallType', upsertCeilingType: 'ceilingType', upsertRoofType: 'roofType', upsertStairType: 'stairType',
  upsertRampType: 'rampType', upsertSlabType: 'slabType', upsertFloorType: 'floorType', upsertOpeningType: 'openingType',
  upsertTipoGuardaCorpo: 'tipo', upsertMullionType: 'mullionType', upsertCurtainPanelType: 'panelType', upsertMaterial: 'material',
  upsertColumnType: 'columnType', upsertBeamType: 'beamType', upsertFootingType: 'footingType', upsertPileType: 'pileType',
  upsertPerfilNorma: 'perfil', upsertTerrainType: 'tipo',
};
const DELETE_TYPE = new Set([
  'deleteWallType', 'deleteCeilingType', 'deleteRoofType', 'deleteStairType', 'deleteRampType', 'deleteSlabType',
  'deleteFloorType', 'deleteTipoGuardaCorpo', 'deleteMullionType', 'deleteCurtainPanelType',
  'deleteOpeningType', 'deleteMaterial', // SUPLEMENTOS:
  'deleteColumnType', 'deleteBeamType', 'deleteFootingType', 'deletePileType', 'deletePerfilNorma', 'removeTerrainType',
]);
/** Anotações de planta/corte: comando de criação -> campo que carrega o objeto com `id` novo. */
const ADD_ANNOTATION: Record<string, string> = {
  addDimension: 'dimension', addText: 'text', addRoomSeparator: 'separator',
  addDetailLine: 'item', addDetailRegion: 'item', addTag: 'item', addSpot: 'item', addRevisionCloud: 'item', addSymbol: 'item',
};
const UPDATE_ANNOTATION = new Set([
  'updateDimension', 'updateText', 'updateRoomSeparator', 'updateDetailLine', 'updateDetailRegion',
  'updateTag', 'updateSpot', 'updateRevisionCloud', 'updateSymbol',
]);
const REMOVE_ANNOTATION = new Set([
  'removeDimension', 'removeText', 'removeRoomSeparator', 'removeDetailLine', 'removeDetailRegion',
  'removeTag', 'removeSpot', 'removeRevisionCloud', 'removeSymbol',
]);
/** Parede cortina: edições seguras sobre uma parede existente (a validação de geometria/limites fica no comando). */
const CURTAIN_WALL_COMMANDS = new Set([
  'addGridLine', 'moveGridLine', 'lockGridLine', 'removeGridLine', 'removeSegment', 'restoreSegment',
  'setLineMullion', 'clearLineOverride', 'setCellPanel', 'clearCellOverride', 'normalizarSobrescritas',
  'setCellOpening', 'updateCellOpening', 'removeCellOpening', 'setCurtainHost', 'clearCurtainHost',
]);
/** `groupId`: a pertença a um conjunto de componentes é do conjunto (`upsertComponentGroup`); mudar só o campo deixa conjunto e membro incoerentes. */
const PROTECTED_KEYS = ['id', 'kind', 'order', 'groupId'] as const;

/** Tipos de `Command` permitidos a plugin com `model.write` (o resto é recusado: apagar nível, importar em massa, `plugins` alheio...). */
export const PLUGIN_ALLOWED_COMMANDS: ReadonlySet<string> = new Set([
  ...Object.keys(ADD_ELEMENT), 'addCeilings', ...UPDATE_ONE, ...ID_ONLY, ...Object.keys(UPSERT_TYPE), ...DELETE_TYPE,
  'updateElements', 'deleteElements', 'transform', 'splitWall', 'setJoin', 'setOpeningHost',
  'setOpeningPlane', 'setElementLevel', 'setFacePaint', 'removeFacePaint',
  'duplicateCeilingType', 'relinkCeilingRoom', 'editTerrainFontes',
  ...CURTAIN_WALL_COMMANDS,
  ...Object.keys(ADD_ANNOTATION), ...UPDATE_ANNOTATION, ...REMOVE_ANNOTATION,
  'addRoomTag', 'updateRoomTag', 'removeRoomTag',
  'setPluginData', 'deletePluginData', 'setElementPluginData', 'deleteElementPluginData',
  ...MEP_ALLOWED_COMMANDS,
]);

/** Emite ids novos (via `newId` do host) e lembra quais foram pedidos por plugin: ids inventados pelo plugin são recusados. */
export class PluginIdIssuer {
  private issued = new Map<string, Set<Id>>();

  issue(pluginId: string, prefix: string): Id {
    if (!/^[a-z][a-z0-9]{0,15}$/.test(prefix)) throw new Error('Prefixo de id inválido (letras minúsculas e dígitos, até 16).');
    const set = this.issued.get(pluginId) ?? new Set<Id>();
    if (set.size >= PLUGIN_BATCH_LIMITS.maxIssuedIds) throw new Error('Ids demais pedidos sem uso.');
    const id = newId(prefix);
    set.add(id);
    this.issued.set(pluginId, set);
    return id;
  }

  /**
   * Reconhece um id que o PRÓPRIO host gerou para o plugin fora de `newId` (ex.: cotas automáticas, cujo id fixo permite
   * substituir a geração anterior). Só o host chama; nunca com id vindo do plugin.
   */
  adopt(pluginId: string, id: Id): void {
    const set = this.issued.get(pluginId) ?? new Set<Id>();
    if (!set.has(id) && set.size >= PLUGIN_BATCH_LIMITS.maxIssuedIds) throw new Error('Ids demais pedidos sem uso.');
    set.add(id);
    this.issued.set(pluginId, set);
  }

  has(pluginId: string, id: Id): boolean {
    return this.issued.get(pluginId)?.has(id) ?? false;
  }
}

export interface PluginBatchOptions {
  pluginId: string;
  /** Rótulo do passo de desfazer, já com o nome do plugin (ex.: "Grade de pilares: gerar"). */
  label: string;
  commands: unknown;
  isIssuedId: (id: Id) => boolean;
  /** `dataSchema` do manifesto instalado (padrão 1) e versão do plugin: o host os impõe aos comandos de dados. */
  dataSchema?: number;
  version?: string;
  /** Teto menor que o do host (ex.: `limits.maxCommandsPerAction` do manifesto); nunca amplia. */
  maxCommands?: number;
  /** Revisão otimista: se `store.version` mudou desde este valor, o lote é recusado sem alterar nada. */
  expectedVersion?: number;
  familyFromLibrary?: (id: string) => import('./familia/tipos.ts').Familia | undefined; // opcional; ausente = biblioteca do modelo
}

class BatchError extends Error {
  constructor(readonly index: number, message: string) { super(message); }
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const str = (v: unknown, what: string): string => {
  if (typeof v !== 'string' || v.length === 0 || v.length > 200) throw new Error(`${what} inválido.`);
  return v;
};

interface Scope {
  pluginId: string;
  /** Cópia do projeto antes do lote (para checar níveis e referências fixas como em `Generic`). */
  project: Project;
  /** Ids de elementos existentes (mais os criados no lote). */
  known: Set<Id>;
  /** Outros ids criados no lote (anotações, linhas de cortina...), para não colidirem com elementos. */
  created: Set<Id>;
  /** Ids de elementos apagados no lote: não podem voltar a ser usados nele. */
  removed: Set<Id>;
  isIssuedId: (id: Id) => boolean;
  dataSchema: number;
  version?: string; familyFromLibrary?: (id: string) => import('./familia/tipos.ts').Familia | undefined;
}

function newElementId(sc: Scope, id: unknown): Id {
  const s = str(id, 'Id do elemento');
  if (!sc.isIssuedId(s)) throw new Error(`Id "${s}" não foi emitido pelo host (use model.newId).`);
  if (sc.known.has(s) || sc.created.has(s)) throw new Error(`Id "${s}" já existe no projeto.`);
  sc.known.add(s);
  sc.created.add(s);
  return s;
}

/** Id de objeto não-elemento (anotação): também precisa ter sido emitido pelo host e ser novo no lote. */
function newObjectId(sc: Scope, id: unknown, what = 'Id'): Id {
  const s = str(id, what);
  if (!sc.isIssuedId(s)) throw new Error(`Id "${s}" não foi emitido pelo host (use model.newId).`);
  if (sc.known.has(s) || sc.created.has(s)) throw new Error(`Id "${s}" já existe no projeto.`);
  sc.created.add(s);
  return s;
}

function existing(sc: Scope, id: unknown): Id {
  const s = str(id, 'Id');
  if (sc.removed.has(s)) throw new Error(`Elemento apagado no lote: ${s}.`);
  if (!sc.known.has(s)) throw new Error(`Elemento inexistente: ${s}.`);
  return s;
}

function checkPatch(patch: unknown): void {
  if (!isObj(patch)) throw new Error('Alteração (patch) inválida.');
  for (const k of PROTECTED_KEYS) if (k in patch) throw new Error(`O patch não pode alterar "${k}".`);
}

function ownTypeId(sc: Scope, id: unknown): void {
  const s = str(id, 'Id do tipo');
  if (!s.startsWith(`${sc.pluginId}:`) || s.length === sc.pluginId.length + 1) throw new Error(`Id de tipo "${s}" deve começar por "${sc.pluginId}:".`);
}

function checkIds(sc: Scope, ids: unknown): void {
  if (!Array.isArray(ids) || ids.length === 0) throw new Error('Lista de ids ausente.');
  for (const id of ids) existing(sc, id);
}

function checkIdMap(sc: Scope, map: unknown): void {
  if (!isObj(map)) throw new Error('idMap inválido.');
  for (const [from, to] of Object.entries(map)) { existing(sc, from); newElementId(sc, to); }
}

function checkCurtainCommand(sc: Scope, c: Record<string, unknown>): void {
  const type = c.type as string;
  if (type === 'normalizarSobrescritas') {
    if (c.wallId !== undefined) existing(sc, c.wallId);
    return;
  }
  existing(sc, c.wallId);
  switch (type) {
    case 'addGridLine':
      if (!isObj(c.line)) throw new Error('Linha da grade ausente.');
      str(c.line.id, 'Id da linha da grade');
      break;
    case 'moveGridLine':
    case 'lockGridLine':
    case 'removeGridLine':
    case 'setLineMullion':
    case 'clearLineOverride':
      if (!isObj(c.line)) throw new Error('Referência de linha ausente.');
      if (type === 'setLineMullion' && c.mullionTypeId !== null) str(c.mullionTypeId, 'Id do tipo de montante');
      break;
    case 'removeSegment':
    case 'restoreSegment':
      if (!isObj(c.line)) throw new Error('Referência de linha ausente.');
      if (!Number.isInteger(c.k) || (c.k as number) < 0) throw new Error('Índice de segmento inválido.');
      break;
    case 'setCellPanel':
      str(c.panelTypeId, 'Id do tipo de painel');
      break;
    case 'setCellOpening':
      str(c.openingTypeId, 'Id do tipo de abertura');
      break;
    case 'updateCellOpening':
      checkPatch(c.patch);
      break;
    case 'setCurtainHost':
      if (!isObj(c.host)) throw new Error('Hospedeiro da cortina ausente.');
      break;
  }
}

const STRUCTURAL_TYPE_COMMANDS = new Set([
  'upsertWallType', 'upsertFloorType', 'upsertSlabType', 'upsertColumnType', 'upsertBeamType', 'upsertFootingType',
]);
const STRUCTURAL_ELEMENT_COMMANDS = new Set(['addWall', 'addFloor', 'addSlab', 'addColumn', 'addBeam', 'addFooting']);

function checkCommand(sc: Scope, c: Record<string, unknown>): void {
  const type = c.type as string;
  if (ADD_ELEMENT[type]) {
    const el = c[ADD_ELEMENT[type]!];
    if (!isObj(el)) throw new Error('Elemento ausente no comando.');
    newElementId(sc, el.id);
    if (STRUCTURAL_ELEMENT_COMMANDS.has(type)) checkStructuralFields(el, `elemento ${String(el.id)}`);
    if (type === 'addFooting' && el.outline !== undefined) {
      const issue = footingOutlineIssue(el.outline);
      if (issue) throw new Error(issue);
    }
    if (type === 'addGeneric') {
      if ('order' in el) throw new Error('O objeto genérico não pode informar "order".');
      const issue = genericIssue(el, sc.project.levels);
      if (issue) throw new Error(issue);
    }
  } else if (type === 'addCeilings') {
    if (!Array.isArray(c.ceilings)) throw new Error('Lista de forros ausente.');
    for (const el of c.ceilings) newElementId(sc, isObj(el) ? el.id : undefined);
  } else if (UPDATE_ONE.has(type)) {
    existing(sc, c.id);
    checkPatch(c.patch);
  } else if (type === 'updateElements') {
    checkIds(sc, c.ids);
    checkPatch(c.patch);
    const patch = c.patch;
    if (isObj(patch) && ['estrutural', 'armadura', 'recobrimentoMm', 'marca', 'marcaFixa', 'armaduraPosicoes', 'armadurasApoio', 'armaduraBalanco'].some((k) => k in patch)) {
      checkStructuralFields(patch, 'patch do elemento');
    }
  } else if (ID_ONLY.has(type)) {
    existing(sc, c.id);
  } else if (type === 'relinkCeilingRoom') {
    existing(sc, c.id);
    existing(sc, c.roomId);
  } else if (type === 'editTerrainFontes') {
    existing(sc, c.terrenoId);
    if (!Array.isArray(c.ops)) throw new Error('Operações do terreno ausentes.');
  } else if (type === 'duplicateCeilingType') {
    str(c.id, 'Id do tipo de origem');
    ownTypeId(sc, c.newId);
  } else if (UPSERT_TYPE[type]) {
    const o = c[UPSERT_TYPE[type]!];
    if (!isObj(o)) throw new Error('Objeto do tipo ausente.');
    ownTypeId(sc, o.id);
    if (STRUCTURAL_TYPE_COMMANDS.has(type)) checkStructuralFields(o, `tipo ${String(o.id)}`);
  } else if (DELETE_TYPE.has(type)) {
    ownTypeId(sc, c.id);
  } else if (type === 'deleteElements') {
    checkIds(sc, c.ids);
    for (const id of c.ids as Id[]) sc.removed.add(id);
  } else if (type === 'transform') {
    checkIds(sc, c.ids);
    if (c.copy !== undefined) checkIdMap(sc, isObj(c.copy) ? c.copy.idMap : undefined);
  } else if (type === 'splitWall') {
    existing(sc, c.id);
    newElementId(sc, c.newId);
    if (c.idMap !== undefined) checkIdMap(sc, c.idMap);
  } else if (type === 'setJoin') {
    if (!Array.isArray(c.ends)) throw new Error('Pontas ausentes.');
    for (const e of c.ends) existing(sc, isObj(e) ? e.wallId : undefined);
  } else if (type === 'setOpeningHost') {
    existing(sc, c.id);
    existing(sc, c.hostId);
  } else if (type === 'setOpeningPlane') {
    checkIds(sc, c.ids);
    if (c.plano !== null && !isObj(c.plano)) throw new Error('Plano do vão inválido.');
  } else if (type === 'setElementLevel') {
    checkIds(sc, c.ids);
    if (typeof c.levelId !== 'string' || !sc.project.levels.some((l) => l.id === c.levelId)) throw new Error(`Nível inexistente: ${String(c.levelId)}.`);
    if (c.keep !== 'elevation' && c.keep !== 'offset') throw new Error('Modo de manutenção de nível inválido.');
  } else if (type === 'setFacePaint') {
    existing(sc, c.elementId);
    if (!isObj(c.entry)) throw new Error('Pintura de face ausente.');
  } else if (type === 'removeFacePaint') {
    existing(sc, c.elementId);
  } else if (CURTAIN_WALL_COMMANDS.has(type)) {
    checkCurtainCommand(sc, c);
  } else if (ADD_ANNOTATION[type]) {
    const o = c[ADD_ANNOTATION[type]!];
    if (!isObj(o)) throw new Error('Anotação ausente no comando.');
    newObjectId(sc, o.id, 'Id da anotação');
  } else if (UPDATE_ANNOTATION.has(type)) {
    str(c.id, 'Id da anotação');
    checkPatch(c.patch);
  } else if (REMOVE_ANNOTATION.has(type)) {
    str(c.id, 'Id da anotação');
  } else if (type === 'addRoomTag') {
    if (!isObj(c.tag)) throw new Error('Etiqueta de ambiente ausente.');
    newObjectId(sc, c.tag.id, 'Id da etiqueta');
  } else if (type === 'updateRoomTag') {
    str(c.id, 'Id da etiqueta');
    checkPatch(c.patch);
  } else if (type === 'removeRoomTag') {
    str(c.id, 'Id da etiqueta');
  } else if (MEP_ALLOWED_COMMANDS.has(type)) checkPluginMepCommand(sc, c);
}

/** Valida UM comando e devolve a cópia segura (o plugin não mantém referência ao que o host aplica). */
function sanitizeOne(sc: Scope, raw: unknown): Command {
  if (!isObj(raw) || typeof raw.type !== 'string') throw new Error('Comando precisa ser um objeto com "type".');
  assertPlainJson(raw, PLUGIN_BATCH_LIMITS.maxDepth, 'Comando');
  if (!PLUGIN_ALLOWED_COMMANDS.has(raw.type)) throw new Error(`Comando "${raw.type}" não é permitido a plugins.${raw.type === 'deleteLevel' ? ' Apagar nível é recusado.' : ''}`);
  const c = JSON.parse(JSON.stringify(raw)) as Record<string, unknown>;
  if (c.type === 'setPluginData' || c.type === 'deletePluginData') {
    // O espaço é sempre o do próprio plugin: o host força o id, o schema e a versão.
    c.pluginId = sc.pluginId;
    c.schema = sc.dataSchema;
    if (c.type === 'setPluginData') c.version = sc.version ?? '';
    return c as unknown as Command;
  }
  if (c.type === 'setElementPluginData' || c.type === 'deleteElementPluginData') {
    // Mesmo regime do espaço do projeto, preso ao próprio plugin e a um elemento que exista no lote/projeto.
    c.pluginId = sc.pluginId;
    c.schema = sc.dataSchema;
    if (c.type === 'setElementPluginData') c.version = sc.version ?? '';
    existing(sc, c.elementId);
    return c as unknown as Command;
  }
  checkCommand(sc, c);
  return c as unknown as Command;
}

const errorKey = (i: { code: string; elementId?: string; message: string }): string => `${i.code}|${i.elementId ?? ''}|${i.message}`;

/** Mensagens dos erros de `validateProject` que não existiam antes do lote. */
function newErrors(before: Project, after: Project): string[] {
  const old = new Set(validateProject(before).filter((i) => i.severity === 'error').map(errorKey));
  return validateProject(after).filter((i) => i.severity === 'error' && !old.has(errorKey(i))).map((i) => i.message);
}

/** Formato, quantidade e tamanho do lote (compartilhado entre o ensaio e a aplicação). Devolve o problema ou null. */
function checkBatchLimits(o: PluginBatchOptions): string | null {
  if (!Array.isArray(o.commands)) return 'O lote precisa ser uma lista de comandos.';
  const max = Math.min(o.maxCommands ?? PLUGIN_BATCH_LIMITS.maxCommands, PLUGIN_BATCH_LIMITS.maxCommands);
  if (o.commands.length > max) return `Lote com ${o.commands.length} comandos; o máximo é ${max}.`;
  const bytes = new TextEncoder().encode(JSON.stringify(o.commands)).length;
  return bytes > PLUGIN_BATCH_LIMITS.maxBytes ? `Lote com ${bytes} bytes; o máximo é ${PLUGIN_BATCH_LIMITS.maxBytes} (8 MiB).` : null;
}

/** Resultado do ENSAIO de um lote (prévia): nada foi gravado nem entrou no histórico. */
export interface BatchRehearsal {
  /** O lote seria aceito por `applyPluginBatch` agora (sem erros). */
  ok: boolean;
  commands: number;
  /** Elementos que passariam a existir. */
  created: number;
  /** Elementos existentes que mudariam. */
  changed: number;
  /** Elementos existentes que seriam apagados. */
  deleted: number;
  /** Problemas (no máximo 20): índice do comando (-1 = lote inteiro) e mensagem. */
  errors: Array<{ index: number; message: string }>;
}

const MAX_REHEARSAL_ERRORS = 20;

/**
 * Ensaia o lote numa cópia do projeto, com as MESMAS validações de `applyPluginBatch` (lista branca, ids emitidos pelo
 * host, `validateProject`), e conta o que mudaria. Não grava, não emite evento e não toca no histórico. Nunca lança.
 */
export function rehearsePluginBatch(store: ProjectStore, o: PluginBatchOptions): BatchRehearsal {
  const empty = (errors: BatchRehearsal['errors']): BatchRehearsal => ({ ok: false, commands: Array.isArray(o.commands) ? o.commands.length : 0, created: 0, changed: 0, deleted: 0, errors });
  const lim = checkBatchLimits(o);
  if (lim) return empty([{ index: -1, message: lim }]);
  const raws = o.commands as unknown[];
  if (raws.length === 0) return { ok: true, commands: 0, created: 0, changed: 0, deleted: 0, errors: [] };
  const before = store.project;
  const sc: Scope = { pluginId: o.pluginId, project: before, known: new Set(Object.keys(before.elements)), created: new Set(), removed: new Set(), isIssuedId: o.isIssuedId, dataSchema: o.dataSchema ?? 1, version: o.version, familyFromLibrary: o.familyFromLibrary };
  const cmds: Command[] = [];
  const errors: BatchRehearsal['errors'] = [];
  raws.forEach((raw, i) => {
    try { cmds.push(sanitizeOne(sc, raw)); } catch (e) { if (errors.length < MAX_REHEARSAL_ERRORS) errors.push({ index: i, message: (e as Error).message }); }
  });
  if (errors.length > 0) return empty(errors);
  let i = 0;
  let after: Project;
  try {
    after = produce(before, (draft) => { for (; i < cmds.length; i++) applyCommand(draft as Project, cmds[i]!); });
  } catch (e) {
    return empty([{ index: i, message: (e as Error).message }]);
  }
  const bad = newErrors(before, after);
  const b = before.elements;
  const a = after.elements;
  let created = 0;
  let changed = 0;
  let deleted = 0;
  for (const id of Object.keys(a)) { if (!(id in b)) created += 1; else if (a[id] !== b[id]) changed += 1; }
  for (const id of Object.keys(b)) if (!(id in a)) deleted += 1;
  return { ok: bad.length === 0, commands: cmds.length, created, changed, deleted, errors: bad.slice(0, MAX_REHEARSAL_ERRORS).map((message) => ({ index: -1, message: `O lote deixaria o projeto inválido: ${message}` })) };
}
/** Valida e aplica o lote. Atômico (tudo ou nada) e UM passo de desfazer. Nunca lança: devolve o resultado. */
export function applyPluginBatch(store: ProjectStore, o: PluginBatchOptions): PluginBatchResult {
  const fail = (index: number, error: string): PluginBatchResult => ({ ok: false, index, error });
  try {
    const lim = checkBatchLimits(o);
    if (lim) return fail(-1, lim);
    if (o.expectedVersion !== undefined && store.version !== o.expectedVersion) {
      return fail(-1, `Revisão desatualizada: esperava a versão ${o.expectedVersion}, o modelo está na ${store.version}.`);
    }
    const list = o.commands as unknown[];
    if (list.length === 0) return { ok: true, applied: 0 };

    const before = store.project;
    const sc: Scope = { pluginId: o.pluginId, project: before, known: new Set(Object.keys(before.elements)), created: new Set(), removed: new Set(), isIssuedId: o.isIssuedId, dataSchema: o.dataSchema ?? 1, version: o.version, familyFromLibrary: o.familyFromLibrary };
    const cmds: Command[] = [];
    list.forEach((raw, i) => {
      try { cmds.push(sanitizeOne(sc, raw)); } catch (e) { throw new BatchError(i, (e as Error).message); }
    });

    // Ensaio numa cópia: qualquer falha aqui deixa o projeto e o histórico intactos.
    let i = 0;
    let preview: Project;
    try {
      preview = produce(before, (draft) => { for (; i < cmds.length; i++) applyCommand(draft as Project, cmds[i]!); });
    } catch (e) {
      throw new BatchError(i, (e as Error).message);
    }
    const bad = newErrors(before, preview);
    if (bad.length > 0) return fail(cmds.length - 1, `O lote deixaria o projeto inválido: ${bad[0]}`);

    // Reconfere a revisão imediatamente antes de gravar (o ensaio não muta o store, mas a checagem fica explícita).
    if (o.expectedVersion !== undefined && store.version !== o.expectedVersion) {
      return fail(-1, `Revisão desatualizada: esperava a versão ${o.expectedVersion}, o modelo está na ${store.version}.`);
    }
    const v0 = store.version;
    const failure: { error: Error | null } = { error: null };
    store.withOrigin({ type: 'plugin', pluginId: o.pluginId }, () => {
      try {
        store.transaction(o.label.slice(0, 120), () => { for (const c of cmds) store.exec(c); });
      } catch (e) {
        // Não deveria ocorrer após o ensaio; se ocorrer, desfaz o que a transação já gravou.
        failure.error = e instanceof Error ? e : new Error(String(e));
        if (store.version !== v0) store.undo();
      }
    });
    if (failure.error) return fail(-1, failure.error.message);
    return { ok: true, applied: cmds.length };
  } catch (e) {
    if (e instanceof BatchError) return fail(e.index, e.message);
    return fail(-1, (e as Error).message);
  }
}
