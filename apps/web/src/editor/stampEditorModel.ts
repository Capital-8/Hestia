import { newGrid, type StampElement, type StampElementKind, type StampFieldKey, type StampTemplate } from '@hestia/model';

/**
 * Modelo puro do editor de carimbo (0.2.9): geometria dos elementos, grade de mm de papel, alças, alinhamento e o
 * histórico de desfazer do rascunho. A janela só liga isto aos gestos; tudo que decide fica aqui para o teste.
 */

/** Passos da grade em mm de papel. */
export const STAMP_GRID_STEPS = [0.5, 1, 2, 5] as const;
export const STAMP_GRID_DEFAULT = 1;
/** Tamanho mínimo de um elemento redimensionado (mm). */
export const STAMP_MIN_MM = 1;

/** Arredonda ao passo da grade; passo 0 ou ausente deixa o valor (arredondado a 0,01 mm). */
export function snapMm(v: number, step: number): number {
  if (!(step > 0)) return Math.round(v * 100) / 100;
  return Math.round(Math.round(v / step) * step * 1e6) / 1e6;
}

export interface MmBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Caixa que contém o elemento (a de uma linha é o retângulo dos dois pontos). */
export function elementBox(e: StampElement): MmBox {
  if (e.kind === 'line') {
    return { x: Math.min(e.x1, e.x2), y: Math.min(e.y1, e.y2), w: Math.abs(e.x2 - e.x1), h: Math.abs(e.y2 - e.y1) };
  }
  return { x: e.x, y: e.y, w: e.w, h: e.h };
}

/** Desloca o elemento (dx, dy em mm). */
export function moveElement(e: StampElement, dx: number, dy: number): StampElement {
  if (e.kind === 'line') return { ...e, x1: e.x1 + dx, y1: e.y1 + dy, x2: e.x2 + dx, y2: e.y2 + dy };
  return { ...e, x: e.x + dx, y: e.y + dy };
}

/** Alças de caixa (oito) e as duas pontas de uma linha. */
export type StampHandle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'a' | 'b';

export const BOX_HANDLES: readonly StampHandle[] = ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'];

/** Alças que o elemento oferece. */
export const handlesOf = (e: StampElement): readonly StampHandle[] => (e.kind === 'line' ? ['a', 'b'] : BOX_HANDLES);

/** Posição de uma alça no desenho (mm). */
export function handlePoint(e: StampElement, h: StampHandle): { x: number; y: number } {
  if (e.kind === 'line') return h === 'a' ? { x: e.x1, y: e.y1 } : { x: e.x2, y: e.y2 };
  const b = elementBox(e);
  const x = h.includes('w') ? b.x : h.includes('e') ? b.x + b.w : b.x + b.w / 2;
  const y = h.includes('s') ? b.y : h.includes('n') ? b.y + b.h : b.y + b.h / 2;
  return { x, y };
}

/** Move uma alça em (dx, dy) mm. A caixa nunca fica menor que `STAMP_MIN_MM` e a alça oposta não se mexe. */
export function resizeElement(e: StampElement, h: StampHandle, dx: number, dy: number): StampElement {
  if (e.kind === 'line') return h === 'a' ? { ...e, x1: e.x1 + dx, y1: e.y1 + dy } : { ...e, x2: e.x2 + dx, y2: e.y2 + dy };
  let { x, y, w, h: hh } = e;
  if (h.includes('w')) {
    const nx = Math.min(x + dx, x + w - STAMP_MIN_MM);
    w -= nx - x;
    x = nx;
  }
  if (h.includes('e')) w = Math.max(STAMP_MIN_MM, w + dx);
  if (h.includes('s')) {
    const ny = Math.min(y + dy, y + hh - STAMP_MIN_MM);
    hh -= ny - y;
    y = ny;
  }
  if (h.includes('n')) hh = Math.max(STAMP_MIN_MM, hh + dy);
  return { ...e, x, y, w, h: hh };
}

/** Ajusta a posição e o tamanho do elemento à grade (as pontas, no caso da linha). */
export function snapElement(e: StampElement, step: number): StampElement {
  if (e.kind === 'line') return { ...e, x1: snapMm(e.x1, step), y1: snapMm(e.y1, step), x2: snapMm(e.x2, step), y2: snapMm(e.y2, step) };
  const x = snapMm(e.x, step);
  const y = snapMm(e.y, step);
  const x1 = snapMm(e.x + e.w, step);
  const y1 = snapMm(e.y + e.h, step);
  return { ...e, x, y, w: Math.max(STAMP_MIN_MM, x1 - x), h: Math.max(STAMP_MIN_MM, y1 - y) };
}

export type StampAlignMode = 'left' | 'centerX' | 'right' | 'bottom' | 'centerY' | 'top';

/** Alinha vários elementos entre si, pela caixa que contém todos. */
export function alignElements(els: readonly StampElement[], mode: StampAlignMode): StampElement[] {
  if (els.length < 2) return [...els];
  const boxes = els.map(elementBox);
  const x0 = Math.min(...boxes.map((b) => b.x));
  const x1 = Math.max(...boxes.map((b) => b.x + b.w));
  const y0 = Math.min(...boxes.map((b) => b.y));
  const y1 = Math.max(...boxes.map((b) => b.y + b.h));
  return els.map((e, i) => {
    const b = boxes[i]!;
    switch (mode) {
      case 'left': return moveElement(e, x0 - b.x, 0);
      case 'right': return moveElement(e, x1 - (b.x + b.w), 0);
      case 'centerX': return moveElement(e, (x0 + x1) / 2 - (b.x + b.w / 2), 0);
      case 'bottom': return moveElement(e, 0, y0 - b.y);
      case 'top': return moveElement(e, 0, y1 - (b.y + b.h));
      case 'centerY': return moveElement(e, 0, (y0 + y1) / 2 - (b.y + b.h / 2));
    }
  });
}

