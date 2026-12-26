import {
  GRID_MAX_CELLS,
  GRID_MAX_COLS,
  GRID_MAX_ROWS,
  GRID_MIN_TRACK_MM,
  cellsInRange,
  expandRange,
  gridCellAt,
  gridValid,
  setGridShape,
  type GridRange,
  type StampGridCell,
  type StampGridEl,
} from './stampGrid.ts';
import type { StampElement, StampTemplate } from './stamp.ts';

/**
 * Operações do editor sobre o quadro do carimbo, todas puras: medidas em mm por faixa (coluna ou linha), travas,
 * inserir/excluir/duplicar/dividir e o ajuste do selo quando o quadro muda de tamanho. Uma operação que não cabe nos
 * limites do quadro devolve o próprio quadro (mesma referência), para quem chama saber que nada mudou.
 */
export type GridAxis = 'col' | 'row';

const EPS = 1e-6;
const round = (v: number): number => Math.round(v * 1000) / 1000;
const sum = (v: readonly number[]): number => v.reduce((a, b) => a + b, 0);
const range0 = (n: number): number[] => Array.from({ length: n }, (_, i) => i);
const maxOf = (axis: GridAxis): number => (axis === 'col' ? GRID_MAX_COLS : GRID_MAX_ROWS);
const countFits = (g: StampGridEl, axis: GridAxis, n: number): boolean => n >= 1 && n <= maxOf(axis) && n * (axis === 'col' ? g.rows.length : g.cols.length) <= GRID_MAX_CELLS;

/** Medida de cada faixa em mm (as linhas de cima para baixo). */
export function trackSizes(g: StampGridEl, axis: GridAxis): number[] {
  const weights = axis === 'col' ? g.cols : g.rows;
  const size = axis === 'col' ? g.w : g.h;
  const total = sum(weights) || 1;
  return weights.map((w) => (w / total) * size);
}

export const lockedTracks = (g: StampGridEl, axis: GridAxis): number[] => (axis === 'col' ? g.lockedCols : g.lockedRows) ?? [];

function withLocks(g: StampGridEl, axis: GridAxis, locks: readonly number[]): StampGridEl {
  const count = axis === 'col' ? g.cols.length : g.rows.length;
  const list = [...new Set(locks)].filter((i) => Number.isInteger(i) && i >= 0 && i < count).sort((a, b) => a - b);
  const out = { ...g };
  const key = axis === 'col' ? 'lockedCols' : 'lockedRows';
  if (list.length > 0) out[key] = list;
  else delete out[key];
  return out;
}

/** Grava as medidas; o quadro passa a ter a soma delas (o canto inferior esquerdo fica onde estava). */
function withTracks(g: StampGridEl, axis: GridAxis, mm: readonly number[]): StampGridEl {
  const list = mm.map(round);
  return axis === 'col' ? { ...g, cols: list, w: round(sum(list)) } : { ...g, rows: list, h: round(sum(list)) };
}

export function toggleTrackLock(g: StampGridEl, axis: GridAxis, indices: readonly number[], locked: boolean): StampGridEl {
  const now = lockedTracks(g, axis);
  return withLocks(g, axis, locked ? [...now, ...indices] : now.filter((i) => !indices.includes(i)));
}

/** Medida digitada: muda só as faixas pedidas (travadas inclusive, porque é um pedido direto); o quadro acompanha. */
export function setTrackSizes(g: StampGridEl, axis: GridAxis, indices: readonly number[], mm: number): StampGridEl {
  if (!Number.isFinite(mm)) return g;
  const value = Math.max(GRID_MIN_TRACK_MM, mm);
  const now = trackSizes(g, axis);
  if (indices.every((i) => now[i] === undefined || Math.abs(now[i]! - value) < 0.001)) return g;
  return withTracks(g, axis, now.map((v, i) => (indices.includes(i) ? value : v)));
}

/** A divisória interna `index` (entre index−1 e index) pode ser arrastada? */
export const dividerFree = (g: StampGridEl, axis: GridAxis, index: number): boolean => !lockedTracks(g, axis).includes(index - 1) && !lockedTracks(g, axis).includes(index);

