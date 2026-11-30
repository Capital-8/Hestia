import { closestOnSegment, type Vec2 } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import type { Id, SectionLevelExtent } from '@hestia/model';
import type { StrokeOp } from '../plan/types.ts';

/**
 * Seleção da linha de nível no corte e na elevação (issue #46). O nível não é elemento do modelo: o desenho dele
 * (`build.ts`) sai só com traços e rótulo, então a seleção trabalha com a mesma geometria (extensão da linha e cabeça
 * triangular) recalculada aqui, a partir do `SectionResult` e das extensões da vista.
 *
 * Pontos de extensão da cabeça (issue #47): `sectionLevelHeadBox` dá a caixa da cabeça e `sectionLevelGrips` as
 * alças das pontas; novas alças da cabeça (quebra/cotovelo, texto) entram ao lado delas.
 */

/** Meia-largura e altura da cabeça do símbolo de nível, em mm de papel (as mesmas de `build.ts`). */
export const LEVEL_HEAD_HALF_WIDTH_MM = 2.4;
export const LEVEL_HEAD_HEIGHT_MM = 3.2;

/** Pontas da linha do nível em `t` (menor e maior): a extensão gravada na vista ou a vista inteira com folga de 0,5 m. */
export function sectionLevelLine(length: number, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id): { x0: number; x1: number } {
  const e = extents?.[levelId];
  return e ? { x0: Math.min(e.a, e.b), x1: Math.max(e.a, e.b) } : { x0: -0.5, x1: length + 0.5 };
}

/** Caixa da cabeça triangular do nível (ponta em `(x1, z)`, abrindo para cima), em unidades do desenho. */
export function sectionLevelHeadBox(x1: number, z: number, scale: number): { minX: number; maxX: number; minY: number; maxY: number } {
  const mPerMm = (Number.isFinite(scale) && scale > 0 ? scale : 100) / 1000;
  const w = LEVEL_HEAD_HALF_WIDTH_MM * mPerMm;
  return { minX: x1 - w, maxX: x1 + w, minY: z, maxY: z + LEVEL_HEAD_HEIGHT_MM * mPerMm };
}

/** Alças das duas pontas da linha de um nível (`min` = menor `t`, `max` = maior `t`), na cota atual do nível. */
export function sectionLevelGrips(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id, zOverride?: number): { min: Vec2; max: Vec2 } | null {
  const mark = result.levels.find((l) => l.levelId === levelId);
  if (!mark) return null;
  const { x0, x1 } = sectionLevelLine(result.length, extents, levelId);
  const z = zOverride ?? mark.z;
  return { min: { x: x0, y: z }, max: { x: x1, y: z } };
}

/**
 * Nível sob o ponto: linha (distância ao segmento dentro de `tolerance`) ou cabeça do símbolo. `scale` é a escala de papel
 * da vista (tamanho da cabeça); `onlyLevelId` restringe a um nível (arraste do nível já selecionado). O mais próximo ganha.
 */
export function pickSectionLevel(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, point: Vec2, tolerance: number, scale = 100, onlyLevelId?: Id): Id | null {
  const tol = Math.max(0, tolerance);
  let best: Id | null = null;
  let bestD = Infinity;
  for (const l of result.levels) {
    if (onlyLevelId !== undefined && l.levelId !== onlyLevelId) continue;
    if (!Number.isFinite(l.z)) continue;
    const { x0, x1 } = sectionLevelLine(result.length, extents, l.levelId);
    const c = closestOnSegment(point, { x: x0, y: l.z }, { x: x1, y: l.z });
    let d = Math.hypot(point.x - c.x, point.y - c.y);
    const h = sectionLevelHeadBox(x1, l.z, scale);
    if (point.x >= h.minX - tol && point.x <= h.maxX + tol && point.y >= h.minY - tol && point.y <= h.maxY + tol) d = Math.min(d, 0);
    if (d <= tol && d < bestD) {
      best = l.levelId;
      bestD = d;
    }
  }
  return best;
}

/** Alça da ponta da linha do nível sob o ponto, ou null. */
export function pickSectionLevelGrip(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id, point: Vec2, tolerance: number): 'min' | 'max' | null {
  const g = sectionLevelGrips(result, extents, levelId);
  if (!g) return null;
  const dMax = Math.hypot(point.x - g.max.x, point.y - g.max.y);
  const dMin = Math.hypot(point.x - g.min.x, point.y - g.min.y);
  const tol = Math.max(0, tolerance);
  if (dMax <= tol && dMax <= dMin) return 'max';
  return dMin <= tol ? 'min' : null;
}

/**
 * Realce do nível selecionado: linha cheia, contorno da cabeça e quadradinhos das pontas, na cor de seleção. `zOverride`
 * leva o realce para a cota da prévia de arraste; `extentOverride`, para a extensão da prévia das alças.
 */
export function sectionLevelHighlightOps(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id, scale: number, color: string, opts: { zOverride?: number; extentOverride?: SectionLevelExtent; zoom?: number } = {}): StrokeOp[] {
  const mark = result.levels.find((l) => l.levelId === levelId);
  if (!mark) return [];
  const z = opts.zOverride ?? mark.z;
  const eff = opts.extentOverride ? { ...extents, [levelId]: opts.extentOverride } : extents;
  const { x0, x1 } = sectionLevelLine(result.length, eff, levelId);
  const h = sectionLevelHeadBox(x1, z, scale);
  const r = 3 / Math.max(opts.zoom ?? 1, 1);
  const square = (at: Vec2): StrokeOp => ({ pts: [{ x: at.x - r, y: at.y - r }, { x: at.x + r, y: at.y - r }, { x: at.x + r, y: at.y + r }, { x: at.x - r, y: at.y + r }], closed: true, widthPx: 1, color, alpha: 1 });
  return [
    { pts: [{ x: x0, y: z }, { x: x1, y: z }], closed: false, widthPx: 2, color, alpha: 1 },
    { pts: [{ x: x1, y: z }, { x: h.minX, y: h.maxY }, { x: h.maxX, y: h.maxY }], closed: true, widthPx: 1.5, color, alpha: 1 },
    square({ x: x0, y: z }),
    square({ x: x1, y: z }),
  ];
}

/**
 * Níveis vizinhos de um nível, pela cota (o imediatamente abaixo e o imediatamente acima). Cotas iguais não são vizinhas
 * (distância zero não é cota útil). Ordena pela cota, não pela ordem da lista.
 */
export function sectionLevelNeighbors(levels: ReadonlyArray<{ levelId: Id; z: number }>, levelId: Id): { below: { levelId: Id; z: number } | null; above: { levelId: Id; z: number } | null } {
  const self = levels.find((l) => l.levelId === levelId);
  if (!self) return { below: null, above: null };
  let below: { levelId: Id; z: number } | null = null;
  let above: { levelId: Id; z: number } | null = null;
  for (const l of levels) {
    if (l.levelId === levelId) continue;
    if (l.z < self.z && (!below || l.z > below.z)) below = l;
    else if (l.z > self.z && (!above || l.z < above.z)) above = l;
  }
  return { below, above };
}
