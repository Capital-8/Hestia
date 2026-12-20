import {
  DEFAULT_PILE_TYPES,
  beamTypeMap,
  columnTypeMap,
  footingTypeMap,
  isBeam,
  isColumn,
  isFooting,
  isPile,
  newId,
  pileTypeMap,
  type BeamType,
  type ColumnType,
  type FootingPilePlacement,
  type FootingType,
  type Id,
  type PileType,
  type Project,
  type ProjectStore,
} from '@hestia/model';
import { t, useI18n } from './i18n.ts';
import type { DeleteResult } from './typeActions.ts';

const lang = () => useI18n.getState().lang;

// -----------------------------------------------------------------------------
// Column
// -----------------------------------------------------------------------------

export function columnTypeUsage(p: Project, typeId: Id): number {
  return Object.values(p.elements).filter((e) => isColumn(e) && e.typeId === typeId).length;
}

export function columnTypeDeleteBlock(p: Project, typeId: Id): string | null {
  const map = columnTypeMap(p);
  if (Object.keys(map).length <= 1) return t(lang(), 'str_msg_last_type');
  const uso = columnTypeUsage(p, typeId);
  if (uso > 0) return t(lang(), 'str_msg_type_in_use');
  return null;
}

export function deleteColumnType(store: ProjectStore, typeId: Id): DeleteResult {
  const block = columnTypeDeleteBlock(store.project, typeId);
  if (block) return { ok: false, error: block };
  try {
    store.exec({ type: 'deleteColumnType', id: typeId });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : t(lang(), 'eds_msg_unknown_failure') };
  }
}

export const tryDeleteColumnType = deleteColumnType;

export function duplicateColumnType(store: ProjectStore, typeId: Id, newName?: string): Id | null {
  const map = columnTypeMap(store.project);
  const src = map[typeId];
  if (!src) return null;
  const copy: ColumnType = {
    ...structuredClone(src),
    id: newId('ct'),
    name: newName?.trim() || t(lang(), 'eds_def_copy_suffix', { name: src.name }),
  };
  store.exec({ type: 'upsertColumnType', columnType: copy });
  return copy.id;
}

export function renameColumnType(store: ProjectStore, typeId: Id, newName: string): DeleteResult {
  const clean = newName.trim();
  const map = columnTypeMap(store.project);
  const src = map[typeId];
  if (!src) return { ok: false, error: t(lang(), 'eds_msg_type_missing') };
  if (!clean) return { ok: false, error: t(lang(), 'eds_msg_type_needs_name') };
  store.exec({ type: 'upsertColumnType', columnType: { ...src, name: clean } });
  return { ok: true };
}

export function updateColumnType(store: ProjectStore, typeId: Id, patch: Partial<ColumnType>): void {
  const map = columnTypeMap(store.project);
  const src = map[typeId];
  if (!src) return;
  store.exec({ type: 'upsertColumnType', columnType: { ...src, ...patch } });
}

export function columnTypeError(ct: ColumnType): string | null {
  if (!ct.name.trim()) return t(lang(), 'eds_msg_type_needs_name');
  if (ct.width <= 0 || ct.depth <= 0) return t(lang(), 'str_msg_type_in_use');
  return null;
}

// -----------------------------------------------------------------------------
// Beam
// -----------------------------------------------------------------------------

export function beamTypeUsage(p: Project, typeId: Id): number {
  return Object.values(p.elements).filter((e) => isBeam(e) && e.typeId === typeId).length;
}

export function beamTypeDeleteBlock(p: Project, typeId: Id): string | null {
  const map = beamTypeMap(p);
  if (Object.keys(map).length <= 1) return t(lang(), 'str_msg_last_type');
  const uso = beamTypeUsage(p, typeId);
  if (uso > 0) return t(lang(), 'str_msg_type_in_use');
  return null;
}

export function deleteBeamType(store: ProjectStore, typeId: Id): DeleteResult {
  const block = beamTypeDeleteBlock(store.project, typeId);
  if (block) return { ok: false, error: block };
  try {
    store.exec({ type: 'deleteBeamType', id: typeId });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : t(lang(), 'eds_msg_unknown_failure') };
  }
}

export const tryDeleteBeamType = deleteBeamType;