/** Menor medida a que o arraste leva uma faixa; quem já é menor não salta para o mínimo. */
const floorOf = (v: number): number => Math.min(GRID_MIN_TRACK_MM, v);

/** Arrasta a divisória interna: só as duas vizinhas mudam e o quadro mantém o tamanho. */
export function dragDivider(g: StampGridEl, axis: GridAxis, index: number, deltaMm: number): StampGridEl {
  const mm = trackSizes(g, axis);
  if (index < 1 || index >= mm.length || !dividerFree(g, axis, index)) return g;
  const a = mm[index - 1]!;
  const b = mm[index]!;
  const d = Math.min(b - floorOf(b), Math.max(floorOf(a) - a, deltaMm));
  if (Math.abs(d) < EPS) return g;
  mm[index - 1] = a + d;
  mm[index] = b - d;
  return withTracks(g, axis, mm);
}

/** Arrasta a borda direita (colunas) ou de baixo (linhas): a última faixa e o quadro mudam juntos. */
export function dragOuterEdge(g: StampGridEl, axis: GridAxis, deltaMm: number): StampGridEl {
  const mm = trackSizes(g, axis);
  const last = mm.length - 1;
  if (lockedTracks(g, axis).includes(last)) return g;
  const next = Math.max(floorOf(mm[last]!), mm[last]! + deltaMm);
  if (Math.abs(next - mm[last]!) < EPS) return g;
  mm[last] = next;
  return withTracks(g, axis, mm);
}

/** Redimensionamento geral: as travadas mantêm a medida e as livres repartem o resto na mesma proporção. */
function scaleFree(g: StampGridEl, axis: GridAxis, target: number): StampGridEl {
  const mm = trackSizes(g, axis);
  const locks = lockedTracks(g, axis);
  const fixed = sum(mm.filter((_, i) => locks.includes(i)));
  const free = sum(mm) - fixed;
  if (free <= EPS) return axis === 'col' ? { ...g, cols: mm.map(round), w: round(fixed) } : { ...g, rows: mm.map(round), h: round(fixed) };
  const k = Math.max(0, target - fixed) / free;
  return withTracks(g, axis, mm.map((v, i) => (locks.includes(i) ? v : Math.max(floorOf(v), v * k))));
}

export function resizeGridTracks(g: StampGridEl, w: number, h: number): StampGridEl {
  let out = g;
  if (Math.abs(w - out.w) > EPS) out = scaleFree(out, 'col', w);
  if (Math.abs(h - out.h) > EPS) out = scaleFree(out, 'row', h);
  return out;
}

export function equalizeTracks(g: StampGridEl, axis: GridAxis, indices: readonly number[]): StampGridEl {
  const mm = trackSizes(g, axis);
  const free = indices.filter((i) => mm[i] !== undefined && !lockedTracks(g, axis).includes(i));
  if (free.length < 2) return g;
  const avg = sum(free.map((i) => mm[i]!)) / free.length;
  return withTracks(g, axis, mm.map((v, i) => (free.includes(i) ? avg : v)));
}

/** Posição e extensão da célula num eixo. */
const startOf = (c: StampGridCell, axis: GridAxis): number => (axis === 'col' ? c.c : c.r);
const spanOn = (c: StampGridCell, axis: GridAxis): number => (axis === 'col' ? c.cs : c.rs) ?? 1;

function placed(c: StampGridCell, axis: GridAxis, start: number, span: number): StampGridCell {
  const out: StampGridCell = { ...c };
  const key = axis === 'col' ? 'cs' : 'rs';
  if (axis === 'col') out.c = start;
  else out.r = start;
  if (span > 1) out[key] = span;
  else delete out[key];
  return out;
}

/** A célula tem algo que o usuário pôs (conteúdo ou formatação)? */
export const cellHasContent = (c: StampGridCell): boolean => c.field !== undefined || (c.text ?? '') !== '' || c.special !== undefined;
const cellPlain = (c: StampGridCell): boolean =>
  (c.rs ?? 1) === 1 && (c.cs ?? 1) === 1 && !cellHasContent(c) && c.label === undefined && c.align === undefined && c.sizeMm === undefined && !c.bold && c.color === undefined && c.fill === undefined;

