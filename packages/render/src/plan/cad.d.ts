import { type Id, type Project } from '@hestia/model';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';
/** Cor da planta de uma cor ACI: 7 é a tinta do tema; ausente ou desconhecida é a tinta fraca do tema. */
export declare function cadAciColor(aci: number | undefined, theme: PlanTheme): string;
/** Traços e rótulos do CAD importado do nível (desenhos invisíveis ficam de fora); `scale` é o denominador da vista. */
export declare function cadPlanOps(p: Project, levelId: Id, theme: PlanTheme, scale?: number): {
    strokes: StrokeOp[];
    labels: LabelOp[];
};
