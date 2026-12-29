import { pdfString } from './helvetica.ts';
import type { Lang } from '../i18n.ts';

/**
 * Escritor de PDF 1.4 sem dependências: catálogo, páginas, as fontes Helvetica e Symbol e um fluxo de conteúdo por página, com
 * tabela xref de offsets reais. Os textos do conteúdo já vêm em WinAnsi (um byte por caractere), então a montagem
 * usa só os códigos 0 a 255 e os offsets são comprimentos de string.
 */
export interface PdfPageSpec {
  widthPt: number;
  heightPt: number;
  content: string;
  /** Imagens da página, na ordem em que o conteúdo as cita (`/Im0`, `/Im1`, ...). */
  images?: PdfImageSpec[];
}

export interface PdfImageSpec {
  widthPx: number;
  heightPx: number;
  /** RGB de 8 bits por canal, sem compressão. */
  rgb: Uint8Array;
}


const pad10 = (n: number): string => String(n).padStart(10, '0');

function toBytes(s: string): Uint8Array {
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    // Um código acima de 255 não é um byte WinAnsi: nunca recortar para o byte baixo (virava outro glifo). Os textos
    // passam por `pdfString` (ASCII escapado) e as setas saem como vetor em `sheetsPdf`; aqui só resta o marcador seguro.
    out[i] = code <= 0xff ? code : 0x3f;
  }
  return out;
}

/** Bytes como texto de um byte por caractere (em blocos, para não estourar a pilha). */
function bytesToString(b: Uint8Array): string {
  let out = '';
  for (let i = 0; i < b.length; i += 8192) out += String.fromCharCode(...b.subarray(i, i + 8192));
  return out;
}

/** Tag BCP-47 de cada idioma, usada no catálogo `/Lang` do PDF. */
const BCP47: Record<Lang, string> = { pt: 'pt-BR', en: 'en-US', es: 'es-ES', de: 'de-DE', fr: 'fr-FR', it: 'it-IT', pl: 'pl-PL' };

/** Monta o documento: `pages` na ordem; `title` vai no dicionário de informações e `lang` no catálogo. */
export function buildPdf(pages: PdfPageSpec[], title = 'Hestia', lang: Lang = 'pt'): Uint8Array {
  const objects: string[] = [];
  // 1 catálogo, 2 páginas, 3 fonte, 4 informações; página i = 5 + 2i, fluxo = 6 + 2i.
  const kids = pages.map((_, i) => `${5 + 2 * i} 0 R`).join(' ');
  objects[1] = `<< /Type /Catalog /Pages 2 0 R /Lang (${BCP47[lang]}) >>`;
  objects[2] = `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>';
  // A fonte de símbolos (letras gregas) é o último objeto, depois das imagens.
  const imagens = pages.reduce((n, pg) => n + (pg.images?.length ?? 0), 0);
  const simbolo = 5 + 2 * pages.length + imagens;
  objects[simbolo] = '<< /Type /Font /Subtype /Type1 /BaseFont /Symbol >>';
  // Negrito só entra quando alguma página usa, depois de tudo: quem não usa sai byte a byte como antes.
  const negrito = pages.some((pg) => pg.content.includes('/F3 ')) ? simbolo + 1 : 0;
  if (negrito) objects[negrito] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>';
  const fontes = `/F1 3 0 R /F2 ${simbolo} 0 R` + (negrito ? ` /F3 ${negrito} 0 R` : '');
  objects[4] = `<< /Title ${pdfString(title)} /Producer (Hestia) >>`;
  // Imagens ficam depois de todas as páginas: ids 5 + 2 × páginas em diante.
  let nextImageId = 5 + 2 * pages.length;
  pages.forEach((pg, i) => {
    const pageId = 5 + 2 * i;
    const streamId = 6 + 2 * i;
    const refs = (pg.images ?? []).map((im, k) => {
      const id = nextImageId++;
      const data = bytesToString(im.rgb);
      objects[id] = `<< /Type /XObject /Subtype /Image /Width ${im.widthPx} /Height ${im.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${data.length} >>\nstream\n${data}\nendstream`;
      return `/Im${k} ${id} 0 R`;
    });
    const xobjects = refs.length ? ` /XObject << ${refs.join(' ')} >>` : '';
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(pg.widthPt)} ${num(pg.heightPt)}] /Resources << /Font << ${fontes} >>${xobjects} >> /Contents ${streamId} 0 R >>`;
    objects[streamId] = `<< /Length ${pg.content.length} >>\nstream\n${pg.content}\nendstream`;
  });
  const size = objects.length;
  let body = '%PDF-1.4\n%âãÏÓ\n';
  const offsets: number[] = [];
  for (let id = 1; id < size; id++) {
    offsets[id] = body.length;
    body += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xref = body.length;
  body += `xref\n0 ${size}\n0000000000 65535 f \n`;
  for (let id = 1; id < size; id++) body += `${pad10(offsets[id]!)} 00000 n \n`;
  body += `trailer\n<< /Size ${size} /Root 1 0 R /Info 4 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return toBytes(body);
}

/** Número com até três casas, sem "-0" e sem notação científica. */
export function num(n: number): string {
  const v = Math.abs(n) < 5e-4 ? 0 : n;
  // units-ok: coordenada do PDF (formato de máquina)
  return v.toFixed(3);
}

