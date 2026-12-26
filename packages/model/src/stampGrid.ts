import type { StampTextAlign } from './stamp.ts';
import type { StampFieldRef } from './stamp.ts';

/**
 * Quadro do carimbo: uma área dividida em linhas e colunas, com células que podem ser juntadas e levar texto próprio ou
 * um campo. As divisões são pesos relativos, então mover ou redimensionar o quadro redistribui o conteúdo sozinho.
 * As linhas contam de cima para baixo e as colunas da esquerda para a direita.
 */
export interface StampGridCell {
  r: number;
  c: number;
  /** Quantas linhas e colunas a célula ocupa (ausente = 1). */
  rs?: number;
  cs?: number;
  /** Texto próprio; ignorado quando há `field`. */
  text?: string;
  field?: StampFieldRef;
  /** Rótulo do campo: ausente = nome padrão do campo; vazio = só o valor. */
  label?: string;
  align?: StampTextAlign;
  sizeMm?: number;
  /** Letra em negrito no valor (o rótulo do campo nunca fica em negrito). */
  bold?: boolean;
  /** Cor do texto e fundo da célula (#rrggbb); ausentes = preto e sem fundo. */
  color?: string;
  fill?: string;
  /** Conteúdo especial da célula, no lugar de texto e campo: logotipo, linha de assinatura ou tabela de revisões. */
  special?: 'logo' | 'signature' | 'revisions';
}

export interface StampGridEl {
  id: string;
  kind: 'grid';
  x: number;
  y: number;
  w: number;
  h: number;
  /** Pesos das colunas e das linhas (em geral os mm de quando foram criadas). */
  cols: number[];
  rows: number[];
  /** Só as células juntadas ou com conteúdo; o resto é célula simples e vazia. */
  cells: StampGridCell[];
  /** Espessura das linhas (mm); 0 = sem linhas. */
  widthMm: number;
  /** Índices das colunas e linhas com a medida travada: não mudam ao arrastar vizinhas nem quando o selo estica. */
  lockedCols?: number[];
  lockedRows?: number[];
}

export const GRID_MAX_ROWS = 50;
export const GRID_MAX_COLS = 30;
export const GRID_MAX_CELLS = 600;
/** Menor largura/altura que o arraste de uma divisória deixa (mm). */
export const GRID_MIN_TRACK_MM = 2;
export const GRID_CELL_SIZE_MM = 2.5;

/** Faixa de células: linhas r0..r1 e colunas c0..c1, inclusive. */
export interface GridRange {
  r0: number;
  c0: number;
  r1: number;
  c1: number;
}

const clampInt = (v: number, max: number): number => Math.min(max, Math.max(1, Math.round(v) || 1));

export function newGrid(id: string, box: { x: number; y: number; w: number; h: number }, rows: number, cols: number): StampGridEl {
  const nc = clampInt(cols, GRID_MAX_COLS);
  const nr = clampInt(rows, Math.min(GRID_MAX_ROWS, Math.floor(GRID_MAX_CELLS / nc)));
  return { id, kind: 'grid', ...box, cols: Array<number>(nc).fill(box.w / nc), rows: Array<number>(nr).fill(box.h / nr), cells: [], widthMm: 0.25 };
}

const spanOf = (c: StampGridCell): GridRange => ({ r0: c.r, c0: c.c, r1: c.r + (c.rs ?? 1) - 1, c1: c.c + (c.cs ?? 1) - 1 });
const overlaps = (a: GridRange, b: GridRange): boolean => a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1;

/** A célula (com o conteúdo, se houver) que cobre a posição. */
export function gridCellAt(g: StampGridEl, r: number, c: number): StampGridCell {
  return g.cells.find((x) => r >= x.r && r < x.r + (x.rs ?? 1) && c >= x.c && c < x.c + (x.cs ?? 1)) ?? { r, c };
}

/** Todas as células visíveis, uma vez cada, em ordem de leitura. */
export function gridCells(g: StampGridEl): StampGridCell[] {
  const owner = ownerMatrix(g);
  const out: StampGridCell[] = [];
  for (let r = 0; r < g.rows.length; r++) {
    for (let c = 0; c < g.cols.length; c++) {
      const cell = owner[r]![c];
      if (!cell) out.push({ r, c });
      else if (cell.r === r && cell.c === c) out.push(cell);
    }
  }
  return out;
}

/** Célula gravada que cobre cada posição (undefined = célula simples vazia). */
export function ownerMatrix(g: StampGridEl): (StampGridCell | undefined)[][] {
  const m = g.rows.map(() => Array<StampGridCell | undefined>(g.cols.length).fill(undefined));
  for (const cell of g.cells) {
    const s = spanOf(cell);
    for (let r = s.r0; r <= s.r1; r++) for (let c = s.c0; c <= s.c1; c++) if (m[r]) m[r]![c] = cell;
  }
  return m;
}

