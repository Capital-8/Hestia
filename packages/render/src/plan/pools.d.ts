import { type Id, type Pool, type PoolType, type Project } from '@hestia/model';
import type { FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';
/** Cor da água quando o material não está no projeto (azul transparente simples, sem shader). */
export declare const POOL_WATER_FALLBACK = "#3f9fd0";
/**
 * Desenho de planta da piscina (item 5): contorno externo, borda, linha d'água tracejada e símbolo dos pontos MEP. A
 * superfície da água é um preenchimento azul translúcido do material `mat_agua`; o shader de água fica para depois.
 * A parte sem desenho (contorno, água, quantitativos) mora no modelo e no motor; aqui só se pinta.
 */
export declare function poolOps(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, theme: PlanTheme, dark: boolean, paint: PlanPaint, scale?: number): FloorOps;
/** Centro do contorno (média dos vértices), usado pelo rótulo e pelo símbolo. */
export declare function centroid(ring: readonly {
    x: number;
    y: number;
}[]): {
    x: number;
    y: number;
};
/** Seleção: contorno externo reforçado. */
export declare function poolSelectionOps(p: Project, levelId: Id, selection: readonly Id[], theme: PlanTheme): import('./types.ts').StrokeOp[];
export declare const poolPlanArea: (p: Project, pool: Pool) => number;
export { type Pool, type PoolType };
