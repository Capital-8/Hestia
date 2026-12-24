import { type QuadroDeVista } from './plano.ts';
import type { BarraComElemento, GanchoPrimitivaArmadura, ModoVista } from './tipos.ts';
export declare const chaveBarra: (elementoId: string, barraId: string) => string;
export declare const finito: (v: unknown) => v is number;
/**
 * Mapa segmento → metadados do gancho/dobra. Os ganchos de estribos, estacas e arranques não trazem índices; nesses
 * casos a ponta (se houver trecho reto) e o arco ficam nas extremidades da polilinha, na ordem em que o gerador os cria.
 */
export declare function mapaDeGanchosDaBarra(barra: BarraComElemento['barra']): Map<number, GanchoPrimitivaArmadura>;
export interface AnaliseCorteArmadura {
    elementosCorteLongitudinal: Set<string>;
    barrasCorteLongitudinal: Set<string>;
    estribosProximos: Set<string>;
}
/**
 * Pré-análise por elemento para o corte de vigas/pilares:
 *  - corte longitudinal (plano vertical que contém o eixo): projeta todas as barras do elemento sobre a vista;
 *  - corte transversal: escolhe o estribo mais próximo cuja posição caia dentro de meio espaçamento do plano.
 */
export declare function analisarCorteArmadura(barras: readonly BarraComElemento[], quadro: QuadroDeVista, modo: ModoVista): AnaliseCorteArmadura;
