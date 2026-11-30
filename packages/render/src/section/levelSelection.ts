import { closestOnSegment, type Vec2 } from '@hestia/geom';
import type { SectionResult } from '@hestia/engine';
import type { Id, SectionLevelExtent, SectionLevelHead } from '@hestia/model';
import type { StrokeOp } from '../plan/types.ts';

/**
 * Seleção da linha de nível no corte e na elevação (issue #46). O nível não é elemento do modelo: o desenho dele
 * (`build.ts`) sai só com traços e rótulo, então a seleção trabalha com a mesma geometria (extensão da linha e cabeça
 * triangular) recalculada aqui, a partir do `SectionResult` e das extensões da vista.
 *
 * Cabeça do nível (issue #47): a posição dela (ponta da linha mais o `SectionLevelHead` da vista) e o desenho da linha
 * quebrada saem só daqui (`sectionLevelHeadLayout`, `sectionLevelHeadShape`), para a tela, a prancha/PDF e o pick
 * concordarem. Alças da cabeça: `sectionLevelHeadGrip` (bolinha de arraste) e `sectionLevelBreakButton` (o raio da quebra).
 */

/** Meia-largura e altura da cabeça do símbolo de nível, em mm de papel (as mesmas de `build.ts`). */
export const LEVEL_HEAD_HALF_WIDTH_MM = 2.4;
export const LEVEL_HEAD_HEIGHT_MM = 3.2;

/** Pontas da linha do nível em `t` (menor e maior): a extensão gravada na vista ou a vista inteira com folga de 0,5 m. */
export function sectionLevelLine(length: number, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id): { x0: number; x1: number } {
  const e = extents?.[levelId];
  return e ? { x0: Math.min(e.a, e.b), x1: Math.max(e.a, e.b) } : { x0: -0.5, x1: length + 0.5 };
}

/** Distância (mm de papel) da bolinha de arraste e do botão de quebra à ponta da cabeça, e meio-tamanho do raio. */
const HEAD_GRIP_MM = 5;
const HEAD_BREAK_MM = 10;
const HEAD_BREAK_HALF_MM = 1.8;
const HEAD_GRIP_RADIUS_MM = 1.2;

const mPerMmOf = (scale: number): number => (Number.isFinite(scale) && scale > 0 ? scale : 100) / 1000;

/** Fração da altura do desvio vertical (`|dy|`) usada como trecho inclinado da quebra, quando `dx` permite. */
const BREAK_SLOPE = 0.6;

/**
 * Linha do nível com a cabeça: a polilinha da ponta esquerda até a cabeça e o ponto da cabeça (`tip`). Sem cabeça
 * (ou com deslocamento zero) é a reta de sempre, `[(x0,z),(x1,z)]`, com a ponta em `(x1,z)`. Com `dy` ≠ 0 a linha dobra
 * em diagonal até a cota da cabeça (a quebra) e segue na horizontal até ela; com só `dx` > 0 a linha se prolonga.
 */
export function sectionLevelHeadLayout(x0: number, x1: number, z: number, head: SectionLevelHead | undefined): { line: Vec2[]; tip: Vec2 } {
  const line: Vec2[] = [{ x: x0, y: z }, { x: x1, y: z }];
  if (!head || (head.dx === 0 && head.dy === 0)) return { line, tip: { x: x1, y: z } };
  const tip = { x: x1 + head.dx, y: z + head.dy };
  if (head.dy !== 0) {
    const bx = head.dx >= 0 ? Math.min(head.dx, Math.abs(head.dy) * BREAK_SLOPE) : head.dx;
    line.push({ x: x1 + bx, y: tip.y });
    if (bx !== head.dx) line.push(tip);
  } else if (head.dx > 0) line.push(tip);
  return { line, tip };
}

