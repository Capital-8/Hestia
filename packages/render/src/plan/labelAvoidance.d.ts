import { type Box, type MultiPolygon, type Polygon, type Vec2 } from '@hestia/geom';
/** Obstáculo espacial de um rótulo (pegada da escada, em metros do modelo). */
export interface LabelObstacle {
    polygons: MultiPolygon;
    box: Box;
}
/** Um rótulo (caixa alinhada aos eixos, em metros do modelo) que precisa desviar de obstáculos. */
export interface LabelBox {
    at: Vec2;
    hw: number;
    hh: number;
}
/** Constrói os obstáculos das pegadas dadas (sem nenhuma, lista vazia). */
export declare function labelObstaclesOf(footprints: readonly MultiPolygon[]): LabelObstacle[];
/** A caixa do rótulo encosta em algum obstáculo? */
export declare function labelHitsObstacles(box: LabelBox, obstacles: readonly LabelObstacle[]): boolean;
/** A caixa do rótulo cabe inteira no polígono do ambiente (cantos, centro e meios das bordas)? */
export declare function labelFitsPolygon(box: LabelBox, polygon: Polygon | null | undefined): boolean;
/**
 * Ponto do rótulo automático que não cobre os obstáculos. Se a posição original já está livre, não move. Senão
 * procura em anéis determinísticos (primeiro dentro do ambiente, do mais perto ao mais longe; depois o primeiro livre,
 * se nenhum couber inteiro). O rótulo é pequeno e a busca só acontece quando há colisão.
 */
export declare function freeLabelPoint(start: Vec2, hw: number, hh: number, polygon: Polygon | null | undefined, obstacles: readonly LabelObstacle[]): Vec2;
