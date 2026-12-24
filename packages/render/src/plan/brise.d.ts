import { briseResolvido, type Id, type Project } from '@hestia/model';
import type { StrokeOp } from './types.ts';
import type { FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';
/** Desenho em planta do brise: corte das ripas e montantes no plano de corte, mais a projeção das peças fora dele. */
export declare function briseOps(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, theme: PlanTheme, dark: boolean, paint: PlanPaint, cutZ: number | undefined, scale?: number): FloorOps;
/** Realce de seleção/hover das peças do brise (contorno reforçado). */
export declare function briseSelectionOps(p: Project, levelId: Id, selection: readonly Id[], hover: Id | null, theme: PlanTheme, hidden?: ReadonlySet<Id>): StrokeOp[];
export declare function briseEixoPoligono(p: Project, b: Parameters<typeof briseResolvido>[1]): {
    x: number;
    y: number;
}[];
