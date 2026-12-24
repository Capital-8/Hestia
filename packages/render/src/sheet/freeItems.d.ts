import type { SheetViewport } from '@hestia/model';
import { type SheetImage, type ViewportParts } from './types.ts';
/** Quebra o texto nas linhas que cabem em `widthMm`, respeitando as quebras do usuário. Palavra longa demais é cortada. */
export declare function wrapFreeText(text: string, sizeMm: number, widthMm: number): string[];
/** Texto livre: linhas a partir do topo da caixa, alinhadas à esquerda, ao centro ou à direita. */
export declare function freeTextParts(v: Pick<SheetViewport, 'at' | 'size'>, view: {
    text: string;
    sizeMm: number;
    align?: 'left' | 'center' | 'right';
}): ViewportParts;
/** Tamanho em pixels de uma imagem PNG ou JPEG em data URL (lendo só o cabeçalho); null se não der para ler. */
export declare function dataUrlImageSize(src: string): {
    w: number;
    h: number;
} | null;
/** Caixa da imagem ajustada dentro de `box` sem deformar, centrada; sem tamanho conhecido, preenche a caixa. */
export declare function fitImageBox(src: string, box: {
    x: number;
    y: number;
    w: number;
    h: number;
}): SheetImage;
export declare function freeImageParts(v: Pick<SheetViewport, 'at' | 'size'>, view: {
    src: string;
}): ViewportParts;
