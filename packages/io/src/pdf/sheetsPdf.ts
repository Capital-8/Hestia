import { buildPdf, num } from './pdfWriter.ts';
import { pdfString, textWidthMm } from './helvetica.ts';
import type { Lang } from '../i18n.ts';
import type { PdfFill, PdfGroup, PdfImage, PdfPath, PdfPoint, PdfSheet, PdfText } from './types.ts';
import type { PdfImageSpec } from './pdfWriter.ts';

/** Milímetros para pontos tipográficos (1 pt = 25,4 / 72 mm). */
const PT_PER_MM = 72 / 25.4;
const toPt = (mm: number): string => num(mm * PT_PER_MM);

/** Cor #rrggbb como operandos de 0 a 1 (`rgb` ou `RGB` no operador). */
function rgbOperands(hex: string): string {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  const c = (v: number): string => num(v / 255);
  return `${c((n >> 16) & 255)} ${c((n >> 8) & 255)} ${c(n & 255)}`;
}

const pathOps = (pts: PdfPoint[]): string => {
  if (pts.length === 0) return '';
  const [first, ...rest] = pts;
  return `${toPt(first!.x)} ${toPt(first!.y)} m ` + rest.map((q) => `${toPt(q.x)} ${toPt(q.y)} l`).join(' ');
};

function fillOps(f: PdfFill): string {
  const rings = f.polygons.flatMap((poly) => poly.map((ring) => `${pathOps(ring)} h`).filter((r) => r.length > 2));
  if (rings.length === 0) return '';
  // Regra par-ímpar: anéis externos e furos de um polígono ficam certos sem olhar a orientação.
  return `${rgbOperands(f.color)} rg ${rings.join(' ')} f*`;
}

function strokeOps(s: PdfPath): string {
  if (s.pts.length < 2) return '';
  const dash = s.dashMm ? `[${toPt(s.dashMm[0])} ${toPt(s.dashMm[1])}] 0 d` : '[] 0 d';
  return `${rgbOperands(s.color)} RG ${toPt(s.widthMm)} w ${dash} ${pathOps(s.pts)}${s.closed ? ' h' : ''} S`;
}

/** `π` não existe na codificação da fonte de texto: o trecho sai na fonte de símbolos, no mesmo corpo. */
function showText(text: string, size: string, font: string): string {
  return text
    .split('π')
    .map((parte) => (parte === '' ? '' : `${pdfString(parte)} Tj`))
    .join(` /F2 ${size} Tf (p) Tj ${font} ${size} Tf `)
    .trim();
}

/** Setas (U+2190..U+2199) desenhadas como traço vetorial no próprio texto: o WinAnsi não tem o glifo. */
const SETAS: Record<string, readonly [number, number]> = {
  '→': [1, 0], '↗': [Math.SQRT1_2, Math.SQRT1_2], '↑': [0, 1], '↖': [-Math.SQRT1_2, Math.SQRT1_2],
  '←': [-1, 0], '↙': [-Math.SQRT1_2, -Math.SQRT1_2], '↓': [0, -1], '↘': [Math.SQRT1_2, -Math.SQRT1_2],
};
const ehSeta = (ch: string): boolean => Object.prototype.hasOwnProperty.call(SETAS, ch);

/** Seta em mm de papel na origem do caractere (já girada com o texto), preservando acentos e o avanço. */
function setaOps(ch: string, x: number, y: number, cos: number, sin: number, sizeMm: number, color: string): string {
  const dir = SETAS[ch]!;
  const av = textWidthMm(ch, sizeMm);
  const cx = av / 2;
  const cy = sizeMm * 0.33;
  const comp = Math.min(av * 0.78, sizeMm * 0.66);
  const cab = comp * 0.42;
  const [ux, uy] = dir;
  const px = -uy;
  const py = ux;
  const para = (lx: number, ly: number): { x: number; y: number } => ({
    x: x + lx * cos - ly * sin,
    y: y + lx * sin + ly * cos,
  });
  const a = para(cx - (ux * comp) / 2, cy - (uy * comp) / 2);
  const b = para(cx + (ux * comp) / 2, cy + (uy * comp) / 2);
  const h1 = para(cx + (ux * comp) / 2 - ux * cab + (px * cab) / 2, cy + (uy * comp) / 2 - uy * cab + (py * cab) / 2);
  const h2 = para(cx + (ux * comp) / 2 - ux * cab - (px * cab) / 2, cy + (uy * comp) / 2 - uy * cab - (py * cab) / 2);
  const p = (q: { x: number; y: number }): string => `${toPt(q.x)} ${toPt(q.y)}`;
  return `q ${rgbOperands(color)} RG ${toPt(Math.max(0.15, sizeMm * 0.09))} w 1 J 1 j ${p(a)} m ${p(b)} l ${p(b)} m ${p(h1)} l ${p(h2)} m S Q`;
}