export function duplicateBeamType(store: ProjectStore, typeId: Id, newName?: string): Id | null {
  const map = beamTypeMap(store.project);
  const src = map[typeId];
  if (!src) return null;
  const copy: BeamType = {
    ...structuredClone(src),
    id: newId('bt'),
    name: newName?.trim() || t(lang(), 'eds_def_copy_suffix', { name: src.name }),
  };
  store.exec({ type: 'upsertBeamType', beamType: copy });
  return copy.id;
}

export function renameBeamType(store: ProjectStore, typeId: Id, newName: string): DeleteResult {
  const clean = newName.trim();
  const map = beamTypeMap(store.project);
  const src = map[typeId];
  if (!src) return { ok: false, error: t(lang(), 'eds_msg_type_missing') };
  if (!clean) return { ok: false, error: t(lang(), 'eds_msg_type_needs_name') };
  store.exec({ type: 'upsertBeamType', beamType: { ...src, name: clean } });
  return { ok: true };
}

export function updateBeamType(store: ProjectStore, typeId: Id, patch: Partial<BeamType>): void {
  const map = beamTypeMap(store.project);
  const src = map[typeId];
  if (!src) return;
  store.exec({ type: 'upsertBeamType', beamType: { ...src, ...patch } });
}

export function beamTypeError(bt: BeamType): string | null {
  if (!bt.name.trim()) return t(lang(), 'eds_msg_type_needs_name');
  if (bt.width <= 0 || bt.depth <= 0) return t(lang(), 'str_msg_type_in_use');
  return null;
}

// -----------------------------------------------------------------------------
// Footing
// -----------------------------------------------------------------------------

export function footingTypeUsage(p: Project, typeId: Id): number {
  return Object.values(p.elements).filter((e) => isFooting(e) && e.typeId === typeId).length;
}

export function footingTypeDeleteBlock(p: Project, typeId: Id): string | null {
  const map = footingTypeMap(p);
  if (Object.keys(map).length <= 1) return t(lang(), 'str_msg_last_type');
  const uso = footingTypeUsage(p, typeId);
  if (uso > 0) return t(lang(), 'str_msg_type_in_use');
  return null;
}

export function deleteFootingType(store: ProjectStore, typeId: Id): DeleteResult {
  const block = footingTypeDeleteBlock(store.project, typeId);
  if (block) return { ok: false, error: block };
  try {
    store.exec({ type: 'deleteFootingType', id: typeId });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : t(lang(), 'eds_msg_unknown_failure') };
  }
}

export const tryDeleteFootingType = deleteFootingType;

export function duplicateFootingType(store: ProjectStore, typeId: Id, newName?: string): Id | null {
  const map = footingTypeMap(store.project);
  const src = map[typeId];
  if (!src) return null;
  const copy: FootingType = {
    ...structuredClone(src),
    id: newId('ft'),
    name: newName?.trim() || t(lang(), 'eds_def_copy_suffix', { name: src.name }),
  };
  store.exec({ type: 'upsertFootingType', footingType: copy });
  return copy.id;
}

export function renameFootingType(store: ProjectStore, typeId: Id, newName: string): DeleteResult {
  const clean = newName.trim();
  const map = footingTypeMap(store.project);
  const src = map[typeId];
  if (!src) return { ok: false, error: t(lang(), 'eds_msg_type_missing') };
  if (!clean) return { ok: false, error: t(lang(), 'eds_msg_type_needs_name') };
  store.exec({ type: 'upsertFootingType', footingType: { ...src, name: clean } });
  return { ok: true };
}

export function updateFootingType(store: ProjectStore, typeId: Id, patch: Partial<FootingType>): void {
  const map = footingTypeMap(store.project);
  const src = map[typeId];
  if (!src) return;
  store.exec({ type: 'upsertFootingType', footingType: { ...src, ...patch } });
}

const PILE_EPS = 1e-6;
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

const defaultPileTypeMap = (): Record<Id, PileType> => Object.fromEntries(DEFAULT_PILE_TYPES.map((pt) => [pt.id, pt]));

/**
 * Posições (x,y) em planta, relativas ao centro do bloco, dos presets de disposição de estacas (1 a 6).
 * `margin` é a distância mínima do centro da estaca à borda (normalmente raio + folga); o resultado é limitado a
 * `±(width/2 - margin)` por `±(length/2 - margin)` e nunca sai do centro quando o bloco é pequeno demais (a validação acusa).
 */
