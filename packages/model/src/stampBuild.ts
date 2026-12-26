import type { StampFieldRef } from './stamp.ts';
import type { StampGridCell, StampGridEl } from './stampGrid.ts';

/** Atalhos para montar os selos em Quadro (sem dependências de valor, para não criar ciclo de importação). */
type CellExtra = Partial<Omit<StampGridCell, 'r' | 'c' | 'field'>>;

export const fieldCell = (r: number, c: number, field: StampFieldRef, extra: CellExtra = {}): StampGridCell => ({ r, c, field, ...extra });
export const specialCell = (r: number, c: number, special: NonNullable<StampGridCell['special']>, extra: CellExtra & { field?: StampFieldRef } = {}): StampGridCell => ({ r, c, special, ...extra });

/** Quadro que ocupa o bloco inteiro: os pesos são os próprios milímetros, e a soma dá o tamanho do selo. */
export const blockGrid = (cols: number[], rows: number[], cells: StampGridCell[], extra: Partial<Pick<StampGridEl, 'lockedCols' | 'lockedRows' | 'widthMm'>> = {}): StampGridEl => ({
  id: 'grid',
  kind: 'grid',
  x: 0,
  y: 0,
  w: cols.reduce((a, b) => a + b, 0),
  h: rows.reduce((a, b) => a + b, 0),
  cols,
  rows,
  cells,
  widthMm: 0.25,
  ...extra,
});
