import type { Id, Project } from '@hestia/model';
import type { OpeningGeometry, ResolvedWall } from '@hestia/engine';
import type { PlanTheme, StrokeOp } from './types.ts';
import type { PlanView } from './view.ts';
/**
 * Parede inclinada na planta (F2.5): a hachura já vem deslocada por d(zCorte) em `layers[].cut`; aqui saem a projeção da
 * base (abaixo do corte, linha clara) e a do topo (acima do corte, tracejada). Só paredes cortadas e visíveis com `tiltPlan`.
 */
export declare function tiltProjectionStrokes(walls: Record<Id, ResolvedWall>, view: PlanView | null | undefined, hidden: ReadonlySet<Id> | undefined, theme: PlanTheme, proj: Partial<StrokeOp>): StrokeOp[];
/**
 * Parede inclinada (C3): a planta corta a parede na cota `zRel` (relativa à base), onde o eixo saiu de z·tanθ ao longo de
 * n; o símbolo da abertura acompanha o vão. Parede vertical: a mesma geometria.
 */
export declare function simboloNaCotaDoCorte(p: Project, g: OpeningGeometry, zRel: number): OpeningGeometry;
