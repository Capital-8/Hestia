import type { Viewport } from '../viewport.ts';
import type { FillOp, PlanTheme, StrokeOp } from './types.ts';
/** Passo da grade menor visível (≥ ~14 px entre linhas). */
export declare function visibleGridStep(zoom: number): number;
/**
 * Intervalo da grade (m) para um zoom: o escolhido pelo usuário, se legível, senão o automático. É o mesmo valor do
 * desenho dos pontos e da captura por grade (os pontos desenhados são os pontos em que o cursor pega).
 */
export declare function effectiveGridStep(zoom: number, userStep?: number): number;
/**
 * Linhas da grade, na ordem: verticais (menores, depois maiores), horizontais (menores, depois maiores) e os eixos.
 * Linhas de uma mesma direção não se sobrepõem (estão a pelo menos `step` px de distância, com 1 px de espessura), então
 * agrupá-las por cor não muda a imagem. A ordem entre as direções fica: as horizontais desenham por cima das verticais
 * nos cruzamentos, e os eixos, por último. Assim a grade vira 5 lotes (um por cor e direção, mais os eixos), e não uma
 * malha por troca de cor.
 */
export declare function gridStrokes(v: Viewport, theme: PlanTheme): StrokeOp[];
/** Área de mundo coberta por uma grade. */
export interface GridCover {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}
export interface GridLayer {
    strokes: StrokeOp[];
    /** Pontinhos nas interseções (captura por grade ligada). */
    fills: FillOp[];
    /** Área que as linhas cobrem: enquanto a vista couber nela, a grade não precisa ser refeita. */
    cover: GridCover;
}
/**
 * Grade da vista com folga de uma tela para cada lado (a mesma `gridStrokes`, sobre uma vista três vezes maior). Se a
 * grade cheia passa do limite de linhas, sai sem folga; se a folga passa e a vista sozinha cabe, sai a da vista.
 */
export declare function gridLayer(v: Viewport, theme: PlanTheme): GridLayer;
/**
 * Pontinhos nas interseções da grade visível (a mesma da captura por grade): marcam os pontos em que o cursor pega.
 * O tamanho é fixo em pixels (marcador com deslocamento em px, aplicado no shader), então o zoom não refaz a grade. O
 * maior pontinho é o de interseção de eixo múltiplo de cinco (a mesma régua da grade).
 */
export declare function gridDotFills(v: Viewport, theme: PlanTheme): FillOp[];
/** A vista inteira está dentro da área coberta pela grade (o zoom e o tema são conferidos por quem chama). */
export declare function gridCovers(layer: GridLayer, v: Viewport): boolean;
