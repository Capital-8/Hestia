import { type StairCurve } from '@hestia/model';
import { type Body } from './geometry.ts';
import type { Ctx } from './mapping.ts';
import type { StepEntity } from './step.ts';
interface Flight {
    e: StepEntity;
    /** Linhas de espelho (uma por espelho) em mundo, da esquerda para a direita no sentido de subida. */
    lines: StairCurve[];
    left: StairCurve;
    right: StairCurve;
    baseZ: number;
    topZ: number;
}
/** Dedução geométrica de um lance reto; null quando não é confiável. */
export declare function straightFlightOf(body: Body): Omit<Flight, 'e'> | null;
/** Converte os lances retos dedutíveis; escada com lance não dedutível fica toda genérica (com aviso). */
export declare function addStairs(ctx: Ctx): void;
export {};
