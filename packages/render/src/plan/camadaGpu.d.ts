import * as THREE from 'three';
import type { LoteGpu } from './lotesGpu.ts';
/**
 * Folga de capacidade ao crescer um buffer: quando o uso passa da capacidade, o buffer novo tem esta vez o uso. Assim, uma
 * edição que aumenta pouco não obriga a alocar de novo a cada quadro.
 */
export declare const FOLGA_CAPACIDADE = 1.5;
/** Quantas malhas livres (fora do grupo) a camada guarda para reuso. Acima disso, a geometria é liberada. */
export declare const MALHAS_LIVRES_MAX = 16;
/**
 * Capacidade de um buffer para `necessario` valores: o uso com a folga, nunca abaixo do mínimo. `itens` é o número de valores por
 * vértice (3 nas posições): a capacidade fecha em múltiplo dele, senão o three enxerga um vértice fracionário, lê além do array
 * e `computeBoundingSphere` devolve raio NaN.
 */
export declare function capacidadeDe(necessario: number, itens?: number): number;
/**
 * Escreve um atributo por vértice (`itens` valores por vértice) no buffer da geometria. Com capacidade suficiente,
 * reaproveita o buffer e envia só o trecho usado (bufferSubData, por faixa de atualização); senão, aloca com a folga.
 * Devolve se alocou.
 */
export declare function escreverAtributo(g: THREE.BufferGeometry, nome: string, valores: readonly number[] | Float32Array, itens: number): boolean;
/** Escreve as posições de um lote (três valores por vértice). Ver `escreverAtributo`. */
export declare function escreverPosicoes(g: THREE.BufferGeometry, pos: readonly number[]): boolean;
/**
 * Escreve os índices de um lote e fixa a faixa de desenho ao uso (o buffer pode ter mais capacidade). Mesma regra de
 * capacidade que as posições. Devolve se alocou.
 */
export declare function escreverIndices(g: THREE.BufferGeometry, idx: readonly number[]): boolean;
/** Malha de um lote: a material é da cena (por chave), a ordem de desenho é a posição do lote na camada. */
export type FabricaMaterial = (lote: LoteGpu) => THREE.Material;
/**
 * Uma camada da planta na GPU (preenchimentos, grade, traços...). Mantém as malhas entre atualizações: um lote que existe
 * de novo reaproveita a malha e o buffer (ver `escreverPosicoes`); só malhas e buffers que faltam são criados. Lotes que
 * sobram saem do grupo e ficam livres para reuso (até `MALHAS_LIVRES_MAX`).
 */
export declare class CamadaGpu {
    private readonly grupo;
    private readonly material;
    private readonly ordemBase;
    private ativas;
    private livres;
    constructor(grupo: THREE.Group, material: FabricaMaterial, ordemBase: number);
    /** Malhas no grupo (uma por lote). */
    get tamanho(): number;
    /** Escreve os buffers de um lote na malha dele (posições, índices e os atributos de traço/marcador). */
    private escrever;
    /** Refaz a camada com estes lotes: a ordem é a do vetor. Lista vazia limpa a camada (as malhas ficam livres). */
    aplicar(lotes: readonly LoteGpu[]): void;
    /** Libera as geometrias (no grupo e livres). O grupo fica vazio; os materiais são da cena. */
    dispose(): void;
}
