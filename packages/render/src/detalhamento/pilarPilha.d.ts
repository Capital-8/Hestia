import { type Column, type Project } from '@hestia/model';
/**
 * Pilha de pilares: no modelo cada lance é um pilar separado, empilhado na mesma posição (mesmo x, y e rotação, lances
 * consecutivos por nível: o topo de um é a base do seguinte). O detalhamento junta os lances da MESMA pilha numa só
 * composição. Só lê posição e nível; não calcula nada de armadura.
 */
export interface LancePilha {
    coluna: Column;
    z0: number;
    z1: number;
}
/** Lances da pilha a que o pilar pertence, do mais baixo ao mais alto; o próprio pilar sozinho quando não há vizinhos. */
export declare function pilhaDoPilar(project: Project, coluna: Column): readonly LancePilha[];
