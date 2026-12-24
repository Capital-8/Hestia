import type { SheetViewport } from '@hestia/model';
import { t, type Lang } from '../i18n.ts';
import { ESTILO_DESENHO_DETALHAMENTO, larguraTextoMm as larguraTextoEstilo } from '../detalhamento/estilo.ts';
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
  /** Quadro de obra (ferros, resumo): texto maior, linhas entre linhas e colunas e faixa nas linhas de grupo. */
  grade?: boolean;
  /** Notas abaixo do quadro (volume de concreto, área de fôrma), no mesmo estilo das tabelas do detalhamento. */
  notes?: string[];
}

const INK = '#16181c';
const GREY = '#8a929c';
/** Texto do cabeçalho: escuro o bastante para ler impresso (o cinza claro fica só nas linhas). */
const HEAD_INK = '#3a414a';
const TITLE_MM = 3.2;
const HEAD_MM = 2.3;
const BODY_MM = 2.3;
/** Texto das células nos quadros com grade. */
const BODY_GRADE_MM = 2.8;
const GRID_MM = 0.09;
const GROUP_FILL = '#e6e9ed';
const LINE_MM = 0.15;
const BORDER_MM = 0.25;
const PAD_MM = 3;
const TITLE_H_MM = 10;
const HEAD_H_MM = 6;
export const PAPER_TABLE_ROW_MM = 4.6;

