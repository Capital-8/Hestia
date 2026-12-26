import type { StampElement, StampTemplate } from './stamp.ts';
import { blockGrid, fieldCell as f, specialCell as sp } from './stampBuild.ts';
import { GRID_MAX_CELLS, GRID_MAX_COLS, GRID_MAX_ROWS, type StampGridCell, type StampGridEl } from './stampGrid.ts';

/**
 * Blocos prontos: trechos de Quadro (responsável, revisões, número…) que entram no selo como linhas novas. As colunas
 * do bloco aproveitam as divisões que o selo já tem; onde não houver uma próxima, a coluna é dividida.
 */
export type StampBlockId = 'signer' | 'revisions' | 'number' | 'logo' | 'work' | 'scaleDate';

export interface StampBlock {
  id: StampBlockId;
  /** Chave do nome no dicionário da interface. */
  textKey: string;
}

export const STAMP_BLOCKS: readonly StampBlock[] = [
  { id: 'signer', textKey: 'selo_bloco_responsavel' },
  { id: 'revisions', textKey: 'selo_bloco_revisoes' },
  { id: 'number', textKey: 'selo_bloco_numero' },
  { id: 'logo', textKey: 'selo_bloco_logotipo' },
  { id: 'work', textKey: 'selo_bloco_obra' },
  { id: 'scaleDate', textKey: 'selo_bloco_escala_data' },
];

/** Onde o bloco entra: acima de tudo, abaixo de tudo ou antes da linha de índice dado. */
export type StampBlockPosition = 'top' | 'bottom' | number;

/** O bloco desenhado numa largura de 100 (colunas em porcentagem) e linhas em mm. */
const SHAPES: Record<StampBlockId, () => StampGridEl> = {
  signer: () => blockGrid([100], [20], [sp(0, 0, 'signature', { field: 'responsible' })]),
  revisions: () => blockGrid([100], [25], [sp(0, 0, 'revisions')]),
  number: () => blockGrid([60, 40], [10, 10], [
    f(0, 0, 'sheetNumber', { rs: 2, sizeMm: 10, align: 'center', bold: true }),
    f(0, 1, 'sheetOf', { sizeMm: 3.5 }),
    f(1, 1, 'revision', { sizeMm: 3.5 }),
  ]),
  logo: () => blockGrid([55, 45], [20], [sp(0, 0, 'logo'), f(0, 1, 'officeContact', { label: '', sizeMm: 2 })]),
  work: () => blockGrid([100], [13, 10, 10], [f(0, 0, 'project', { sizeMm: 4, bold: true }), f(1, 0, 'address'), f(2, 0, 'client')]),
  scaleDate: () => blockGrid([50, 50], [11], [f(0, 0, 'scale'), f(0, 1, 'date')]),
};

/** Distância (mm) em que uma divisão já existente serve ao bloco. */
const SNAP_MM = 6;

const sum = (w: readonly number[]): number => w.reduce((a, b) => a + b, 0);

/** Índice da divisão vertical em `at` mm: a mais próxima, ou uma nova, dividindo a coluna que passa ali. */
function dividerAt(g: StampGridEl, at: number): { grid: StampGridEl; index: number } {
  const edges = g.cols.reduce<number[]>((a, w) => [...a, a[a.length - 1]! + w], [0]);
  const near = edges.reduce((best, x, i) => (Math.abs(x - at) < Math.abs(edges[best]! - at) ? i : best), 0);
  if (Math.abs(edges[near]! - at) <= SNAP_MM || g.cols.length >= GRID_MAX_COLS) return { grid: g, index: near };
  const col = edges.findIndex((x, i) => x < at && at < edges[i + 1]!);
  const cols = [...g.cols];
  cols.splice(col, 1, at - edges[col]!, edges[col + 1]! - at);
  const cells = g.cells.map((c) => {
    const end = c.c + (c.cs ?? 1) - 1;
    if (c.c > col) return { ...c, c: c.c + 1 };
    return end >= col ? { ...c, cs: (c.cs ?? 1) + 1 } : c;
  });
  // Célula simples na coluna dividida continua uma só.
  for (let r = 0; r < g.rows.length; r++) {
    if (!g.cells.some((c) => r >= c.r && r < c.r + (c.rs ?? 1) && col >= c.c && col < c.c + (c.cs ?? 1))) cells.push({ r, c: col, cs: 2 });
  }
  const lockedCols = g.lockedCols?.flatMap((i) => (i > col ? [i + 1] : i === col ? [i, i + 1] : [i]));
  return { grid: { ...g, cols, cells, ...(lockedCols ? { lockedCols } : {}) }, index: col + 1 };
}

