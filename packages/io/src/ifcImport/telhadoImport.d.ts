import { type Body } from './geometry.ts';
import type { Pt2 } from './ifc.ts';
import type { Ctx } from './mapping.ts';
export interface RoofPlane {
    /** Contorno convexo em planta (anti-horário). */
    polygon: Pt2[];
    /** Ponto mais baixo do plano e sua cota. */
    origin: Pt2;
    zLow: number;
    /** Direção de subida (unitária) e inclinação (%). */
    up: Pt2;
    percent: number;
    /** Espessura vertical do corpo sob o plano (0 numa chapa). */
    thickness: number;
}
/** Plano único da face superior da malha, ou 'flat' (horizontal) / null (várias águas, côncavo, fora de faixa). */
export declare function roofPlaneOf(body: Body): RoofPlane | 'flat' | null;
/** Converte águas planas; produto inclinado que não coube vira genérico (a laje horizontal aproximada seria errada). */
export declare function addRoofs(ctx: Ctx): void;
