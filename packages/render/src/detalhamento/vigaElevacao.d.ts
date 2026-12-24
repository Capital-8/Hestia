import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoViga } from './vigaContexto.ts';
/** Centro do texto mais perto do meio da barra em que nenhum eixo de apoio o cruza; sem vão que o caiba, o próprio meio. */
export declare function centroForaDosEixos(xm: number, meia: number, s0: number, s1: number, eixos: readonly number[]): number;
/** Chaves das posições que são negativas (cor própria também na tabela e no dobramento). */
export declare const chavesNegativas: (c: ContextoViga) => ReadonlySet<string>;
/** Elevação longitudinal da viga: corpo e pilares, barras e estribos nos lugares reais, chamadas e cotas. */
export declare function desenharElevacao(c: ContextoViga): DesenhoDetalhe;