function textOps(t: PdfText): string {
  if (t.text === '') return '';
  // F1 é a fonte normal; F3, a negrito (F2 é a de símbolos).
  const font = t.bold ? '/F3' : '/F1';
  const width = (s: string): number => textWidthMm(s, t.sizeMm, t.bold);
  const lines = t.text.split('\n');
  if (lines.length > 1) {
    const lineH = t.sizeMm * 1.15;
    return lines.filter((l) => l !== '').map((line, i) => textOps({ ...t, text: line, at: { x: t.at.x, y: t.at.y - i * lineH } })).join('\n');
  }
  const theta = (t.rotation * Math.PI) / 180;
  const cos = Math.cos(theta);
  const sin = Math.sin(theta);
  // Centralizado: recua meia largura ao longo da direção do texto.
  const half = t.center ? width(t.text) / 2 : 0;
  const x = t.at.x - half * cos;
  const y = t.at.y - half * sin;
  if (![...t.text].some(ehSeta)) {
    return `BT ${font} ${toPt(t.sizeMm)} Tf ${rgbOperands(t.color)} rg ${num(cos)} ${num(sin)} ${num(-sin)} ${num(cos)} ${toPt(x)} ${toPt(y)} Tm ${showText(t.text, toPt(t.sizeMm), font)} ET`;
  }
  const saida: string[] = [];
  let pen = 0;
  let run = '';
  let runStart = 0;
  const flush = (): void => {
    if (run === '') return;
    const rx = x + runStart * cos;
    const ry = y + runStart * sin;
    saida.push(`BT ${font} ${toPt(t.sizeMm)} Tf ${rgbOperands(t.color)} rg ${num(cos)} ${num(sin)} ${num(-sin)} ${num(cos)} ${toPt(rx)} ${toPt(ry)} Tm ${showText(run, toPt(t.sizeMm), font)} ET`);
    run = '';
  };
  for (const ch of t.text) {
    if (ehSeta(ch)) {
      flush();
      saida.push(setaOps(ch, x + pen * cos, y + pen * sin, cos, sin, t.sizeMm, t.color));
      pen += width(ch);
    } else {
      if (run === '') runStart = pen;
      run += ch;
      pen += width(ch);
    }
  }
  flush();
  return saida.join(' ');
}

/** Imagem na página: matriz que leva o quadrado unitário à caixa em mm de papel; `name` é o recurso da página. */
function imageOps(im: PdfImage, index: number): string {
  return `q ${toPt(im.w)} 0 0 ${toPt(im.h)} ${toPt(im.at.x)} ${toPt(im.at.y)} cm /Im${index} Do Q`;
}

function groupOps(g: PdfGroup, addImage: (im: PdfImage) => number): string {
  const out: string[] = ['q'];
  if (g.clip) out.push(`${toPt(g.clip.x)} ${toPt(g.clip.y)} ${toPt(g.clip.w)} ${toPt(g.clip.h)} re W n`);
  const aposHachura = (f: PdfFill): boolean => (f.role ?? '').startsWith('armadura:');
  for (const f of g.fills) if (!aposHachura(f)) out.push(fillOps(f));
  for (const im of g.images ?? []) if (im.pixels) out.push(imageOps(im, addImage(im)));
  const hatches = g.paths.filter((s) => s.role === 'hatch');
  for (const s of hatches) out.push(strokeOps(s));
  for (const f of g.fills) if (aposHachura(f)) out.push(fillOps(f));
  for (const s of g.paths) if (s.role !== 'hatch') out.push(strokeOps(s));
  for (const t of g.texts) out.push(textOps(t));
  out.push('Q');
  return out.filter((s) => s.length > 0).join('\n');
}

/**
 * PDF vetorial com uma página por prancha (decisão 0022). Tamanho da página = folha em pontos; traços em pt
 * (mm × 72/25,4); textos em Helvetica; cada grupo com recorte fica dentro da caixa da vista.
 */
export function exportSheetsPdf(sheets: PdfSheet[], title = 'Hestia', lang: Lang = 'pt'): Uint8Array {
  const pages = sheets.map((s) => {
    const images: PdfImageSpec[] = [];
    const addImage = (im: PdfImage): number => images.push({ widthPx: im.pixels!.w, heightPx: im.pixels!.h, rgb: im.pixels!.rgb }) - 1;
    const content = s.groups.map((g) => groupOps(g, addImage)).join('\n');
    return { widthPt: s.widthMm * PT_PER_MM, heightPt: s.heightMm * PT_PER_MM, content, images };
  });
  return buildPdf(pages, title, lang);
}