/** Grava a célula que começa em (r, c); célula simples sem nada sai da lista. */
export function putGridCell(g: StampGridEl, cell: StampGridCell): StampGridEl {
  const rest = g.cells.filter((x) => x.r !== cell.r || x.c !== cell.c);
  return { ...g, cells: cellPlain(cell) ? rest : [...rest, cell] };
}

/** Aplica a mesma mudança a todas as células da faixa; chave com undefined volta ao padrão. */
export function patchGridCells(g: StampGridEl, range: GridRange, change: Partial<StampGridCell>): StampGridEl {
  return cellsInRange(g, range).reduce((acc, cell) => {
    const next: StampGridCell = { ...cell, ...change };
    for (const k of Object.keys(change) as (keyof StampGridCell)[]) if (change[k] === undefined) delete next[k];
    return putGridCell(acc, next);
  }, g);
}

/** Tira o conteúdo (a formatação fica). */
export const clearGridCells = (g: StampGridEl, range: GridRange): StampGridEl => patchGridCells(g, range, { text: undefined, field: undefined, label: undefined, special: undefined });

const overlaps = (a: StampGridCell, b: StampGridCell): boolean => touches(a, { r0: b.r, c0: b.c, r1: b.r + (b.rs ?? 1) - 1, c1: b.c + (b.cs ?? 1) - 1 });
const touches = (c: StampGridCell, r: GridRange): boolean => c.r <= r.r1 && c.r + (c.rs ?? 1) - 1 >= r.r0 && c.c <= r.c1 && c.c + (c.cs ?? 1) - 1 >= r.c0;

/** Junta a faixa numa célula só, com o primeiro conteúdo encontrado (ordem de leitura). */
export function joinGridCells(g: StampGridEl, range: GridRange): StampGridEl {
  const full = expandRange(g, range);
  const inside = cellsInRange(g, full);
  if (inside.length < 2) return g;
  const src = inside.find(cellHasContent) ?? inside[0]!;
  const merged: StampGridCell = { ...src, r: full.r0, c: full.c0, rs: full.r1 - full.r0 + 1, cs: full.c1 - full.c0 + 1 };
  if (merged.rs === 1) delete merged.rs;
  if (merged.cs === 1) delete merged.cs;
  return { ...g, cells: [...g.cells.filter((c) => !touches(c, full)), merged] };
}

/** Desfaz as junções da faixa; o conteúdo fica na primeira posição. */
export function separateGridCells(g: StampGridEl, range: GridRange): StampGridEl {
  if (!g.cells.some((c) => touches(c, range) && ((c.rs ?? 1) > 1 || (c.cs ?? 1) > 1))) return g;
  const cells = g.cells.flatMap((c) => {
    if (!touches(c, range)) return [c];
    const one: StampGridCell = { ...c };
    delete one.rs;
    delete one.cs;
    return cellPlain(one) ? [] : [one];
  });
  return { ...g, cells };
}

/** Insere `sizes.length` faixas antes da posição `at`; célula juntada que atravessa o ponto cresce. */
function insertSized(g: StampGridEl, axis: GridAxis, at: number, sizes: readonly number[]): StampGridEl {
  const mm = trackSizes(g, axis);
  const n = sizes.length;
  if (n < 1 || at < 0 || at > mm.length || !countFits(g, axis, mm.length + n)) return g;
  const cells = g.cells.map((c) => {
    const s = startOf(c, axis);
    const span = spanOn(c, axis);
    if (s >= at) return placed(c, axis, s + n, span);
    return s + span > at ? placed(c, axis, s, span + n) : c;
  });
  const out = withTracks({ ...g, cells }, axis, [...mm.slice(0, at), ...sizes, ...mm.slice(at)]);
  return withLocks(out, axis, lockedTracks(g, axis).map((i) => (i >= at ? i + n : i)));
}

