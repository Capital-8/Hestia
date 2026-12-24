import type { MatrizCaixa } from './caixas3d.ts';
/**
 * Arestas da silhueta de um grupo de caixas (alizar, por exemplo): a união das caixas é um sólido só, então as arestas
 * internas entre caixas encostadas não entram. As caixas podem estar giradas em conjunto (o grupo do vão); o giro comum
 * é retirado para as contas e devolvido no fim.
 */
/** Caixa alinhada aos eixos, em coordenadas locais do grupo. */
export interface CaixaAlinhada {
    x0: number;
    x1: number;
    y0: number;
    y1: number;
    z0: number;
    z1: number;
}
/**
 * Arestas da união de caixas alinhadas aos eixos. Decompõe o espaço na grade de coordenadas das caixas, marca as células
 * ocupadas e fica só com as faces de fronteira; as arestas internas de cada face plana (entre células vizinhas) são
 * canceladas. O resultado são segmentos [x0,y0,z0,x1,y1,z1], já com os segmentos colineares contíguos unidos.
 */
export declare function arestasDaUniaoDeCaixas(caixas: readonly CaixaAlinhada[]): number[];
/** Caixas de um grupo a partir das matrizes da cena (giro comum em torno de z, sem cisalhamento). */
export declare function arestasDaSilhuetaDeCaixas(matrizes: MatrizCaixa): number[];
