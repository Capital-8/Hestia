/**
 * Árvores e arbustos ramificados: a copa é sorteada como um conjunto de âncoras dentro de um volume próprio da espécie;
 * o tronco e os galhos curvos vão até cada âncora e terminam dentro de um tufo de folhas ou flores (nenhum galho nu).
 * Os três níveis de detalhe usam as mesmas âncoras e galhos; mudam a resolução e a quantidade de cartelas.
 */
import { ConstrutorMalha } from './construtorMalha.ts';
import { type SlotVegetacao, type Vec3 } from './geradorBase.ts';
export interface FormaDeCopa {
    /** Troncos que saem do chão (1 = tronco único). */
    readonly troncos: number;
    /** Altura da forquilha, como fração da altura. */
    readonly forquilha: number;
    /** Base, meio (parte mais larga) e topo da copa, como frações da altura. */
    readonly copa: readonly [number, number, number];
    /** Ramos principais (com tronco único). */
    readonly ramos: number;
    readonly ancoras: number;
    /** Irregularidade do contorno (0 = liso). */
    readonly gomos: number;
    /** Cartelas de folha por âncora e tamanho delas (m, na planta adulta). */
    readonly folhas: number;
    readonly tamFolha: number;
    /** Cartelas de flor por âncora florida e tamanho delas. */
    readonly flores: number;
    readonly tamFlor: number;
    /** Altura relativa da copa acima da qual a âncora conta como exposta (floresce mais). */
    readonly florAcima: number;
    /** Folhas que sobram numa âncora florida. */
    readonly folhasNaFlor: number;
    /** Raio dos galhos finos (m). */
    readonly raioGalho: number;
    /** Sapopemba na base do tronco. */
    readonly raiz: number;
}
type Rng = () => number;
/** Um tufo: cartelas quase tangentes à superfície da copa, embaralhadas, em volta da âncora. */
export declare function tufo(b: ConstrutorMalha, slot: SlotVegetacao, ancora: Vec3, centro: Vec3, n: number, tam: number, rng: Rng, espalha?: number, domo?: number, acaso?: number): void;
export declare function construirCopa(id: string, forma: FormaDeCopa, H: number, D: number, troncoD: number, alturaPadrao: number, variacao: number, lod: 0 | 1 | 2, floracao: number, razaoFlores: number, b: ConstrutorMalha): void;
export {};