export function layoutEstacasPreset(
  n: number,
  width: number,
  length: number,
  margin = 0.1,
): Array<{ x: number; y: number }> {
  const hx = Math.max(0, width / 2 - margin);
  const hy = Math.max(0, length / 2 - margin);
  const nx = hx === 0 ? 0 : -hx;
  const ny = hy === 0 ? 0 : -hy;
  switch (n) {
    case 1:
      return [{ x: 0, y: 0 }];
    case 2:
      return [
        { x: nx, y: 0 },
        { x: hx, y: 0 },
      ];
    case 3:
      return [
        { x: 0, y: ny },
        { x: nx, y: hy / 2 },
        { x: hx, y: hy / 2 },
      ];
    case 4:
      return [
        { x: nx, y: ny },
        { x: hx, y: ny },
        { x: nx, y: hy },
        { x: hx, y: hy },
      ];
    case 5:
      return [
        { x: nx, y: ny },
        { x: hx, y: ny },
        { x: nx, y: hy },
        { x: hx, y: hy },
        { x: 0, y: 0 },
      ];
    case 6:
      return [
        { x: nx, y: ny },
        { x: 0, y: ny },
        { x: hx, y: ny },
        { x: nx, y: hy },
        { x: 0, y: hy },
        { x: hx, y: hy },
      ];
    default:
      return [];
  }
}

/** Valida as estacas posicionadas de um bloco sob estaca (números, penetração/trecho, raio, limites e sobreposição). */
export function footingPilesError(
  ft: Pick<FootingType, 'width' | 'length' | 'thickness' | 'piles'>,
  pileTypes?: Record<Id, PileType> | null,
): string | null {
  const piles = ft.piles ?? [];
  if (piles.length === 0) return null;
  const invalid = t(lang(), 'str_msg_pile_invalid');
  const map = pileTypes ?? defaultPileTypeMap();
  const halfW = ft.width / 2;
  const halfL = ft.length / 2;
  const resolved: Array<{ pile: FootingPilePlacement; radius: number }> = [];
  for (const pile of piles) {
    if (!pile || typeof pile !== 'object') return invalid;
    if (
      !isFiniteNumber(pile.x) ||
      !isFiniteNumber(pile.y) ||
      !isFiniteNumber(pile.penetracaoM) ||
      !isFiniteNumber(pile.trechoAbaixoM)
    ) {
      return invalid;
    }
    if (pile.penetracaoM < 0 || pile.penetracaoM > ft.thickness + PILE_EPS) return invalid;
    if (pile.trechoAbaixoM <= 0) return invalid;
    const pt = map[pile.pileTypeId];
    if (!pt || !isFiniteNumber(pt.radiusM) || pt.radiusM <= 0) return invalid;
    if (Math.abs(pile.x) + pt.radiusM > halfW + PILE_EPS || Math.abs(pile.y) + pt.radiusM > halfL + PILE_EPS) return invalid;
    resolved.push({ pile, radius: pt.radiusM });
  }
  for (let i = 0; i < resolved.length; i++) {
    for (let j = i + 1; j < resolved.length; j++) {
      const a = resolved[i]!;
      const b = resolved[j]!;
      if (Math.hypot(a.pile.x - b.pile.x, a.pile.y - b.pile.y) + PILE_EPS < a.radius + b.radius) return invalid;
    }
  }
  return null;
}

export interface FootingTypeErrorOptions {
  /** Mapa de tipos de estaca (normalmente o rascunho do diálogo). */
  pileTypes?: Record<Id, PileType>;
  /** Projeto para resolver os tipos de estaca quando `pileTypes` não é passado. */
  project?: Project;
}

export function footingTypeError(ft: FootingType, opts?: FootingTypeErrorOptions): string | null {
  if (!ft.name.trim()) return t(lang(), 'eds_msg_type_needs_name');
  if (ft.width <= 0 || ft.length <= 0 || ft.thickness <= 0) return t(lang(), 'str_msg_type_in_use');
  if (ft.shape === 'piramidal') {
    const topWidth = ft.topWidth ?? ft.width * 0.5;
    const topLength = ft.topLength ?? ft.length * 0.5;
    const baseHeight = ft.baseHeight ?? 0;
    if (
      !isFiniteNumber(topWidth) ||
      !isFiniteNumber(topLength) ||
      !isFiniteNumber(baseHeight) ||
      topWidth <= 0 ||
      topLength <= 0 ||
      topWidth > ft.width + PILE_EPS ||
      topLength > ft.length + PILE_EPS ||
      baseHeight < 0 ||
      baseHeight >= ft.thickness
    ) {
      return t(lang(), 'str_msg_footing_pyramid_invalid');
    }
  }
  if (ft.shape === 'blocoEstaca') {
    const map = opts?.pileTypes ?? (opts?.project ? pileTypeMap(opts.project) : defaultPileTypeMap());
    const pileError = footingPilesError(ft, map);
    if (pileError) return pileError;
  }
  return null;
}

