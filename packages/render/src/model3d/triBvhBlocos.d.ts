import * as THREE from 'three';
import { type TriBvh, type TriBvhHit } from './triBvh.ts';
/**
 * BVH em dois níveis, de construção preguiçosa: os triângulos são agrupados em blocos consecutivos (os elementos da
 * malha são gravados em sequência, então um bloco é espacialmente coeso), cada bloco tem só a caixa envolvente (uma
 * passada linear, barata) e o BVH de triângulos de um bloco só é construído quando um raio chega à caixa dele e ainda
 * pode vencer o melhor acerto. O resultado é idêntico ao do BVH global (`raycastTriBvh`): mesma interseção
 * Möller–Trumbore, menor `t` e, no empate, menor `faceIndex`.
 */
export interface BlocosBvh {
    positions: ArrayLike<number>;
    indices: Uint16Array | Uint32Array;
    triangles: number;
    blocos: number;
    /** Caixa de cada bloco (minx, miny, minz, maxx, maxy, maxz). */
    bounds: Float64Array;
    /** BVH de cada bloco, criado sob demanda. */
    folhas: (TriBvh | undefined)[];
}
export declare function buildBlocosBvh(positions: ArrayLike<number>, indices: Uint16Array | Uint32Array): BlocosBvh;
/**
 * Mesma semântica de `raycastTriBvh` (incluindo `side`, `accept` com o `faceIndex` global e o `raio` grosso das peças
 * MEP). O raio grosso expande a caixa de cada bloco e a caixa dos nós da folha, sem varrer elementos fora do alcance.
 */
export declare function raycastBlocosBvh(bvh: BlocosBvh, ray: THREE.Ray, maxDist?: number, side?: THREE.Side, accept?: (faceIndex: number) => boolean, raio?: number): TriBvhHit | null;
