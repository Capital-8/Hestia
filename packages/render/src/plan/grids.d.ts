import { type Vec2 } from '@hestia/geom';
import { type Grid, type GridLinePattern, type GridType, type Id, type Project } from '@hestia/model';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';
export interface GridOps {
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/** Comprimento do polígono aberto (m). */
export declare function comprimento(pts: readonly Vec2[]): number;
/** Trecho do polígono entre as distâncias `a` e `b` (m) ao longo dele, com os vértices que ficam no meio. */
export declare function trecho(pts: readonly Vec2[], a: number, b: number): Vec2[];
/**
 * Pedaços que o padrão desenha ao longo do polígono: traço (`dash`) ou traço-ponto (`dashdot`), em mm de papel; `solid` é o
 * polígono inteiro. Cada pedaço vira um traço próprio, então o padrão acompanha a curva e o multissegmento.
 */
export declare function pedacos(pts: readonly Vec2[], pattern: GridLinePattern, mmM: number): Vec2[][];
/** Eixo da grade em planta: o arco amostrado (2 pontos com flecha) ou os próprios pontos. */
export declare function eixoDaGrade(g: Pick<Grid, 'points' | 'sag'>): Vec2[];
/**
 * Uma grade: as pontas (ou a linha inteira, com 'continuous'), o centro (com 'custom') e as bolhas ligadas. As pontas têm
 * `endLengthMm` de papel a partir de cada extremo (sem passar da metade do eixo). A bolha fica afastada da ponta no sentido
 * da linha, com o raio dela, e toca a ponta; o nome sai centrado nela. `color` null = tinta do tema; selecionada = cor de
 * seleção.
 */
export declare function gradeOps(g: Grid, t: GridType, scale: number, zoom: number, theme: PlanTheme, selected: boolean): GridOps;
/**
 * Todas as grades do projeto na escala da vista. Grade cujo tipo sumiu não sai (o modelo recusa esse caso, mas o arquivo
 * pode trazê-lo). `selection` marca as grades selecionadas (realce na cor de seleção).
 */
export declare function gridOps(p: Project, scale: number, zoom: number, theme: PlanTheme, selection?: readonly Id[]): GridOps;
