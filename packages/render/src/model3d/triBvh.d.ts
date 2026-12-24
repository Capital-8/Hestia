import * as THREE from 'three';
/** Triângulo mais próximo atingido pelo raio, no espaço local da malha. */
export interface TriBvhHit {
    faceIndex: number;
    distance: number;
    point: THREE.Vector3;
    /** No raio grosso (`raio > 0`), distância perpendicular do eixo do raio ao triângulo (espaço local). */
    distanciaEixo?: number;
}
/** BVH de triângulos de uma geometria indexada: caixas alinhadas, divisão por mediana e folhas de até 8 triângulos. */
export interface TriBvh {
    positions: ArrayLike<number>;
    indices: ArrayLike<number>;
    /** Ordem dos triângulos nas folhas (valores são `faceIndex`). */
    order: Uint32Array;
    /** Caixa de cada nó: minx, miny, minz, maxx, maxy, maxz. */
    bounds: Float64Array;
    /** Filho esquerdo; −1 marca folha. */
    left: Int32Array;
    right: Int32Array;
    first: Uint32Array;
    count: Uint32Array;
    stats: {
        triangles: number;
        nodes: number;
        leaves: number;
        depth: number;
        tested: number;
    };
}
/** Constrói o BVH a partir das posições e dos índices da geometria (triângulos de 3 em 3). */
export declare function buildTriBvh(positions: ArrayLike<number>, indices: ArrayLike<number>): TriBvh;
/**
 * Triângulo mais próximo atingido por `ray` (espaço local), com interseção de Möller–Trumbore. O `side` segue o
 * material da malha, como o `Raycaster`: `FrontSide` descarta as faces de trás, `BackSide` as da frente e `DoubleSide`
 * aceita as duas. `accept` filtra triângulos (usado para exigir uma faixa de elemento).
 *
 * `raio` > 0 transforma o raio num raio "grosso" (cápsula): um triângulo a até `raio` metros do eixo conta como
 * atingido. É o que dá a tolerância em pixels das peças MEP finas sem varrer todas as peças. O ponto devolvido é o do
 * eixo do raio no `t` de maior aproximação (na interseção exata, o próprio ponto da face).
 */
export declare function raycastTriBvh(bvh: TriBvh, ray: THREE.Ray, maxDist?: number, side?: THREE.Side, accept?: (faceIndex: number) => boolean, raio?: number): TriBvhHit | null;
