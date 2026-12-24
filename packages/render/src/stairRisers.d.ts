import type { ResolvedStair, ResolvedStairRiser } from '@hestia/engine';
import type { Vec2 } from '@hestia/geom';
/** Pontos do espelho: a polilinha quando houver (espelho curvo), senão a corda. */
export declare const riserPoints: (r: ResolvedStairRiser) => Vec2[];
/** Espelhos na ordem de subida: componente (lance, patamar...) e, dentro dele, o índice (1..N do lance). */
export declare const risersInClimbOrder: (s: ResolvedStair) => ResolvedStairRiser[];
