import { cellsInRange, gridCellAt, putGridCell, type GridRange, type StampGridCell, type StampGridEl } from '@hestia/model';

/** Copiar e colar célula ou faixa do quadro, com as junções internas. */
export interface CellClip {
  rows: number;
  cols: number;
  cells: StampGridCell[];
}

export function copyCells(g: StampGridEl, range: GridRange): CellClip {
  return {
    rows: range.r1 - range.r0 + 1,
    cols: range.c1 - range.c0 + 1,
    cells: cellsInRange(g, range).map((c) => ({ ...c, r: c.r - range.r0, c: c.c - range.c0 })),
  };
}

const rect = (c: StampGridCell): GridRange => ({ r0: c.r, c0: c.c, r1: c.r + (c.rs ?? 1) - 1, c1: c.c + (c.cs ?? 1) - 1 });
const hit = (a: GridRange, b: GridRange): boolean => a.r0 <= b.r1 && b.r0 <= a.r1 && a.c0 <= b.c1 && b.c0 <= a.c1;

/** Tira as células do caminho e grava a nova. */
function place(g: StampGridEl, cell: StampGridCell): StampGridEl {
  const area = rect(cell);
  return putGridCell({ ...g, cells: g.cells.filter((c) => !hit(rect(c), area)) }, cell);
}

/**
 * Cola no canto da seleção. Uma célula copiada preenche todas as selecionadas (mantendo as junções do destino); uma
 * faixa entra inteira e o que passar da borda do quadro fica de fora.
 */
export function pasteCells(g: StampGridEl, range: GridRange, clip: CellClip): StampGridEl {
  if (clip.cells.length === 1 && clip.rows === 1 && clip.cols === 1) {
    const src = clip.cells[0]!;
    return cellsInRange(g, range).reduce((acc, to) => {
      const cur = gridCellAt(acc, to.r, to.c);
      const next: StampGridCell = { ...src, r: cur.r, c: cur.c };
      if (cur.rs !== undefined) next.rs = cur.rs;
      else delete next.rs;
      if (cur.cs !== undefined) next.cs = cur.cs;
      else delete next.cs;
      return place(acc, next);
    }, g);
  }
  return clip.cells.reduce((acc, src) => {
    const r = range.r0 + src.r;
    const c = range.c0 + src.c;
    if (r >= acc.rows.length || c >= acc.cols.length) return acc;
    const next: StampGridCell = { ...src, r, c };
    if (next.rs !== undefined) next.rs = Math.min(next.rs, acc.rows.length - r);
    if (next.cs !== undefined) next.cs = Math.min(next.cs, acc.cols.length - c);
    return place(acc, next);
  }, g);
}
