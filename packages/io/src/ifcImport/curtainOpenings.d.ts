import type { GridAxisSpec, Id, Wall } from '@hestia/model';
import type { Ctx } from './mapping.ts';
import type { StepEntity } from './step.ts';
export interface CurtainFrame {
    wallId: Id;
    /** Origem e direção da linha de base (u) e cota de base (z). */
    a: {
        x: number;
        y: number;
    };
    dx: number;
    dy: number;
    length: number;
    height: number;
    zMin: number;
    u: GridAxisSpec;
    v: GridAxisSpec;
}
/** Converte as portas/janelas filhas da cortina em esquadrias de célula; devolve os ids IFC convertidos. */
export declare function attachCurtainOpenings(ctx: Ctx, wall: Wall, children: StepEntity[], fr: CurtainFrame): number[];