/** Posições das divisões: xs da esquerda para a direita, ys de cima para baixo (mm do bloco, y para cima). */
export function gridLines(g: Pick<StampGridEl, 'x' | 'y' | 'w' | 'h' | 'cols' | 'rows'>): { xs: number[]; ys: number[] } {
  const acc = (start: number, size: number, weights: readonly number[], dir: 1 | -1): number[] => {
    const total = weights.reduce((a, b) => a + b, 0) || 1;
    let sum = 0;
    return [start, ...weights.map((w) => start + (dir * size * (sum += w)) / total)];
  };
  return { xs: acc(g.x, g.w, g.cols, 1), ys: acc(g.y + g.h, g.h, g.rows, -1) };
}

/** Caixa (mm do bloco) de uma célula. */
export function gridCellBox(lines: { xs: number[]; ys: number[] }, cell: StampGridCell): { x: number; y: number; w: number; h: number } {
  const s = spanOf(cell);
  const x = lines.xs[s.c0]!;
  const y = lines.ys[s.r1 + 1]!;
  return { x, y, w: lines.xs[s.c1 + 1]! - x, h: lines.ys[s.r0]! - y };
}

/** Célula sob o ponto (mm do bloco), ou null fora do quadro. */
export function gridHit(g: StampGridEl, p: { x: number; y: number }): StampGridCell | null {
  const { xs, ys } = gridLines(g);
  const c = xs.findIndex((v, i) => i < g.cols.length && p.x >= v && p.x <= xs[i + 1]!);
  const r = ys.findIndex((v, i) => i < g.rows.length && p.y <= v && p.y >= ys[i + 1]!);
  return r < 0 || c < 0 ? null : gridCellAt(g, r, c);
}

/** Aumenta a faixa até conter por inteiro toda célula juntada que ela toca. */
export function expandRange(g: StampGridEl, range: GridRange): GridRange {
  let cur = { ...range };
  for (;;) {
    let next = cur;
    for (const cell of g.cells) {
      const s = spanOf(cell);
      if (!overlaps(s, next)) continue;
      next = { r0: Math.min(next.r0, s.r0), c0: Math.min(next.c0, s.c0), r1: Math.max(next.r1, s.r1), c1: Math.max(next.c1, s.c1) };
    }
    if (next.r0 === cur.r0 && next.c0 === cur.c0 && next.r1 === cur.r1 && next.c1 === cur.c1) return next;
    cur = next;
  }
}

/** Faixa que vai de uma célula até outra. */
export function rangeBetween(g: StampGridEl, a: StampGridCell, b: StampGridCell): GridRange {
  const x = spanOf(a);
  const y = spanOf(b);
  return expandRange(g, { r0: Math.min(x.r0, y.r0), c0: Math.min(x.c0, y.c0), r1: Math.max(x.r1, y.r1), c1: Math.max(x.c1, y.c1) });
}

export const cellsInRange = (g: StampGridEl, range: GridRange): StampGridCell[] => gridCells(g).filter((c) => overlaps(spanOf(c), range));

const hasContent = (c: StampGridCell): boolean => c.field !== undefined || c.special !== undefined || (c.text ?? '') !== '';
const isPlain = (c: StampGridCell): boolean => (c.rs ?? 1) === 1 && (c.cs ?? 1) === 1 && !hasContent(c) && c.align === undefined && c.sizeMm === undefined && c.label === undefined && !c.bold && c.color === undefined && c.fill === undefined;

/** Grava a célula que começa em (r, c); célula simples sem nada sai da lista. */
export function setGridCell(g: StampGridEl, cell: StampGridCell): StampGridEl {
  const rest = g.cells.filter((x) => x.r !== cell.r || x.c !== cell.c);
  return { ...g, cells: isPlain(cell) ? rest : [...rest, cell] };
}

/** Junta a faixa numa célula só, com o primeiro conteúdo encontrado (ordem de leitura). */
export function mergeGridCells(g: StampGridEl, range: GridRange): StampGridEl {
  const full = expandRange(g, range);
  const inside = cellsInRange(g, full);
  if (inside.length < 2) return g;
  const src = inside.find(hasContent) ?? inside[0]!;
  const merged: StampGridCell = { ...src, r: full.r0, c: full.c0, rs: full.r1 - full.r0 + 1, cs: full.c1 - full.c0 + 1 };
  return { ...g, cells: [...g.cells.filter((c) => !overlaps(spanOf(c), full)), merged] };
}

/** Separa as células juntadas da faixa; o conteúdo fica na primeira posição. */
export function splitGridCells(g: StampGridEl, range: GridRange): StampGridEl {
  const cells = g.cells.flatMap((c) => {
    if (!overlaps(spanOf(c), range)) return [c];
    const one: StampGridCell = { ...c };
    delete one.rs;
    delete one.cs;
    return isPlain(one) ? [] : [one];
  });
  return { ...g, cells };
}