/** Largura aproximada do texto em mm (médias do tipo sans-serif usado no papel), para alinhar à direita. */
export function larguraTextoMm(texto: string, sizeMm: number): number {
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
export function paperTableHeightMm(rows: number, notes = 0): number {
  return TITLE_H_MM + HEAD_H_MM + Math.max(1, rows) * PAPER_TABLE_ROW_MM + PAD_MM * 2 + 2 + Math.max(0, notes) * 3.6;
}

/**
 * Quadros de obra (grade): mesma linguagem visual das tabelas do detalhamento (`desenharGrade`), com grade completa,
 * texto do corpo 3,4 mm, título 5,6 mm, linhas de 0,18 mm e sem moldura dupla. As notas (volume e fôrma) ficam abaixo
 * do quadro, como nas tabelas dos elementos.
 */
function gradeTablePartsOf(vp: Pick<SheetViewport, 'at' | 'size'>, content: PaperTableContent, lang: Lang): ViewportParts {
  const out = emptyParts();
  const E = ESTILO_DESENHO_DETALHAMENTO;
  const ink = INK;
  const titleH = 7;
  const headH = 5.6;
  const rowH = 4.6;
  const pad = 1.6;
  const x0 = vp.at.x + pad;
  const x1 = vp.at.x + vp.size.w - pad;
  const yTop = vp.at.y + vp.size.h - pad;
  const fontTitle = E.texto.tituloMm * 0.8;
  const fontBody = E.texto.corpoMm;
  const fontNote = E.texto.notaMm;
  const lineMm = E.linhaMm.tabela;
  const text = (x: number, y: number, value: string, sizeMm: number, center = false, color = ink): void => {
    out.texts.push({ at: { x, y }, text: value, sizeMm, rotation: 0, center, color });
  };
  // Largura das colunas: comporta o maior texto de cada uma e distribui a sobra pelo peso.
  const req = content.columns.map((c, i) => {
    let w = larguraTextoEstilo(c.label, fontBody);
    for (const r of content.rows) w = Math.max(w, larguraTextoEstilo(r.cells[i] ?? '', fontBody));
    return w + 4.4;
  });
  const totalReq = req.reduce((s, w) => s + w, 0);
  const totalW = x1 - x0;
  const weights = content.columns.reduce((s, c) => s + c.weight, 0) || 1;
  const widths = totalReq <= totalW
    ? req.map((w, i) => w + ((totalW - totalReq) * content.columns[i]!.weight) / weights)
    : req.map((w) => (w / totalReq) * totalW);
  const xs = [x0];
  for (const w of widths) xs.push(xs[xs.length - 1]! + w);
  const rows = content.rows;
  const yAfterTitle = yTop - titleH;
  const yAfterHead = yAfterTitle - headH;
  const yBottom = yAfterHead - Math.max(1, rows.length) * rowH;
  const gridBottom = rows.length === 0 ? yAfterHead : yBottom;
  // Linhas horizontais e verticais da grade (mesma espessura em toda a tabela).
  for (const y of [yTop, yAfterTitle, yAfterHead, ...rows.map((_, i) => yAfterHead - (i + 1) * rowH)]) {
    out.paths.push({ pts: [{ x: x0, y }, { x: x1, y }], closed: false, widthMm: lineMm, color: ink });
  }
  // O título ocupa uma célula única: as linhas internas de coluna começam abaixo da faixa do título.
  for (const [i, x] of xs.entries()) {
    const yInicio = i === 0 || i === xs.length - 1 ? yTop : yAfterTitle;
    out.paths.push({ pts: [{ x, y: yInicio }, { x, y: gridBottom }], closed: false, widthMm: lineMm, color: ink });
  }
  // Título na faixa superior.
  text(x0 + 1.4, yTop - titleH / 2 - fontTitle * 0.35, content.title, fontTitle);
  // Cabeçalho.
  const yHeadBase = yAfterTitle - headH / 2 - fontBody * 0.35;
  content.columns.forEach((c, i) => {
    const cx = (xs[i]! + xs[i + 1]!) / 2;
    if (c.right) text(xs[i + 1]! - 1.4 - larguraTextoEstilo(c.label, fontBody), yHeadBase, c.label, fontBody);
    else text(cx, yHeadBase, c.label, fontBody, true);
  });
  if (rows.length === 0) {
    text(x0 + 1.4, yAfterHead - rowH / 2 - fontBody * 0.35, t(lang, 'rn_sheet_empty'), fontBody);
  }
  rows.forEach((row, r) => {
    const yc = yAfterHead - (r + 0.5) * rowH - fontBody * 0.35;
    row.cells.forEach((cell, i) => {
      const c = content.columns[i];
      if (!c || cell === '') return;
      if (c.right) text(xs[i + 1]! - 1.4 - larguraTextoEstilo(cell, fontBody), yc, cell, fontBody);
      else text((xs[i]! + xs[i + 1]!) / 2, yc, cell, fontBody, true);
    });
  });
  // Notas abaixo do quadro.
  let yn = gridBottom - 1.6;
  for (const note of content.notes ?? []) {
    text(x0 + 1.2, yn - fontNote * 0.85, note, fontNote);
    yn -= 3.6;
  }
  return out;
}

/** Desenha a tabela dentro da caixa da vista, em mm de papel (independe da escala). */
export function paperTablePartsOf(vp: Pick<SheetViewport, 'at' | 'size'>, content: PaperTableContent, lang: Lang = 'pt'): ViewportParts {
  if (content.grade) return gradeTablePartsOf(vp, content, lang);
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
  const line = (y: number, color = grey, widthMm = LINE_MM): void => {
    out.paths.push({ pts: [{ x: x0, y }, { x: x1, y }], closed: false, widthMm, color });
  };
  out.paths.push({ pts: [{ x: x0, y: yBottom }, { x: x1, y: yBottom }, { x: x1, y: yTop }, { x: x0, y: yTop }], closed: true, widthMm: BORDER_MM, color: ink });
  text({ x: x0 + 1.2, y: yTop - 3.2 }, content.title, TITLE_MM, ink);

  const corpo = content.grade ? BODY_GRADE_MM : BODY_MM;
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
  const topoDasLinhas = headerY - 2;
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
    // linha de grupo (só o nome da peça): faixa de fundo para achar a peça na tabela
    if (content.grade && row.strong && row.cells.slice(1).every((c) => c === '')) {
      const base = y - PAPER_TABLE_ROW_MM + 0.4;
      out.fills.push({ polygons: [[[{ x: x0, y: base }, { x: x1, y: base }, { x: x1, y: y - 0.5 }, { x: x0, y: y - 0.5 }]]], color: GROUP_FILL });
    }
    if (content.grade && !row.strong) line(y - PAPER_TABLE_ROW_MM + 0.4, grey, GRID_MM);
    row.cells.forEach((cell, i) => {
      const c = content.columns[i];
      const x = xs[i] ?? x0;
      const size = row.strong ? corpo + 0.1 : corpo;
      const right = c?.right === true;
      const xCell = right ? (xs[i + 1] ?? x1) - 1 - larguraTextoMm(cell, size) : x + 1;
      text({ x: xCell, y: baseline }, cell, size, ink);
    });
    y -= PAPER_TABLE_ROW_MM;
    drawn++;
  }
  if (content.grade) {
    for (const x of xs.slice(1)) out.paths.push({ pts: [{ x, y: y + 0.4 }, { x, y: topoDasLinhas + HEAD_H_MM }], closed: false, widthMm: GRID_MM, color: grey });
  }
  return out;
}
