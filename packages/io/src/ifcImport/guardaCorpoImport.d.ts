import type { Pt2 } from './ifc.ts';
import type { Ctx } from './mapping.ts';
interface Trace {
    a: Pt2;
    b: Pt2;
    z0: number;
    z1: number;
}
/** Trecho reto em planta, ou null (côncavo/curvo/inclinado/fora da faixa). */
export declare function straightTraceOf(tris: number[]): Trace | null;
/** Converte os guarda-corpos dedutíveis; o resto (suportes, trechos em L, barras soltas) segue para o fallback genérico. */
export declare function addGuardaCorpos(ctx: Ctx): void;
export {};
