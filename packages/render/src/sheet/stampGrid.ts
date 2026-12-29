import { gridCellBox, gridCells, gridLines, ownerMatrix, textWidthMm, type StampGridCell, type StampGridEl, type StampTextAlign, GRID_CELL_SIZE_MM } from '@hestia/model';
import { logoCell, revisionsCell, signatureLine, type CellRevisions } from './stampSpecial.ts';

/**
 * Desenho do quadro do carimbo. O texto é medido pelas larguras da fonte do PDF para caber sempre dentro da célula:
 * quebra em linhas, reduz a letra e, só no fim, parte palavras; nada é cortado nem vaza.
 */
const LINE_STEP = 1.15;
/** Rótulos em cinza escuro: separam do valor e continuam nítidos em preto e branco. */
const LABEL_INK = '#4a4f57';
const labelSizeOf = (sizeMm: number): number => Math.min(2.2, sizeMm * 0.85);
/** Larguras (milésimos do corpo) dos caracteres 32 a 126 da fonte padrão do PDF. */
const WIDTHS = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556,
  1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556,
  333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584,
];

/** Largura de um texto em "corpos" (multiplicar pelo tamanho em mm). */
export function textUnits(text: string, bold = false): number {
  if (bold) return textWidthMm(text, 1, true);
  let sum = 0;
  for (const ch of text.normalize('NFD').replace(/\p{M}/gu, '')) sum += WIDTHS[ch.charCodeAt(0) - 32] ?? 1000;
  return sum / 1000;
}

/** Quebra por palavras (e linhas do próprio texto); `split` permite partir palavra maior que a linha. */
function breakByWidth(content: string, max: number, split: boolean, bold: boolean): string[] | null {
  // Folga para quem abre o desenho com outra fonte (CAD, leitor sem a fonte padrão): nunca menos que a média por letra.
  const units = (t: string): number => Math.max(textUnits(t, bold), t.length * (t === t.toUpperCase() && t !== t.toLowerCase() ? 0.62 : 0.52));
  const lines: string[] = [];
  for (const paragraph of content.split(/\r?\n/)) {
    let cur = '';
    for (let word of paragraph.split(/\s+/).filter(Boolean)) {
      const joined = cur ? `${cur} ${word}` : word;
      if (units(joined) <= max) {
        cur = joined;
        continue;
      }
      if (cur) lines.push(cur);
      while (units(word) > max) {
        if (!split) return null;
        let n = word.length - 1;
        while (n > 1 && units(word.slice(0, n)) > max) n--;
        if (n >= word.length || units(word.slice(0, n)) > max) return null;
        lines.push(word.slice(0, n));
        word = word.slice(n);
      }
      cur = word;
    }
    if (cur) lines.push(cur);
  }
  return lines;
}

const blockHeight = (n: number, size: number): number => size * (1 + (n - 1) * LINE_STEP);

/** Linhas e letra para o texto inteiro caber em `w` × `h` mm. */
export function fitCellText(content: string, sizeMm: number, w: number, h: number, bold = false): { lines: string[]; sizeMm: number } {
  if (w <= 0 || h <= 0) return { lines: [], sizeMm };
  const tryAt = (size: number, split: boolean): string[] | null => {
    const lines = breakByWidth(content, w / size, split, bold);
    return lines && blockHeight(lines.length, size) <= h + 1e-6 ? lines : null;
  };
  // Primeiro sem partir palavras; abaixo de 1,2 mm vale partir; muito apertado, segue reduzindo.
  for (let size = sizeMm; size >= 1.2; size *= 0.94) {
    const lines = tryAt(size, false);
    if (lines) return { lines, sizeMm: size };
  }
  for (let size = Math.min(sizeMm, 1.2); size > 0.05; size *= 0.9) {
    const lines = tryAt(size, true);
    if (lines) return { lines, sizeMm: size };
  }
  return { lines: [], sizeMm };
}

export interface CellText {
  text: string;
  x: number;
  y: number;
  sizeMm: number;
  center: boolean;
  bold?: boolean;
  color?: string;
}

/** Conteúdo já resolvido de uma célula. */
export interface CellContent {
  label: string;
  value: string;
  /** Linha menor, sem negrito, logo abaixo do valor (registro sob o nome). */
  sub?: string;
  /** Célula de logotipo: a imagem, o nome do escritório ou o aviso da prévia. */
  logo?: { src?: string; name: string; hint: string };
  /** Célula de revisões: cabeçalho e linhas. */
  revisions?: CellRevisions;
}

