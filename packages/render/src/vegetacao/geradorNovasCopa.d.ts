import { type ConstrutorNovas } from './geradorNovasBase.ts';
/**
 * Árvores de copa: tufos distribuídos num envelope (domo, guarda-sol, vaso, irregular) e galhos que saem do tronco e
 * chegam a cada tufo. Os tufos e os galhos são os mesmos nos três níveis; só muda quantas cartelas cada tufo leva.
 */
export interface PerfilCopa {
    envelope: 'domo' | 'guardasol' | 'vaso' | 'irregular';
    /** Base da copa e altura do garfo, em fração da altura. */
    baseCopa: number;
    garfo: number;
    /** Troncos saindo do chão (1 = tronco único). */
    fustes: number;
    /** Tortuosidade do tronco e dos galhos (fração do raio da copa). */
    torto: number;
    primarios: number;
    tufos: number;
    /** Raio do tufo em fração do raio da copa. */
    raioTufo: number;
    achatar: number;
    cartoes: number;
    comp: number;
    larg: number;
    /** Elevação média das cartelas (rad) e espalhamento; negativo = pendem. */
    elevacao: number;
    variacaoElev: number;
    flor?: {
        onde: 'topo' | 'todo';
        fracao: number;
        cartoes: number;
        comp: number;
        larg: number;
        elevacao: number;
        fora: number;
    };
    frutos?: {
        quantos: number;
        raio: number;
        alongado: number;
    };
    /** Raio do tronco multiplicador (além do diâmetro do catálogo). */
    raiz?: number;
}
export declare function construirCopa(b: ConstrutorNovas, p: PerfilCopa, H: number, D: number, raio: number, floracao: number, rngDe: (chave: number) => () => number): void;
