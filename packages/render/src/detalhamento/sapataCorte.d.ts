import type { Vec2 } from '@hestia/geom';
import type { DesenhoDetalhe } from './tipos.ts';
import { type ContextoSapata } from './sapataContexto.ts';
export declare const ALTURA_PILAR_M = 0.5;
/** Trecho da polilinha (u, z) até a altura `zMax` (o resto sai do desenho com a ruptura do pilar). */
export declare function cortarEmZ(pts: readonly Vec2[], zMax: number): Vec2[];
/** Corte da sapata pelo eixo do pilar (1:25): base, pilar com ruptura, arranque dobrado para dentro da base, malha em linha e pontos. */
export declare function desenharCorteSapata(c: ContextoSapata): DesenhoDetalhe;
