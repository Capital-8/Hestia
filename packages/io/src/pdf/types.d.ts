/**
 * Lista de desenho de uma prancha para o PDF (decisão 0022), em mm de papel com origem no canto inferior esquerdo e y
 * para cima. Mesma forma que a composição do render produz (`SheetDrawList`); o io não depende do render.
 */
export interface PdfPoint {
    x: number;
    y: number;
}
export interface PdfRect {
    x: number;
    y: number;
    w: number;
    h: number;
}
/** Anéis de cada polígono, polígonos de um multipolígono (anel externo primeiro, furos depois). */
export type PdfPolygons = PdfPoint[][][];
export interface PdfFill {
    polygons: PdfPolygons;
    /** Cor #rrggbb, já opaca. */
    color: string;
    /** Papel na composição (ex.: `armadura:dot` sai depois das hachuras). */
    role?: string;
}
export interface PdfPath {
    pts: PdfPoint[];
    closed: boolean;
    widthMm: number;
    color: string;
    dashMm?: [number, number];
    /** Papel na composição (ex.: `hatch` é desenhado antes dos pontos de armadura). */
    role?: string;
}
export interface PdfText {
    at: PdfPoint;
    text: string;
    sizeMm: number;
    /** Graus, anti-horário. */
    rotation: number;
    center: boolean;
    color: string;
}
/**
 * Imagem na prancha: caixa em mm de papel. `src` identifica a imagem (a mesma da lista de desenho); `pixels` traz o RGB
 * decodificado (8 bits por canal, linha a linha, de cima para baixo). Sem `pixels` a imagem não entra no PDF.
 */
export interface PdfImage {
    at: PdfPoint;
    w: number;
    h: number;
    src: string;
    pixels?: {
        w: number;
        h: number;
        rgb: Uint8Array;
    };
}
export interface PdfGroup {
    clip: PdfRect | null;
    fills: PdfFill[];
    paths: PdfPath[];
    texts: PdfText[];
    images?: PdfImage[];
}
export interface PdfSheet {
    widthMm: number;
    heightMm: number;
    groups: PdfGroup[];
}
