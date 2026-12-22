import type { SheetViewport } from '@hestia/model';
import { t, type Lang } from '../i18n.ts';
import { emptyParts, type ViewportParts } from './types.ts';

/** Tabela de papel (mm) usada pelos quadros/quantitativos da prancha: mesma caixa, título, cabeçalho, linhas e totais. */
export interface PaperTableColumn {
  label: string;
  /** Peso relativo da largura da coluna. */
  weight: number;
  right?: boolean;
}

export interface PaperTableRow {
  cells: string[];
  /** Linha de total/negrito: recebe uma linha acima (nunca em cima do texto). */
  strong?: boolean;
}

export interface PaperTableContent {
  title: string;
  columns: PaperTableColumn[];
  rows: PaperTableRow[];
  widthMm: number;
}

const INK = '#16181c';
const GREY = '#8a929c';
/** Texto do cabeçalho: escuro o bastante para ler impresso (o cinza claro fica só nas linhas). */
const HEAD_INK = '#3a414a';
const TITLE_MM = 3.2;
const HEAD_MM = 2.3;
const BODY_MM = 2.3;
const LINE_MM = 0.15;
const BORDER_MM = 0.25;
const PAD_MM = 3;
const TITLE_H_MM = 10;
const HEAD_H_MM = 6;
export const PAPER_TABLE_ROW_MM = 4.6;

/** Largura aproximada do texto em mm (médias do tipo sans-serif usado no papel), para alinhar à direita. */
function larguraTextoMm(texto: string, sizeMm: number): number {
  let em = 0;
  for (const ch of texto) {
    if (ch === ' ' || ch === '.' || ch === ',') em += 0.28;
    else if (ch === 'Ø' || ch === 'ø') em += 0.78;
    else if (ch >= 'A' && ch <= 'Z') em += 0.67;
    else em += 0.56;
  }
  return em * sizeMm;
}

/** Altura da caixa (mm de papel) que acomoda título, cabeçalho, linhas e moldura. */
export function paperTableHeightMm(rows: number): number {
  return TITLE_H_MM + HEAD_H_MM + Math.max(1, rows) * PAPER_TABLE_ROW_MM + PAD_MM * 2 + 2;
}

/** Desenha a tabela dentro da caixa da vista, em mm de papel (independe da escala). */
export function paperTablePartsOf(vp: Pick<SheetViewport, 'at' | 'size'>, content: PaperTableContent, lang: Lang = 'pt'): ViewportParts {
  const out = emptyParts();
  const x0 = vp.at.x + PAD_MM;
  const x1 = vp.at.x + vp.size.w - PAD_MM;
  const yTop = vp.at.y + vp.size.h - PAD_MM;
  const yBottom = vp.at.y + PAD_MM;
  const ink = INK;
  const grey = GREY;
  const text = (at: { x: number; y: number }, value: string, sizeMm: number, color = INK, center = false): void => {
    out.texts.push({ at, text: value, sizeMm, rotation: 0, center, color });
  };
  const line = (y: number, color = grey): void => {
    out.paths.push({ pts: [{ x: x0, y }, { x: x1, y }], closed: false, widthMm: LINE_MM, color });
  };
  out.paths.push({ pts: [{ x: x0, y: yBottom }, { x: x1, y: yBottom }, { x: x1, y: yTop }, { x: x0, y: yTop }], closed: true, widthMm: BORDER_MM, color: ink });
  text({ x: x0 + 1.2, y: yTop - 3.2 }, content.title, TITLE_MM, ink);

  const totalWeight = Math.max(1e-6, content.columns.reduce((s, c) => s + c.weight, 0));
  const xs: number[] = [];
  let cx = x0;
  for (const c of content.columns) {
    xs.push(cx);
    cx += ((x1 - x0) * c.weight) / totalWeight;
  }
  const headerY = yTop - TITLE_H_MM - 1.2;
  content.columns.forEach((c, i) => {
    const right = c.right === true;
    const xHeader = right ? (xs[i + 1] ?? x1) - 1 - larguraTextoMm(c.label, HEAD_MM) : xs[i]! + 1;
    text({ x: xHeader, y: headerY }, c.label, HEAD_MM, HEAD_INK);
  });
  line(headerY - 2);
  let y = headerY - 2;
  if (content.rows.length === 0) {
    text({ x: x0 + 1.2, y: y - 3.2 }, t(lang, 'rn_sheet_empty'), BODY_MM, grey);
    return out;
  }
  let drawn = 0;
  for (const row of content.rows) {
    if (y - PAPER_TABLE_ROW_MM < yBottom + 1) {
      text({ x: x0 + 1.2, y: yBottom + 1.5 }, '…', BODY_MM, grey);
      break;
    }
    if (row.strong && drawn > 0) line(y - 0.5, ink);
    const baseline = y - 3.2;
    row.cells.forEach((cell, i) => {
      const c = content.columns[i];
      const x = xs[i] ?? x0;
      const size = row.strong ? BODY_MM + 0.1 : BODY_MM;
      const right = c?.right === true;
      const xCell = right ? (xs[i + 1] ?? x1) - 1 - larguraTextoMm(cell, size) : x + 1;
      text({ x: xCell, y: baseline }, cell, size, ink);
    });
    y -= PAPER_TABLE_ROW_MM;
    drawn++;
  }
  return out;
}