/** Insere faixas novas em `at`, com a medida da vizinha. */
export function insertTracks(g: StampGridEl, axis: GridAxis, at: number, count = 1): StampGridEl {
  const mm = trackSizes(g, axis);
  const like = mm[Math.min(mm.length - 1, Math.max(0, at - 1))]!;
  return insertSized(g, axis, at, Array<number>(Math.max(0, count)).fill(like));
}

export function deleteTracks(g: StampGridEl, axis: GridAxis, indices: readonly number[]): StampGridEl {
  const count = axis === 'col' ? g.cols.length : g.rows.length;
  const gone = [...new Set(indices)].filter((i) => i >= 0 && i < count).sort((a, b) => b - a);
  if (gone.length === 0 || gone.length >= count) return g;
  let cells = g.cells;
  let mm = trackSizes(g, axis);
  let locks = lockedTracks(g, axis);
  for (const at of gone) {
    cells = cells.flatMap((c) => {
      const s = startOf(c, axis);
      const span = spanOn(c, axis);
      if (s > at) return [placed(c, axis, s - 1, span)];
      if (s + span <= at) return [c];
      if (span === 1) return [];
      const next = placed(c, axis, s, span - 1);
      return cellPlain(next) ? [] : [next];
    });
    mm = mm.filter((_, i) => i !== at);
    locks = locks.filter((i) => i !== at).map((i) => (i > at ? i - 1 : i));
  }
  return withLocks(withTracks({ ...g, cells }, axis, mm), axis, locks);
}

/** Copia as faixas `from`..`to` logo depois delas, com medidas, conteúdo e travas. */
export function duplicateTracks(g: StampGridEl, axis: GridAxis, from: number, to: number): StampGridEl {
  const mm = trackSizes(g, axis);
  if (from < 0 || to >= mm.length || to < from) return g;
  const n = to - from + 1;
  const out = insertSized(g, axis, to + 1, mm.slice(from, to + 1));
  if (out === g) return g;
  // Só as células inteiras no bloco são copiadas; onde uma juntada que passa do bloco já cresceu, não há cópia.
  const copies = g.cells
    .filter((c) => startOf(c, axis) >= from && startOf(c, axis) + spanOn(c, axis) - 1 <= to)
    .map((c) => placed(c, axis, startOf(c, axis) + n, spanOn(c, axis)))
    .filter((copy) => !out.cells.some((o) => overlaps(o, copy)));
  const locks = lockedTracks(g, axis).filter((i) => i >= from && i <= to).map((i) => i + n);
  return withLocks({ ...out, cells: [...out.cells, ...copies] }, axis, [...lockedTracks(out, axis), ...locks]);
}

/**
 * Divide a célula em duas. Juntada no eixo pedido, reparte as faixas que ocupa; simples, a faixa dela vira duas
 * metades e as outras células da faixa continuam inteiras. O conteúdo fica na primeira parte.
 */
export function splitCellInTwo(g: StampGridEl, r: number, c: number, axis: GridAxis): StampGridEl {
  const cell = gridCellAt(g, r, c);
  const start = startOf(cell, axis);
  const span = spanOn(cell, axis);
  const rest = g.cells.filter((x) => x.r !== cell.r || x.c !== cell.c);
  if (span > 1) {
    const first = Math.ceil(span / 2);
    const a = placed(cell, axis, start, first);
    const b = placed({ r: cell.r, c: cell.c, ...(cell.rs ? { rs: cell.rs } : {}), ...(cell.cs ? { cs: cell.cs } : {}) }, axis, start + first, span - first);
    return { ...g, cells: [...rest, ...(cellPlain(a) ? [] : [a]), ...(cellPlain(b) ? [] : [b])] };
  }
  const mm = trackSizes(g, axis);
  if (!countFits(g, axis, mm.length + 1)) return g;
  const half = Math.max(GRID_MIN_TRACK_MM, mm[start]! / 2);
  const otherAxis: GridAxis = axis === 'col' ? 'row' : 'col';
  const oStart = startOf(cell, otherAxis);
  const oEnd = oStart + spanOn(cell, otherAxis) - 1;
  // As outras células desta faixa passam a ocupar as duas metades; as posições vazias são juntadas pelo mesmo motivo.
  const across = axis === 'col' ? g.rows.length : g.cols.length;
  const keep: StampGridCell[] = [];
  for (let i = 0; i < across; i++) {
    if (i >= oStart && i <= oEnd) continue;
    const other = axis === 'col' ? gridCellAt(g, i, start) : gridCellAt(g, start, i);
    if (startOf(other, otherAxis) === i && !g.cells.includes(other)) keep.push(other);
  }
  const all = [...rest, ...keep].map((x) => {
    const s = startOf(x, axis);
    const n = spanOn(x, axis);
    if (s > start) return placed(x, axis, s + 1, n);
    return s + n > start ? placed(x, axis, s, n + 1) : x;
  });
  const cells = [...all, ...(cellPlain(cell) ? [] : [cell])];
  const out = withTracks({ ...g, cells }, axis, [...mm.slice(0, start), half, half, ...mm.slice(start + 1)]);
  const locks = lockedTracks(g, axis);
  return withLocks(out, axis, [...locks.map((i) => (i > start ? i + 1 : i)), ...(locks.includes(start) ? [start + 1] : [])]);
}

