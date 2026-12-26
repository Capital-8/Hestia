import { gridCellAt, rangeBetween, type GridAxis, type GridRange, type StampGridEl } from '@hestia/model';

/** Seleção no quadro: uma faixa de células ou colunas/linhas inteiras escolhidas pelo cabeçalho. */
export interface CellSel {
  id: string;
  kind: 'cells' | 'col' | 'row';
  a: { r: number; c: number };
  b: { r: number; c: number };
}

export const cellSel = (id: string, r: number, c: number): CellSel => ({ id, kind: 'cells', a: { r, c }, b: { r, c } });

export function trackSel(id: string, axis: GridAxis, from: number, to: number = from): CellSel {
  const at = (i: number): { r: number; c: number } => (axis === 'col' ? { r: 0, c: i } : { r: i, c: 0 });
  return { id, kind: axis, a: at(from), b: at(to) };
}

/** Faixa de células da seleção, ou null se ela não vale para este quadro. */
export function rangeOf(g: StampGridEl, s: CellSel | null): GridRange | null {
  if (!s || s.id !== g.id) return null;
  if (Math.max(s.a.r, s.b.r) >= g.rows.length || Math.max(s.a.c, s.b.c) >= g.cols.length) return null;
  const c0 = Math.min(s.a.c, s.b.c);
  const c1 = Math.max(s.a.c, s.b.c);
  const r0 = Math.min(s.a.r, s.b.r);
  const r1 = Math.max(s.a.r, s.b.r);
  if (s.kind === 'col') return { r0: 0, r1: g.rows.length - 1, c0, c1 };
  if (s.kind === 'row') return { r0, r1, c0: 0, c1: g.cols.length - 1 };
  return rangeBetween(g, gridCellAt(g, s.a.r, s.a.c), gridCellAt(g, s.b.r, s.b.c));
}

export type Direction = 'left' | 'right' | 'up' | 'down';

/** Célula vizinha naquela direção, saltando a extensão da célula juntada; na borda fica onde está. */
export function neighbourCell(g: StampGridEl, at: { r: number; c: number }, dir: Direction): { r: number; c: number } {
  const cell = gridCellAt(g, at.r, at.c);
  let { r, c } = at;
  if (dir === 'left') c = cell.c - 1;
  if (dir === 'right') c = cell.c + (cell.cs ?? 1);
  if (dir === 'up') r = cell.r - 1;
  if (dir === 'down') r = cell.r + (cell.rs ?? 1);
  if (r < 0 || c < 0 || r >= g.rows.length || c >= g.cols.length) return { r: cell.r, c: cell.c };
  return { r, c };
}

/** Próxima célula na ordem de leitura (Tab), dando a volta. */
export function nextCell(g: StampGridEl, at: { r: number; c: number }, back: boolean): { r: number; c: number } {
  const total = g.rows.length * g.cols.length;
  const start = gridCellAt(g, at.r, at.c);
  let i = start.r * g.cols.length + start.c;
  for (let n = 0; n < total; n++) {
    i = (i + (back ? total - 1 : 1)) % total;
    const r = Math.floor(i / g.cols.length);
    const c = i % g.cols.length;
    const cell = gridCellAt(g, r, c);
    if (cell.r === r && cell.c === c) return { r, c };
  }
  return { r: start.r, c: start.c };
}
