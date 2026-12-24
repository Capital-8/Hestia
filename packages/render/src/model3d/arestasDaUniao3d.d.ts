import type { CaixaPlanta } from './caixas3d.ts';
/**
 * Arestas (pares de pontos, x y z) da união das caixas, ou null se elas não estão alinhadas aos mesmos eixos ou são caixas
 * demais. Trechos seguidos na mesma reta saem como um segmento só.
 */
export declare function arestasDaUniao(caixas: readonly CaixaPlanta[]): number[] | null;
