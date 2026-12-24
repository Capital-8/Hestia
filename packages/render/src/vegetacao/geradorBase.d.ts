import type { IdadeVegetacao } from './catalogo.ts';
export type SlotVegetacao = 'casca' | 'folha' | 'flor' | 'capitel' | 'fruto' | 'vaso' | 'solo';
export interface GrupoMalhaVegetacao {
    readonly start: number;
    readonly count: number;
    readonly slot: SlotVegetacao;
}
export interface GeometriaMalhaVegetacao {
    readonly positions: Float32Array;
    readonly normals: Float32Array;
    readonly uvs: Float32Array;
    readonly windWeights: Float32Array;
    readonly indices: Uint32Array;
    readonly groups: GrupoMalhaVegetacao[];
    readonly vertexCount: number;
    readonly indexCount: number;
    readonly boundsMin: [number, number, number];
    readonly boundsMax: [number, number, number];
}
export interface MalhaVegetacaoCompleta {
    readonly especieId: string;
    readonly variacao: number;
    readonly idade: IdadeVegetacao;
    readonly alturaM: number;
    readonly diametroCopaM: number;
    readonly lod0: GeometriaMalhaVegetacao;
    readonly lod1: GeometriaMalhaVegetacao;
    readonly lod2: GeometriaMalhaVegetacao;
}
export interface OpcoesGeracaoVegetacao {
    readonly especieId: string;
    readonly idade?: IdadeVegetacao;
    readonly alturaM?: number;
    readonly diametroCopaM?: number;
    readonly variacao?: number;
    readonly floracao?: number;
}
export type Vec3 = [number, number, number];
export declare function mulberry32(seed: number): () => number;
export declare function add3(a: Vec3, b: Vec3): Vec3;
export declare function sub3(a: Vec3, b: Vec3): Vec3;
export declare function scale3(a: Vec3, s: number): Vec3;
export declare function cross3(a: Vec3, b: Vec3): Vec3;
export declare function len3(a: Vec3): number;
export declare function norm3(a: Vec3): Vec3;
export declare function mix3(a: Vec3, b: Vec3, t: number): Vec3;
/** Subdivide pontos e raios por Catmull-Rom para eliminar quinas secas em troncos e galhos. */
export declare function sampleCurve(pts: readonly Vec3[], rads: readonly number[], segsPerSpan: number): {
    pts: Vec3[];
    rads: number[];
};
export declare function hashSeed(id: string, variacao: number, lod: number): number;
export type UvRect = readonly [number, number, number, number];