/** Contorno e hachura (serpentina) do símbolo de nível com a ponta em `tip`: triângulo invertido meio-preenchido (NBR/Revit). */
export function sectionLevelHeadShape(tip: Vec2, scale: number): { outline: Vec2[]; hatch: Vec2[] } {
  const mPerMm = scale / 1000;
  const triH = LEVEL_HEAD_HEIGHT_MM * mPerMm;
  const triW = LEVEL_HEAD_HALF_WIDTH_MM * mPerMm;
  const topL = { x: tip.x - triW, y: tip.y + triH };
  const topM = { x: tip.x, y: tip.y + triH };
  const topR = { x: tip.x + triW, y: tip.y + triH };
  const em = (f: number, fx: number): Vec2 => ({ x: tip.x - triW * fx, y: tip.y + triH * f });
  return {
    outline: [tip, topL, topR, tip],
    hatch: [tip, em(0.25, 0), em(0.25, 0.25), em(0.5, 0.5), em(0.5, 0), em(0.75, 0), em(0.75, 0.75), em(0.75, 0), topM],
  };
}

/** Posição da cabeça (ponta do símbolo e do texto) de um nível numa vista. */
export function sectionLevelTip(length: number, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, heads: Readonly<Record<Id, SectionLevelHead>> | undefined, levelId: Id, z: number): Vec2 {
  const { x0, x1 } = sectionLevelLine(length, extents, levelId);
  return sectionLevelHeadLayout(x0, x1, z, heads?.[levelId]).tip;
}

/** Bolinha de arraste da cabeça: à direita da ponta, na altura do meio do símbolo. */
export function sectionLevelHeadGrip(tip: Vec2, scale: number): Vec2 {
  const m = mPerMmOf(scale);
  return { x: tip.x + HEAD_GRIP_MM * m, y: tip.y + (LEVEL_HEAD_HEIGHT_MM / 2) * m };
}

/** Centro do botão de quebra (o raio em zigue-zague), logo depois da bolinha. */
export function sectionLevelBreakButton(tip: Vec2, scale: number): Vec2 {
  const m = mPerMmOf(scale);
  return { x: tip.x + HEAD_BREAK_MM * m, y: tip.y + (LEVEL_HEAD_HEIGHT_MM / 2) * m };
}

/** Zigue-zague do botão de quebra (um raio) em torno do centro. */
function breakGlyph(c: Vec2, scale: number): Vec2[] {
  const h = HEAD_BREAK_HALF_MM * mPerMmOf(scale);
  return [{ x: c.x + h * 0.2, y: c.y + h }, { x: c.x - h * 0.5, y: c.y + h * 0.1 }, { x: c.x + h * 0.5, y: c.y - h * 0.1 }, { x: c.x - h * 0.2, y: c.y - h }];
}

