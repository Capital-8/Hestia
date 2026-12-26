import { GRID_CELL_SIZE_MM, GRID_MIN_TRACK_MM, gridCells, trackSizes, type GridAxis, type StampGridCell, type StampGridEl } from '@hestia/model';
import { fitCellText, textUnits } from '@hestia/render';

/** Ajuste da coluna ou linha ao conteúdo (duplo clique na divisa): a menor medida que mostra o texto na letra pedida. */
export type CellText = (cell: StampGridCell) => { label: string; value: string };

const PAD_X = 2.6;
const PAD_Y = 1.6;
const LINE_STEP = 1.15;
const BOLD = 1.08;
/** Caixa de partida de um conteúdo especial (mm). */
const SPECIAL = { logo: { w: 24, h: 14 }, signature: { w: 45, h: 10 }, revisions: { w: 70, h: 18 } } as const;

const up = (v: number): number => Math.ceil(v * 2 - 1e-9) / 2;
const labelSize = (size: number): number => Math.min(2, size * 0.8);

/** Medida (mm) para a faixa `index`, ou null quando nela não há conteúdo que dite um tamanho. */
export function fitTrack(g: StampGridEl, axis: GridAxis, index: number, textOf: CellText): number | null {
  const cols = trackSizes(g, 'col');
  let need = 0;
  for (const cell of gridCells(g)) {
    const own = axis === 'col' ? cell.c === index && (cell.cs ?? 1) === 1 : cell.r === index && (cell.rs ?? 1) === 1;
    if (!own) continue;
    if (cell.special) {
      need = Math.max(need, SPECIAL[cell.special][axis === 'col' ? 'w' : 'h']);
      continue;
    }
    const { label, value } = textOf(cell);
    if (!label && !value) continue;
    const size = cell.sizeMm ?? GRID_CELL_SIZE_MM;
    const k = cell.bold ? BOLD : 1;
    if (axis === 'col') {
      const lines = value.split(/\r?\n/).map((v) => textUnits(v) * size * k);
      need = Math.max(need, Math.max(textUnits(label) * labelSize(size), ...lines) + PAD_X);
    } else {
      const width = cols.slice(cell.c, cell.c + (cell.cs ?? 1)).reduce((a, b) => a + b, 0) - PAD_X;
      const n = value ? Math.max(1, fitCellText(value, size, width / k, 1000).lines.length) : 0;
      const valueH = n ? size * (1.1 + (n - 1) * LINE_STEP) : 0;
      need = Math.max(need, (label ? labelSize(size) * 1.3 : 0) + valueH + PAD_Y);
    }
  }
  return need > 0 ? Math.max(GRID_MIN_TRACK_MM, up(need)) : null;
}