/** Muda a quantidade de linhas e colunas mantendo o tamanho; as travas que sobram fora somem. */
export function setGridCount(g: StampGridEl, rows: number, cols: number): StampGridEl {
  const out = setGridShape(g, rows, cols);
  return withLocks(withLocks(out, 'col', lockedTracks(g, 'col')), 'row', lockedTracks(g, 'row'));
}

/** Quadro íntegro, travas inclusive. */
export function gridConsistent(g: StampGridEl): boolean {
  const ok = (list: number[] | undefined, n: number): boolean => list === undefined || list.every((i) => Number.isInteger(i) && i >= 0 && i < n);
  return gridValid(g) && ok(g.lockedCols, g.cols.length) && ok(g.lockedRows, g.rows.length);
}

/** Faixas cobertas pela seleção num eixo. */
export const rangeTracks = (range: GridRange, axis: GridAxis): number[] =>
  axis === 'col' ? range0(range.c1 - range.c0 + 1).map((i) => range.c0 + i) : range0(range.r1 - range.r0 + 1).map((i) => range.r0 + i);

/**
 * Troca o quadro do selo. Se ele muda de tamanho, o selo cresce ou diminui junto: o que está acima do quadro sobe ou
 * desce e o que está à direita anda, sem sobrepor nem deixar buraco.
 */
export function replaceStampGrid(t: StampTemplate, next: StampGridEl): StampTemplate {
  const old = t.elements.find((e): e is StampGridEl => e.kind === 'grid' && e.id === next.id);
  if (!old || old === next) return t;
  const dw = round(next.w - old.w);
  const dh = round(next.h - old.h);
  if (dw === 0 && dh === 0) return { ...t, elements: t.elements.map((e) => (e === old ? next : e)) };
  const right = old.x + old.w - 0.01;
  const top = old.y + old.h - 0.01;
  const shift = (e: StampElement): StampElement => {
    if (e === old) return next;
    if (e.kind === 'line') {
      const mx = Math.min(e.x1, e.x2) >= right ? dw : 0;
      const my = Math.min(e.y1, e.y2) >= top ? dh : 0;
      return mx === 0 && my === 0 ? e : { ...e, x1: e.x1 + mx, x2: e.x2 + mx, y1: e.y1 + my, y2: e.y2 + my };
    }
    const mx = e.x >= right ? dw : 0;
    const my = e.y >= top ? dh : 0;
    return mx === 0 && my === 0 ? e : { ...e, x: e.x + mx, y: e.y + my };
  };
  const area = t.revisions?.area;
  const revisions = area ? { ...t.revisions!, area: { ...area, x: area.x + (area.x >= right ? dw : 0), y: area.y + (area.y >= top ? dh : 0) } } : t.revisions;
  return { ...t, w: round(t.w + dw), h: round(t.h + dh), elements: t.elements.map(shift), ...(revisions ? { revisions } : {}) };
}
