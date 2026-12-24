import type { Vec2 } from '@hestia/geom';
import { type GrupoBarras } from './baseElemento.ts';
import { Pincel } from './pincel.ts';
import type { ContextoLaje } from './laje.ts';
/** Giro do desenho para a direção `graus` (em [0, 180)): o menor que põe as barras na horizontal e na vertical. */
export declare function giroDoDesenho(graus: number): number;
/** Ângulo real (graus do projeto) das barras que correm no eixo `dir` do quadro girado `giro`. */
export declare function grausDaDirecaoNoDesenho(giro: number, dir: 'u' | 'v'): number;
/** Rótulo da direção real das barras no desenho: eixo X/Y nos múltiplos de 90° e o ângulo no intermediário. */
export declare function rotuloDirecaoDaLaje(lang: ContextoLaje['base']['lang'], giro: number, dir: 'u' | 'v'): string;
/** Abreviatura da direção real das barras para as chamadas do corte: X, Y ou o ângulo. */
export declare function abreviacaoDirecaoDaLaje(giro: number, dir: 'u' | 'v', lang: ContextoLaje['base']['lang']): string;
export declare const faceDe: (g: GrupoBarras) => "sup" | "inf";
export type EixoCorte = 'u' | 'v';
export interface PlanoCorte {
    letra: 'A' | 'B';
    eixo: EixoCorte;
    cruz: EixoCorte;
    /** Coordenada do plano no eixo perpendicular (v para o corte A, u para o corte B). */
    posicao: number;
    /** Trechos do plano dentro do contorno da laje (vazios e furos fora). */
    intervalos: Array<[number, number]>;
    min: number;
    max: number;
}
/** Variação aceita (m) para uma barra coincidir com o plano do corte. */
export declare const TOL_CORTE_M = 0.0001;
export declare function cortesDaLaaje(c: ContextoLaje): {
    A: PlanoCorte;
    B: PlanoCorte;
};
export declare function marcarLinhasDosCortes(c: ContextoLaje, p: Pincel): {
    a: Vec2;
    b: Vec2;
}[];
export declare function marcarLetrasDosCortes(c: ContextoLaje, p: Pincel): void;