/** Caixa da cabeça triangular do nível (ponta em `(x1, z)`, abrindo para cima), em unidades do desenho. */
export function sectionLevelHeadBox(x1: number, z: number, scale: number): { minX: number; maxX: number; minY: number; maxY: number } {
  const mPerMm = mPerMmOf(scale);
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
export function pickSectionLevel(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, point: Vec2, tolerance: number, scale = 100, onlyLevelId?: Id, heads?: Readonly<Record<Id, SectionLevelHead>>): Id | null {
  const tol = Math.max(0, tolerance);
  let best: Id | null = null;
  let bestD = Infinity;
  for (const l of result.levels) {
    if (onlyLevelId !== undefined && l.levelId !== onlyLevelId) continue;
    if (!Number.isFinite(l.z)) continue;
    const { x0, x1 } = sectionLevelLine(result.length, extents, l.levelId);
    const { line, tip } = sectionLevelHeadLayout(x0, x1, l.z, heads?.[l.levelId]);
    let d = Infinity;
    for (let i = 1; i < line.length; i++) {
      const c = closestOnSegment(point, line[i - 1]!, line[i]!);
      d = Math.min(d, Math.hypot(point.x - c.x, point.y - c.y));
    }
    const h = sectionLevelHeadBox(tip.x, tip.y, scale);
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

/** Alça da cabeça do nível sob o ponto: a bolinha de arraste, o botão de quebra ou nenhuma. */
export function pickSectionLevelHeadHandle(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, heads: Readonly<Record<Id, SectionLevelHead>> | undefined, levelId: Id, point: Vec2, tolerance: number, scale: number): 'grip' | 'break' | null {
  const mark = result.levels.find((l) => l.levelId === levelId);
  if (!mark) return null;
  const tip = sectionLevelTip(result.length, extents, heads, levelId, mark.z);
  const tol = Math.max(0, tolerance);
  const m = mPerMmOf(scale);
  const g = sectionLevelHeadGrip(tip, scale);
  const b = sectionLevelBreakButton(tip, scale);
  const dg = Math.hypot(point.x - g.x, point.y - g.y);
  const db = Math.hypot(point.x - b.x, point.y - b.y);
  const rg = Math.max(tol, HEAD_GRIP_RADIUS_MM * m);
  const rb = Math.max(tol, HEAD_BREAK_HALF_MM * m);
  if (dg <= rg && dg <= db) return 'grip';
  return db <= rb ? 'break' : null;
}

/**
 * Realce do nível selecionado: linha cheia (com a quebra), contorno da cabeça, quadradinhos das pontas, bolinha de
 * arraste e raio da quebra, na cor de seleção. As sobrescritas (`zOverride`, `extentOverride`, `headOverride`) levam o
 * realce para a prévia de um arraste; `heads` são as cabeças gravadas na vista.
 *
 * `style: 'hover'` é o destaque antes do clique: só a linha e o contorno da cabeça, mais finos e translúcidos, sem as
 * alças (que só existem no nível selecionado).
 */
export function sectionLevelHighlightOps(result: Pick<SectionResult, 'length' | 'levels'>, extents: Readonly<Record<Id, SectionLevelExtent>> | undefined, levelId: Id, scale: number, color: string, opts: { zOverride?: number; extentOverride?: SectionLevelExtent; heads?: Readonly<Record<Id, SectionLevelHead>>; headOverride?: SectionLevelHead | null; zoom?: number; style?: 'select' | 'hover' } = {}): StrokeOp[] {
  const mark = result.levels.find((l) => l.levelId === levelId);
  if (!mark) return [];
  const hover = opts.style === 'hover';
  const z = opts.zOverride ?? mark.z;
  const eff = opts.extentOverride ? { ...extents, [levelId]: opts.extentOverride } : extents;
  const { x0, x1 } = sectionLevelLine(result.length, eff, levelId);
  const head = opts.headOverride !== undefined ? opts.headOverride ?? undefined : opts.heads?.[levelId];
  const { line, tip } = sectionLevelHeadLayout(x0, x1, z, head);
  const outline = sectionLevelHeadShape(tip, scale).outline.slice(0, 3);
  const alpha = hover ? 0.55 : 1;
  const ops: StrokeOp[] = [
    { pts: line, closed: false, widthPx: hover ? 1.5 : 2, color, alpha },
    { pts: outline, closed: true, widthPx: hover ? 1 : 1.5, color, alpha },
  ];
  if (hover) return ops;
  const r = 3 / Math.max(opts.zoom ?? 1, 1);
  const square = (at: Vec2): StrokeOp => ({ pts: [{ x: at.x - r, y: at.y - r }, { x: at.x + r, y: at.y - r }, { x: at.x + r, y: at.y + r }, { x: at.x - r, y: at.y + r }], closed: true, widthPx: 1, color, alpha });
  const grip = sectionLevelHeadGrip(tip, scale);
  const circle: Vec2[] = Array.from({ length: 12 }, (_, i) => ({ x: grip.x + r * Math.cos((i * Math.PI) / 6), y: grip.y + r * Math.sin((i * Math.PI) / 6) }));
  ops.push(
    square({ x: x0, y: z }),
    square({ x: x1, y: z }),
    { pts: circle, closed: true, widthPx: 1.5, color, alpha },
    { pts: breakGlyph(sectionLevelBreakButton(tip, scale), scale), closed: false, widthPx: 1.5, color, alpha },
  );
  return ops;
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