/**
 * Acrescenta o bloco ao Quadro do selo (o primeiro que houver) e aumenta o selo na altura do bloco. Selo sem Quadro
 * ganha um, acima do desenho. Se passar do limite de linhas ou células, o modelo volta como veio.
 */
export function inserirBloco(template: StampTemplate, bloco: StampBlockId, posicao: StampBlockPosition = 'bottom'): StampTemplate {
  const make = SHAPES[bloco];
  if (!make) return template;
  const shape = make();
  const found = template.elements.find((e): e is StampGridEl => e.kind === 'grid');
  if (!found) {
    const scale = template.w / shape.w;
    const ids = new Set(template.elements.map((e) => e.id));
    let id = 'grid';
    for (let n = 2; ids.has(id); n++) id = `grid-${n}`;
    const own: StampGridEl = { ...shape, id, x: 0, y: template.h, w: template.w, cols: shape.cols.map((w) => w * scale) };
    return { ...template, h: template.h + own.h, elements: [...template.elements, own] };
  }
  // Colunas em mm, para o bloco escolher divisões.
  const total = sum(found.cols) || 1;
  let grid: StampGridEl = { ...found, cols: found.cols.map((w) => (w / total) * found.w) };
  const marks = shape.cols.slice(0, -1).reduce<number[]>((a, w) => [...a, (a[a.length - 1] ?? 0) + w], []);
  const inner: number[] = [];
  for (const mark of marks) {
    const before = grid.cols.length;
    const next = dividerAt(grid, (mark / shape.w) * found.w);
    // Uma divisão nova desloca as anteriores que ficavam à direita dela.
    if (next.grid.cols.length > before) inner.forEach((v, i) => v >= next.index && (inner[i] = v + 1));
    grid = next.grid;
    inner.push(next.index);
  }
  // Onde a coluna do bloco começa e termina no Quadro.
  const edges = [0, ...inner, grid.cols.length];
  if (edges.some((v, i) => i > 0 && v <= edges[i - 1]!)) return template;
  const nr = grid.rows.length;
  let at = posicao === 'top' ? 0 : posicao === 'bottom' ? nr : Math.max(0, Math.min(nr, Math.round(posicao)));
  // Nunca corta uma célula juntada ao meio: desce até o fim dela.
  for (;;) {
    const crossing = grid.cells.find((c) => c.r < at && c.r + (c.rs ?? 1) > at);
    if (!crossing) break;
    at = crossing.r + (crossing.rs ?? 1);
  }
  const added = shape.rows.length;
  if (nr + added > GRID_MAX_ROWS || (nr + added) * grid.cols.length > GRID_MAX_CELLS) return template;
  const mm = sum(grid.rows) || 1;
  const rows = grid.rows.map((w) => (w / mm) * found.h);
  rows.splice(at, 0, ...shape.rows);
  const moved = grid.cells.map((c) => (c.r >= at ? { ...c, r: c.r + added } : c));
  const fresh: StampGridCell[] = shape.cells.map((c) => {
    const from = edges[c.c]!;
    const span = edges[c.c + (c.cs ?? 1)]! - from;
    const cell: StampGridCell = { ...c, r: c.r + at, c: from };
    if (span > 1) cell.cs = span;
    else delete cell.cs;
    return cell;
  });
  const next: StampGridEl = { ...grid, rows, h: found.h + sum(shape.rows), cells: [...moved, ...fresh] };
  if (grid.lockedRows?.length) {
    // Linhas novas ficam travadas, menos a das revisões, que pode receber a sobra.
    const own = bloco === 'revisions' ? [] : shape.rows.map((_, i) => at + i);
    next.lockedRows = [...grid.lockedRows.map((i) => (i >= at ? i + added : i)), ...own].sort((a, b) => a - b);
  }
  const rowsAbove = sum(rows.slice(0, at));
  const cut = found.y + found.h - rowsAbove;
  const grew = sum(shape.rows);
  // O que está acima do ponto de entrada sobe junto.
  const lift = (e: StampElement): StampElement => {
    if (e.id === found.id) return next;
    if (e.kind === 'line') return e.y1 >= cut && e.y2 >= cut ? { ...e, y1: e.y1 + grew, y2: e.y2 + grew } : e;
    return e.y >= cut ? { ...e, y: e.y + grew } : e;
  };
  return { ...template, h: template.h + grew, elements: template.elements.map(lift) };
}