/** Bloqueio de exclusão de um tipo de estaca (padrão, em uso por bloco ou pelo rascunho atual). */
export function pileTypeDeleteBlock(
  p: Project,
  typeId: Id,
  draftFooting?: Pick<FootingType, 'id' | 'piles'>,
): string | null {
  if (DEFAULT_PILE_TYPES.some((d) => d.id === typeId)) return t(lang(), 'str_msg_pile_default_delete');
  const outrosTipos = Object.values(footingTypeMap(p)).filter((ft) => !draftFooting || ft.id !== draftFooting.id);
  const usadaEmOutro = outrosTipos.some((ft) => (ft.piles ?? []).some((pl) => pl.pileTypeId === typeId));
  const usadaNoRascunho = draftFooting
    ? (draftFooting.piles ?? []).some((pl) => pl.pileTypeId === typeId)
    : false;
  const usadaEmEstacaIsolada = Object.values(p.elements).some((e) => isPile(e) && e.typeId === typeId);
  if (usadaEmOutro || usadaNoRascunho || usadaEmEstacaIsolada) return t(lang(), 'str_msg_pile_type_used');
  return null;
}

export function deletePileType(store: ProjectStore, typeId: Id): DeleteResult {
  const block = pileTypeDeleteBlock(store.project, typeId);
  if (block) return { ok: false, error: block };
  try {
    store.exec({ type: 'deletePileType', id: typeId });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : t(lang(), 'eds_msg_unknown_failure') };
  }
}

export const tryDeletePileType = deletePileType;

export function duplicatePileType(store: ProjectStore, typeId: Id, newName?: string): Id | null {
  const map = pileTypeMap(store.project);
  const src = map[typeId];
  if (!src) return null;
  const copy: PileType = {
    ...structuredClone(src),
    id: newId('pt'),
    name: newName?.trim() || t(lang(), 'eds_def_copy_suffix', { name: src.name }),
  };
  store.exec({ type: 'upsertPileType', pileType: copy });
  return copy.id;
}

export interface PileTypesDraftState {
  map: Record<Id, PileType>;
  touched: ReadonlySet<Id>;
  deleted: ReadonlySet<Id>;
}

function stableJson(v: unknown): string {
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stableJson).join(',')}]`;
  const obj = v as Record<string, unknown>;
  const keys = Object.keys(obj)
    .filter((k) => obj[k] !== undefined)
    .sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableJson(obj[k])}`).join(',')}}`;
}

/**
 * Salva o tipo de sapata e, no mesmo passo, as mudanças pendentes de tipos de estaca do rascunho: grava os tipos
 * tocados que mudaram em relação ao projeto (comparado aos padrões em memória quando aplicável) e exclui os removidos
 * que existiam no projeto. O tipo de sapata é gravado antes das exclusões para que placements removidos do rascunho
 * deixem de contar como uso na checagem do modelo.
 */
export function persistFootingWithPiles(store: ProjectStore, footingType: FootingType, state: PileTypesDraftState): void {
  const base = pileTypeMap(store.project);
  store.exec({ type: 'upsertFootingType', footingType });
  for (const id of state.touched) {
    if (state.deleted.has(id)) continue;
    const pileType = state.map[id];
    if (!pileType) continue;
    if (base[id] && stableJson(base[id]) === stableJson(pileType)) continue;
    store.exec({ type: 'upsertPileType', pileType: structuredClone(pileType) });
  }
  for (const id of state.deleted) {
    if (DEFAULT_PILE_TYPES.some((d) => d.id === id)) continue;
    if (!store.project.pileTypes || !(id in store.project.pileTypes)) continue;
    store.exec({ type: 'deletePileType', id });
  }
}
