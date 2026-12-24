import { type Vec2 } from '@hestia/geom';
import type { Generic } from '@hestia/model';
/** Contorno em planta do genérico: o gravado (`outline`), ou o casco convexo da malha quando ausente. */
export declare function contornoDoGenerico(e: Generic): Vec2[];