/** Textos de uma célula na caixa de papel `b` (y para cima). `bold` vale para o valor, nunca para o rótulo. */
export function layoutCell(b: { x: number; y: number; w: number; h: number }, content: CellContent, sizeMm: number, align: StampTextAlign, style: { bold?: boolean; color?: string } = {}): CellText[] {
  const padX = Math.min(1.8, b.w * 0.06);
  // Folga até as linhas de cima e de baixo (cerca de 1 mm impresso).
  const padY = Math.min(1.1, b.h * 0.14);
  const w = b.w - padX * 2;
  let top = b.y + b.h - padY;
  const bottom = b.y + padY;
  const out: CellText[] = [];
  const place = (lines: string[], size: number, first: number, bold: boolean, color = style.color): void => {
    lines.forEach((text, i) => {
      const width = textUnits(text, bold) * size;
      const x = align === 'center' ? b.x + b.w / 2 : align === 'right' ? b.x + b.w - padX - width : b.x + padX;
      out.push({ text, x, y: first - i * size * LINE_STEP, sizeMm: size, center: align === 'center', ...(bold ? { bold } : {}), ...(color ? { color } : {}) });
    });
  };
  let { label, value } = content;
  if (label && value) {
    const labelSize = labelSizeOf(sizeMm);
    // Célula baixa: rótulo e valor na mesma linha.
    if (top - bottom < labelSize + sizeMm * 1.1) {
      value = `${label}: ${value}`;
      label = '';
    }
  }
  if (label) {
    const fit = fitCellText(label, labelSizeOf(sizeMm), w, value ? (top - bottom) * 0.45 : top - bottom);
    place(fit.lines, fit.sizeMm, top - fit.sizeMm * 0.8, false, style.color ?? LABEL_INK);
    if (fit.lines.length > 0) top -= blockHeight(fit.lines.length, fit.sizeMm) + fit.sizeMm * 0.3;
  }
  const subSize = Math.min(2.2, sizeMm * 0.85);
  const sub = content.sub ? fitCellText(content.sub, subSize, w, Math.max(0, (top - bottom) * (value ? 0.4 : 1))) : null;
  const subH = sub && sub.lines.length > 0 ? blockHeight(sub.lines.length, sub.sizeMm) + sub.sizeMm * 0.3 : 0;
  if (value || subH > 0) {
    const bold = style.bold === true;
    let fit = value ? fitCellText(value, sizeMm, w, top - bottom - subH, bold) : { lines: [], sizeMm };
    // Valor curto que só não coube por pouco: reduz a letra em vez de quebrar.
    if (fit.lines.length > 1) {
      const one = fitCellText(value, sizeMm, w, sizeMm * 1.1, bold);
      if (one.lines.length === 1 && one.sizeMm >= Math.max(1.8, sizeMm * 0.85)) fit = one;
    }
    const valueH = fit.lines.length > 0 ? blockHeight(fit.lines.length, fit.sizeMm) : 0;
    const head = (top + bottom) / 2 + (valueH + subH) / 2;
    place(fit.lines, fit.sizeMm, head - fit.sizeMm * 0.8, bold);
    if (sub) place(sub.lines, sub.sizeMm, head - valueH - (valueH > 0 ? sub.sizeMm * 0.3 : 0) - sub.sizeMm * 0.8, false);
  }
  return out;
}

export interface GridDrawing {
  segments: [number, number, number, number][];
  texts: CellText[];
  /** Fundos de célula e traços finos próprios (assinatura, revisões), em mm de papel. */
  fills: { x: number; y: number; w: number; h: number; color: string }[];
  rules: { x1: number; y1: number; x2: number; y2: number; widthMm: number; color?: string }[];
  images: { src: string; box: { x: number; y: number; w: number; h: number } }[];
}

/** Linhas e textos do quadro em mm de papel; `X`/`Y` levam as coordenadas do bloco para o papel. */
export function gridDrawing(g: StampGridEl, X: (v: number) => number, Y: (v: number) => number, resolve: (cell: StampGridCell) => CellContent): GridDrawing {
  const lines = gridLines(g);
  const segments: [number, number, number, number][] = [];
  if (g.widthMm > 0) {
    const { xs, ys } = lines;
    const owner = ownerMatrix(g);
    const x0 = X(xs[0]!);
    const x1 = X(xs[xs.length - 1]!);
    const y0 = Y(ys[ys.length - 1]!);
    const y1 = Y(ys[0]!);
    segments.push([x0, y0, x1, y0], [x1, y0, x1, y1], [x1, y1, x0, y1], [x0, y1, x0, y0]);
    /** Trechos visíveis de uma divisória: some onde a mesma célula está dos dois lados. */
    const runs = (count: number, joined: (i: number) => boolean, emit: (from: number, to: number) => void): void => {
      let from = -1;
      for (let i = 0; i <= count; i++) {
        const visible = i < count && !joined(i);
        if (visible && from < 0) from = i;
        if (!visible && from >= 0) {
          emit(from, i);
          from = -1;
        }
      }
    };
    for (let c = 1; c < g.cols.length; c++) {
      runs(g.rows.length, (r) => owner[r]![c - 1] !== undefined && owner[r]![c - 1] === owner[r]![c], (a, b) => segments.push([X(xs[c]!), Y(ys[b]!), X(xs[c]!), Y(ys[a]!)]));
    }
    for (let r = 1; r < g.rows.length; r++) {
      runs(g.cols.length, (c) => owner[r - 1]![c] !== undefined && owner[r - 1]![c] === owner[r]![c], (a, b) => segments.push([X(xs[a]!), Y(ys[r]!), X(xs[b]!), Y(ys[r]!)]));
    }
  }
  const out: GridDrawing = { segments, texts: [], fills: [], rules: [], images: [] };
  for (const cell of gridCells(g)) {
    const content = resolve(cell);
    const b = gridCellBox(lines, cell);
    let paper = { x: X(b.x), y: Y(b.y), w: X(b.x + b.w) - X(b.x), h: Y(b.y + b.h) - Y(b.y) };
    if (cell.fill) out.fills.push({ ...paper, color: cell.fill });
    if (content.revisions) {
      revisionsCell(out, paper, content.revisions, cell, g.widthMm);
      continue;
    }
    if (content.logo) {
      logoCell(out, paper, content.logo, cell);
      continue;
    }
    if (cell.special === 'signature') paper = signatureLine(out, paper, cell);
    if (!content.label && !content.value && !content.sub) continue;
    out.texts.push(...layoutCell(paper, content, cell.sizeMm ?? GRID_CELL_SIZE_MM, cell.align ?? 'left', cell));
  }
  return out;
}
