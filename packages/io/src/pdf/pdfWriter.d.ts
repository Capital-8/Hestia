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
/** Monta o documento: `pages` na ordem; `title` vai no dicionário de informações e `lang` no catálogo. */
export declare function buildPdf(pages: PdfPageSpec[], title?: string, lang?: Lang): Uint8Array;
/** Número com até três casas, sem "-0" e sem notação científica. */
export declare function num(n: number): string;
