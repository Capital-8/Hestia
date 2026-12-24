import { type Id, type Project } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import type { PlanInput } from './build.ts';
import type { PlanOps, PlanProfile, PlanTheme, StrokeOp } from './types.ts';
/**
 * Perfil da planta de ORIGEM de uma projeção: só a geometria do modelo. Cotas, textos, eixos, marcas, etiquetas e
 * ambientes (rótulos e diagonais) ficam na planta de origem, como manda a especificação. As projeções da própria origem
 * também ficam de fora (não encadeiam): o `buildPlanGeometry` as desliga por `projections: 'off'`.
 */
export declare const MODEL_ONLY_PROFILE: PlanProfile;
/** Contexto de desenho que a projeção lê da planta que está sendo montada. */
export interface ProjectionContext {
    viewport: Pick<Viewport, 'zoom'>;
    theme: PlanTheme;
    dark: boolean;
    /** Escala da vista atual (a do estilo de linha e dos pesos de papel). */
    scale: number;
    showRoofProjection?: boolean;
    lang?: PlanInput['lang'];
}
/**
 * Traços das projeções da planta (issue #64, etapa 1): cada linha da lista desenha a planta de origem escolhida, só com
 * linhas e no estilo de linha do projeto. A origem é resolvida pelo mesmo motor da planta (`buildSource`); as projeções
 * da origem não entram (sem encadeamento) e as anotações ficam lá.
 */
export declare function projectionStrokes(p: Project, levelId: Id, planId: Id | undefined, ctx: ProjectionContext, buildSource: (input: PlanInput) => PlanOps): StrokeOp[];