/** Elemento novo, no ponto dado, com medidas de partida razoáveis. */
export function newStampElement(kind: StampElementKind, id: string, at: { x: number; y: number }, field: StampFieldKey = 'project'): StampElement {
  switch (kind) {
    case 'line': return { id, kind, x1: at.x, y1: at.y, x2: at.x + 20, y2: at.y, widthMm: 0.25 };
    case 'rect': return { id, kind, x: at.x, y: at.y, w: 20, h: 10, widthMm: 0.25 };
    case 'text': return { id, kind, x: at.x, y: at.y, w: 30, h: 6, text: 'Texto', sizeMm: 2.5, fit: true };
    case 'field': return { id, kind, field, x: at.x, y: at.y, w: 40, h: 6, sizeMm: 2.5, fit: true };
    case 'logo': return { id, kind, x: at.x, y: at.y, w: 24, h: 16 };
    case 'grid': return newGrid(id, { x: at.x, y: at.y, w: 60, h: 24 }, 3, 2);
  }
}

/** Caixa do arraste entre dois pontos, presa ao bloco e à grade. */
export function dragBox(a: { x: number; y: number }, b: { x: number; y: number }, block: { w: number; h: number }, step: number): MmBox {
  const cx = (v: number): number => snapMm(Math.min(block.w, Math.max(0, v)), step);
  const cy = (v: number): number => snapMm(Math.min(block.h, Math.max(0, v)), step);
  const x0 = Math.min(cx(a.x), cx(b.x));
  const y0 = Math.min(cy(a.y), cy(b.y));
  return { x: x0, y: y0, w: Math.max(cx(a.x), cx(b.x)) - x0, h: Math.max(cy(a.y), cy(b.y)) - y0 };
}

/** Id de elemento que ainda não existe no modelo. */
export function freshElementId(t: Pick<StampTemplate, 'elements'>, kind: StampElementKind): string {
  const used = new Set(t.elements.map((e) => e.id));
  let n = t.elements.length + 1;
  while (used.has(`${kind}-${n}`)) n++;
  return `${kind}-${n}`;
}

/** Pontos de captura de um modelo para o gesto: bordas e centros dos outros elementos e as bordas do bloco. */
export function snapTargets(t: Pick<StampTemplate, 'w' | 'h' | 'elements'>, skipIds: readonly string[]): { xs: number[]; ys: number[] } {
  const xs = [0, t.w / 2, t.w];
  const ys = [0, t.h / 2, t.h];
  for (const e of t.elements) {
    if (skipIds.includes(e.id)) continue;
    const b = elementBox(e);
    xs.push(b.x, b.x + b.w / 2, b.x + b.w);
    ys.push(b.y, b.y + b.h / 2, b.y + b.h);
  }
  return { xs, ys };
}

/** Menor ajuste que leva uma das bordas/centro candidatos a um alvo, dentro de `tol`; 0 se nada está perto. */
function nearestAdjust(cands: number[], targets: number[], tol: number): number {
  let best = 0;
  let bestAbs = tol + 1e-9;
  for (const c of cands) {
    for (const t of targets) {
      const d = t - c;
      if (Math.abs(d) < bestAbs) {
        bestAbs = Math.abs(d);
        best = d;
      }
    }
  }
  return best;
}

/** Soma ao deslocamento (dx, dy) o ajuste que encosta a caixa movida num alvo próximo (até `tolMm`). */
export function snapMoveToTargets(box: MmBox, dx: number, dy: number, targets: { xs: number[]; ys: number[] }, tolMm: number): { dx: number; dy: number } {
  const cx = [box.x + dx, box.x + dx + box.w / 2, box.x + dx + box.w];
  const cy = [box.y + dy, box.y + dy + box.h / 2, box.y + dy + box.h];
  return { dx: dx + nearestAdjust(cx, targets.xs, tolMm), dy: dy + nearestAdjust(cy, targets.ys, tolMm) };
}

/** Histórico de desfazer/refazer do rascunho (valores imutáveis; o limite evita crescer sem fim). */
export interface EditHistory<T> {
  past: readonly T[];
  present: T;
  future: readonly T[];
}

export const HISTORY_LIMIT = 100;

export const newHistory = <T>(present: T): EditHistory<T> => ({ past: [], present, future: [] });

export function pushHistory<T>(h: EditHistory<T>, next: T): EditHistory<T> {
  if (Object.is(next, h.present)) return h;
  return { past: [...h.past, h.present].slice(-HISTORY_LIMIT), present: next, future: [] };
}

export const undoHistory = <T>(h: EditHistory<T>): EditHistory<T> =>
  h.past.length === 0 ? h : { past: h.past.slice(0, -1), present: h.past[h.past.length - 1]!, future: [h.present, ...h.future] };

export const redoHistory = <T>(h: EditHistory<T>): EditHistory<T> =>
  h.future.length === 0 ? h : { past: [...h.past, h.present], present: h.future[0]!, future: h.future.slice(1) };
