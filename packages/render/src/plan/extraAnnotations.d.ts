import { type Id, type Project, type RevisionCloud, type SpotAnnotation, type SymbolAnnotation } from '@hestia/model';
import { type Vec2 } from '@hestia/geom';
import type { FillOp, LabelOp, StrokeOp } from './types.ts';
import { type PlanPaint } from './style.ts';
export interface ExtraOpsLook {
    isSection?: boolean;
    selection?: readonly Id[];
    selectColor?: string;
    levelElevation?: number;
}
export declare function circlePts(c: Vec2, r: number, sides?: number): Vec2[];
export declare function quadrantPts(c: Vec2, r: number, startAng: number): Vec2[];
/**
 * Geometria do alvo P&B (círculo com dois quadrantes opostos cheios, referência / Revit) centrado em `c`: a mesma da cota de
 * elevação em planta. Reaproveitada pelo símbolo de nível do corte e da elevação.
 */
export declare function targetBwGeometry(c: Vec2, r: number): {
    circle: Vec2[];
    quadrants: [Vec2[], Vec2[]];
};
/**
 * Renderiza Cotas de Elevação (alvo P&B em planta / triângulo P&B em corte) e Coordenadas de Ponto
 * seguindo as famílias paramétricas e origens (Projeto, Levantamento ou Relativo).
 */
export declare function spotAnnotationOps(p: Project, levelId: Id, spots: readonly SpotAnnotation[], paint: PlanPaint, scale: number, look?: ExtraOpsLook): {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
};
/** Gera arcos abaulados paramétricos ao longo de uma polilinha/retângulo de nuvem de revisão. */
export declare function revisionCloudStrokes(points: readonly Vec2[], closed: boolean, arcLengthM: number): Vec2[][];
/** Renderiza entidades únicas de Nuvem de Revisão (`RevisionCloud`). */
export declare function revisionCloudOps(p: Project, clouds: readonly RevisionCloud[], paint: PlanPaint, scale: number, look?: ExtraOpsLook): {
    strokes: StrokeOp[];
    labels: LabelOp[];
};
/** Renderiza símbolos únicos (Seta Norte) com estilos prontos de fábrica. */
export declare function symbolAnnotationOps(p: Project, symbols: readonly SymbolAnnotation[], paint: PlanPaint, scale: number, look?: ExtraOpsLook): {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
};
