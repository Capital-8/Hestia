import type { LabelOp } from './types.ts';
/** Caixa de um rótulo em metros do modelo (mesma convenção do desenho: âncora à esquerda, centro vertical). */
export interface CaixaRotulo {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}
/** Milímetros de papel em metros do modelo na escala dada (sem o piso de 1 px, que só vale no desenho de tela). */
export declare const mmNoModelo: (mm: number, escala: number) => number;
/**
 * Caixa ocupada por um rótulo de anotação do telhado, estimada a partir das medidas em papel. Serve ao teste de
 * colisão: dois rótulos não podem cobrir um ao outro. Rótulos sem medidas em papel (pixels fixos) ficam de fora.
 */
export declare function caixaDoRotulo(l: LabelOp): CaixaRotulo | null;
/** Os dois rótulos ocupam alguma área em comum? */
export declare function caixasSobrepostas(a: CaixaRotulo, b: CaixaRotulo): boolean;
/** Soma um deslocamento em mm de papel (x para a direita, y para baixo, como a tela) ao desvio do rótulo. */
export declare function desviarRotulo(l: LabelOp, dxMm: number, dyMm: number): void;
/**
 * Evita que os rótulos do telhado se cubram: percorre na ordem de desenho e, quando um rótulo cai sobre outro já
 * posicionado, empurra-o para cima (mm de papel) até ficar livre. A ordem preserva as setas de caimento e a cota da
 * cumeeira o mais perto possível do lugar de origem.
 */
export declare function evitarSobreposicao(labels: LabelOp[], passoMm?: number): LabelOp[];
