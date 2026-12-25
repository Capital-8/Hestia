import { projectSheets, resolveStampTemplate, type Project } from '@hestia/model';
import type { SheetDrawList } from '@hestia/render';
import type { PdfSheet } from '@hestia/io';

/**
 * Imagens da prancha no PDF. O navegador só decodifica imagem de forma assíncrona, então o PDF (síncrono) usa as
 * imagens já decodificadas: `prepareSheetImages` as prepara antes de exportar e `pdfSheetOf` converte a lista de
 * desenho. Uma imagem que não estiver pronta (ou não decodificar) fica fora do PDF, sem derrubar a exportação.
 */
export interface DecodedImage {
  pixelsW: number;
  pixelsH: number;
  /** RGB de 8 bits, composto sobre o branco do papel. */
  rgb: Uint8Array;
}

const decoded = new Map<string, DecodedImage>();
const DECODED_MAX = 32;

function guardarDecodificada(src: string, img: DecodedImage): void {
  if (decoded.has(src)) {
    decoded.delete(src);
  } else if (decoded.size >= DECODED_MAX) {
    const primeira = decoded.keys().next().value;
    if (primeira !== undefined) decoded.delete(primeira);
  }
  decoded.set(src, img);
}
/** Maior lado, em pixels, de uma imagem no PDF (mantém o arquivo leve). */
export const PDF_IMAGE_MAX_PX = 1024;

/** Registra uma imagem já decodificada (usado pelo preparo e pelos testes). */
export const registerDecodedImage = (src: string, img: DecodedImage): void => guardarDecodificada(src, img);
export const clearDecodedImages = (): void => decoded.clear();

/** Todas as imagens que as pranchas do projeto desenham (logotipos de carimbo e imagens livres). */
export function sheetImageSources(p: Project): string[] {
  const out = new Set<string>();
  if (p.titleData?.logo) out.add(p.titleData.logo);
  for (const s of projectSheets(p)) {
    if (s.logo) out.add(s.logo);
    for (const e of resolveStampTemplate(p, s).elements) if (e.kind === 'logo' && e.src) out.add(e.src);
    for (const v of s.viewports) if (v.view.kind === 'freeImage') out.add(v.view.src);
  }
  return [...out];
}

async function decodeInBrowser(src: string): Promise<DecodedImage> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const k = Math.min(1, PDF_IMAGE_MAX_PX / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.max(1, Math.round(img.naturalWidth * k));
  const h = Math.max(1, Math.round(img.naturalHeight * k));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const px = ctx.getImageData(0, 0, w, h).data;
  const rgb = new Uint8Array(w * h * 3);
  for (let i = 0, j = 0; i < px.length; i += 4, j += 3) {
    rgb[j] = px[i]!;
    rgb[j + 1] = px[i + 1]!;
    rgb[j + 2] = px[i + 2]!;
  }
  return { pixelsW: w, pixelsH: h, rgb };
}

/** Decodifica as imagens das pranchas que ainda não estão prontas. Falha de uma imagem não impede as outras. */
export async function prepareSheetImages(p: Project, decode: (src: string) => Promise<DecodedImage> = decodeInBrowser): Promise<void> {
  for (const src of sheetImageSources(p)) {
    if (decoded.has(src)) continue;
    try {
      guardarDecodificada(src, await decode(src));
    } catch {
      // Imagem ilegível: fica de fora do PDF.
    }
  }
}

/** Lista de desenho da prancha na forma que o PDF recebe (imagens como pixels). */
export function pdfSheetOf(list: SheetDrawList): PdfSheet {
  return {
    widthMm: list.widthMm,
    heightMm: list.heightMm,
    groups: list.groups.map((g) => {
      const images = (g.images ?? []).flatMap((im) => {
        const d = decoded.get(im.src);
        return d ? [{ at: im.at, w: im.w, h: im.h, src: im.src, pixels: { w: d.pixelsW, h: d.pixelsH, rgb: d.rgb } }] : [];
      });
      return { clip: g.clip, fills: g.fills, paths: g.paths, texts: g.texts, ...(images.length ? { images } : {}) };
    }),
  };
}

/** Lê um arquivo de imagem do usuário e devolve um data URL PNG reduzido (maior lado `maxPx`). */
export async function readImageFile(file: File, maxPx = 800): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, maxPx / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas');
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}
