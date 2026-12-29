import type { StampGridCell } from '@hestia/model';
import { fitCellText, type GridDrawing } from './stampGrid.ts';

/** Conteúdos especiais de uma célula do Quadro: tabela de revisões, linha de assinatura e logotipo. */
export interface CellRevisions {
  head: string[];
  rows: string[][];
  rowMm: number;
  sizeMm: number;
}

type Box = { x: number; y: number; w: number; h: number };
const RULE_MM = 0.13;
const BLANK_ROWS = 4;
const MIN_RULED_ROWS = 8;
/** Folga mínima entre o texto e a linha (mm de papel). */
const CLEAR_MM = 0.8;

/** Tabela de revisões dentro da célula: cabeçalho, uma linha por revisão e algumas linhas em branco para as próximas. */
export function revisionsCell(out: GridDrawing, b: Box, rev: CellRevisions, cell: StampGridCell, gridMm: number): void {
  const rows = [rev.head, ...rev.rows];
  const size = Math.min(cell.sizeMm ?? rev.sizeMm, rev.rowMm * 0.6);
  const tag = Math.min(size * 4.5, b.w * 0.12);
  const date = Math.min(size * 9, b.w * 0.24);
  const by = Math.min(size * 5.5, b.w * 0.16);
  const xs = [b.x, b.x + tag, b.x + tag + date, b.x + b.w - by, b.x + b.w];
  const padOf = (c: number): number => Math.min(0.9, (xs[c + 1]! - xs[c]!) * 0.08);
  const fitted = rows.map((values, i) => values.map((v, c) => fitCellText(v, size, xs[c + 1]! - xs[c]! - padOf(c) * 2, size * 3.4, i === 0)));
  // A linha com texto em duas ou três linhas fica mais alta; as demais têm a altura padrão.
  const needs = fitted.map((cells) => Math.max(rev.rowMm, ...cells.map((f) => (f.lines.length > 1 ? f.sizeMm * (1 + (f.lines.length - 1) * 1.15) + 2 * CLEAR_MM : 0))));
  const data = needs.reduce((a, v) => a + v, 0);
  // Poucas linhas em branco (a célula alta de uma folha grande não vira papel pautado), sempre inteiras.
  const wanted = Math.max(BLANK_ROWS, MIN_RULED_ROWS - rows.length);
  const room = Math.max(0, b.h - data);
  const whole = Math.floor(room / rev.rowMm + 0.01);
  // Se as linhas em branco chegam ao pé, a sobra se divide pelo número mais próximo de linhas: nem filete nem linha dobrada.
  const fills = room < (Math.min(wanted, whole) + 1) * rev.rowMm - 0.01;
  const blanks = fills ? Math.round(room / rev.rowMm) : Math.min(wanted, whole);
  const blankMm = fills && blanks > 0 ? room / blanks : rev.rowMm;
  // Sem lugar para mais uma linha, a sobra se reparte; com revisões demais, todas apertam: nenhuma some.
  const scale = data > b.h ? b.h / data : fills && blanks === 0 ? b.h / data : 1;
  const heights = [...needs.map((v) => v * scale), ...Array<number>(blanks).fill(blankMm)];
  const widthMm = gridMm > 0 ? Math.min(gridMm, 0.18) : RULE_MM;
  const color = cell.color;
  const rule = (x1: number, y1: number, x2: number, y2: number): void => {
    out.rules.push({ x1, y1, x2, y2, widthMm, ...(color ? { color } : {}) });
  };
  let foot = b.y + b.h;
  const bottoms = heights.map((h) => (foot -= h));
  for (const y of bottoms) if (y > b.y + 0.05) rule(b.x, y, b.x + b.w, y);
  if (foot < b.y + 0.05) foot = b.y;
  for (const x of xs.slice(1, -1)) rule(x, foot, x, b.y + b.h);
  fitted.forEach((cells, i) => {
    const rowMm = heights[i]!;
    const bold = i === 0;
    cells.forEach((first, c) => {
      const v = rows[i]![c]!;
      if (v === '') return;
      const fit = scale < 1 ? fitCellText(v, size, xs[c + 1]! - xs[c]! - padOf(c) * 2, rowMm - 0.4, bold) : first;
      const step = fit.sizeMm * 1.15;
      fit.lines.forEach((text, n) => {
        const y = bottoms[i]! + (rowMm - fit.sizeMm * 0.72) / 2 + ((fit.lines.length - 1) / 2 - n) * step;
        out.texts.push({ text, x: xs[c]! + padOf(c), y, sizeMm: fit.sizeMm, center: false, ...(bold ? { bold } : {}), ...(color ? { color } : {}) });
      });
    });
  });
}

/** Traço de assinatura no pé da célula; devolve a caixa que sobra acima dele para o texto. */
export function signatureLine(out: GridDrawing, b: Box, cell: StampGridCell): Box {
  const lift = Math.min(2.6, b.h * 0.2);
  const inset = Math.min(5, b.w * 0.08);
  out.rules.push({ x1: b.x + inset, y1: b.y + lift, x2: b.x + b.w - inset, y2: b.y + lift, widthMm: RULE_MM, ...(cell.color ? { color: cell.color } : {}) });
  return { x: b.x, y: b.y + lift, w: b.w, h: b.h - lift };
}

/** Logotipo: a imagem inteira dentro da célula; sem ela, o nome do escritório; sem os dois, em branco. */
export function logoCell(out: GridDrawing, b: Box, logo: { src?: string; name: string; hint: string }, cell: StampGridCell): void {
  const pad = Math.min(1.5, b.w * 0.06, b.h * 0.08);
  const box = { x: b.x + pad, y: b.y + pad, w: b.w - pad * 2, h: b.h - pad * 2 };
  if (logo.src) {
    out.images.push({ src: logo.src, box });
    return;
  }
  const content = logo.name || logo.hint;
  if (!content) return;
  const bold = logo.name !== '' && cell.bold === true;
  const fit = fitCellText(content, logo.name ? (cell.sizeMm ?? 5) : 2.5, box.w, box.h, bold);
  const color = logo.name ? cell.color : '#9aa0a6';
  const step = fit.sizeMm * 1.15;
  fit.lines.forEach((text, i) => {
    const y = b.y + b.h / 2 + ((fit.lines.length - 1) / 2 - i) * step - fit.sizeMm / 3;
    out.texts.push({ text, x: b.x + b.w / 2, y, sizeMm: fit.sizeMm, center: true, ...(bold ? { bold } : {}), ...(color ? { color } : {}) });
  });
}

