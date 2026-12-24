import { type StampGridCell, type StampGridEl, type StampTextAlign } from '@hestia/model';
/** Largura de um texto em "corpos" (multiplicar pelo tamanho em mm). */
export declare function textUnits(text: string): number;
/** Linhas e letra para o texto inteiro caber em `w` × `h` mm. */
export declare function fitCellText(content: string, sizeMm: number, w: number, h: number): {
    lines: string[];
    sizeMm: number;
};
export interface CellText {
    text: string;
    x: number;
    y: number;
    sizeMm: number;
    center: boolean;
}
/** Conteúdo já resolvido de uma célula. */
export interface CellContent {
    label: string;
    value: string;
}
/** Textos de uma célula na caixa de papel `b` (y para cima). */
export declare function layoutCell(b: {
    x: number;
    y: number;
    w: number;
    h: number;
}, content: CellContent, sizeMm: number, align: StampTextAlign): CellText[];
export interface GridDrawing {
    segments: [number, number, number, number][];
    texts: CellText[];
}
/** Linhas e textos do quadro em mm de papel; `X`/`Y` levam as coordenadas do bloco para o papel. */
export declare function gridDrawing(g: StampGridEl, X: (v: number) => number, Y: (v: number) => number, resolve: (cell: StampGridCell) => CellContent): GridDrawing;
