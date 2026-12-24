import type { Lang } from '../i18n.ts';
import type { PdfSheet } from './types.ts';
/**
 * PDF vetorial com uma página por prancha (decisão 0022). Tamanho da página = folha em pontos; traços em pt
 * (mm × 72/25,4); textos em Helvetica; cada grupo com recorte fica dentro da caixa da vista.
 */
export declare function exportSheetsPdf(sheets: PdfSheet[], title?: string, lang?: Lang): Uint8Array;