/** Muda a quantidade de linhas/colunas mantendo o tamanho do quadro; o que sobra fora some. */
export function setGridShape(g: StampGridEl, rows: number, cols: number): StampGridEl {
  const nc = clampInt(cols, GRID_MAX_COLS);
  const nr = clampInt(rows, Math.min(GRID_MAX_ROWS, Math.floor(GRID_MAX_CELLS / nc)));
  const resize = (w: readonly number[], n: number): number[] => {
    const avg = w.reduce((a, b) => a + b, 0) / Math.max(1, w.length) || 1;
    return Array.from({ length: n }, (_, i) => w[i] ?? avg);
  };
  const cells = g.cells
    .filter((c) => c.r < nr && c.c < nc)
    .map((c) => {
      const next = { ...c };
      if (next.rs !== undefined) next.rs = Math.min(next.rs, nr - c.r);
      if (next.cs !== undefined) next.cs = Math.min(next.cs, nc - c.c);
      return next;
    });
  const out: StampGridEl = { ...g, rows: resize(g.rows, nr), cols: resize(g.cols, nc), cells };
  if (g.lockedRows) out.lockedRows = g.lockedRows.filter((i) => i < nr);
  if (g.lockedCols) out.lockedCols = g.lockedCols.filter((i) => i < nc);
  return out;
}

/**
 * Arrasta a divisória `index` (entre as faixas index−1 e index) em `deltaMm`, para a direita (colunas) ou para baixo
 * (linhas). Só as duas vizinhas mudam; o quadro mantém o tamanho.
 */
export function moveGridDivider(g: StampGridEl, axis: 'col' | 'row', index: number, deltaMm: number): StampGridEl {
  const weights = axis === 'col' ? g.cols : g.rows;
  if (index < 1 || index >= weights.length) return g;
  const size = axis === 'col' ? g.w : g.h;
  const total = weights.reduce((a, b) => a + b, 0) || 1;
  const mm = weights.map((w) => (w / total) * size);
  const pair = mm[index - 1]! + mm[index]!;
  const min = Math.min(GRID_MIN_TRACK_MM, pair / 2);
  const first = Math.min(pair - min, Math.max(min, mm[index - 1]! + deltaMm));
  mm[index - 1] = first;
  mm[index] = pair - first;
  return axis === 'col' ? { ...g, cols: mm } : { ...g, rows: mm };
}

const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
export const GRID_SPECIALS: readonly NonNullable<StampGridCell['special']>[] = ['logo', 'signature', 'revisions'];
const lockValid = (list: unknown, n: number): boolean => list === undefined || (Array.isArray(list) && list.every((i) => Number.isInteger(i) && i >= 0 && i < n));

/** Estrutura válida (contagens, pesos, células sem sobreposição, cores, conteúdo especial e medidas travadas)? */
export function gridValid(g: StampGridEl): boolean {
  const weights = (w: unknown, max: number): w is number[] => Array.isArray(w) && w.length >= 1 && w.length <= max && w.every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0);
  if (!weights(g.cols, GRID_MAX_COLS) || !weights(g.rows, GRID_MAX_ROWS) || g.cols.length * g.rows.length > GRID_MAX_CELLS || !Array.isArray(g.cells)) return false;
  if (!lockValid(g.lockedCols, g.cols.length) || !lockValid(g.lockedRows, g.rows.length)) return false;
  const used = new Set<number>();
  for (const c of g.cells) {
    const s = spanOf(c);
    if (![c.r, c.c, c.rs ?? 1, c.cs ?? 1].every(Number.isInteger) || s.r0 < 0 || s.c0 < 0 || s.r1 < s.r0 || s.c1 < s.c0 || s.r1 >= g.rows.length || s.c1 >= g.cols.length) return false;
    if (c.text !== undefined && typeof c.text !== 'string') return false;
    if (c.label !== undefined && typeof c.label !== 'string') return false;
    if (c.sizeMm !== undefined && !(Number.isFinite(c.sizeMm) && c.sizeMm > 0)) return false;
    if (c.bold !== undefined && typeof c.bold !== 'boolean') return false;
    if (![c.color, c.fill].every((v) => v === undefined || (typeof v === 'string' && HEX_COLOR.test(v)))) return false;
    if (c.special !== undefined && !GRID_SPECIALS.includes(c.special)) return false;
    for (let r = s.r0; r <= s.r1; r++) {
      for (let col = s.c0; col <= s.c1; col++) {
        const key = r * GRID_MAX_COLS + col;
        if (used.has(key)) return false;
        used.add(key);
      }
    }
  }
  return true;
}
