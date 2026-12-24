import { type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { type JunctionLevel, type LayerBand, type ResolvedWall, type WallTiltJoin, type WallTiltJoinLayer } from '@hestia/engine';
import type { SolidBatch } from './solids.ts';
/** Auxiliares privados de `solids.ts`, passados por parâmetro para não haver import circular. */
export interface TiltHelpers {
    push: (b: SolidBatch, v: number[], n: [number, number, number], tris: number[]) => void;
    emitFace: (b: SolidBatch, poly: MultiPolygon, to3: (u: number, v: number) => [number, number, number], n: [number, number, number]) => void;
    oriented: (r: Ring, ccw: boolean) => Ring;
    unionAll: (ms: MultiPolygon[]) => MultiPolygon;
    zEps: number;
}
/** Cruzamento da face da hospedeira (pelo ponto `p0` na cota) com a reta A→B; o mais perto de A. */
export type FaceHit = (p0: [number, number], a: Vec2, b: Vec2) => [number, number] | null;
/** Junção inclinada (F2.4) da camada: só quando a junção do nível a traz (parede ligada a outra com tilt). */
export declare function tiltJoinOf(rw: ResolvedWall, l: ResolvedWall['layers'][number], jl?: JunctionLevel): {
    all: WallTiltJoin;
    layer: WallTiltJoinLayer;
} | undefined;
/** Nível de junção efetivo de uma camada: cota e anel (um ponto por vértice de `raw`). */
export interface TiltLevel {
    z: number;
    ring: Vec2[];
}
/**
 * Níveis efetivos (J3) da camada: os níveis da junção (J2) sem os que são só interpolação linear dos vizinhos (1e-9 m).
 * Reta×reta ([0, H/2, H], meio interpolado) cai em 2 níveis, isto é, na interpolação p0→pH de sempre (malha idêntica).
 * `keepAll` (parede em arco): mantém todos os níveis, para os vértices coincidirem com os da vizinha em cada cota.
 * Sem `levels` (junção montada à mão): p0 e pH.
 */
export declare function tiltLevelsOf(join: {
    all: WallTiltJoin;
    layer: WallTiltJoinLayer;
}, keepAll?: boolean): TiltLevel[];
/** Assinatura numérica estável (FNV-1a de 32 bits sobre valores em nm) dos níveis intermediários; '' quando só há p0/pH. */
export declare function tiltLevelsSignature(join: {
    all: WallTiltJoin;
    layer: WallTiltJoinLayer;
}, keepAll?: boolean): string;
/**
 * Sólido de uma camada de parede inclinada: cada faixa liga o polígono de planta em z0 ao deslocado em z1 (faces
 * regradas; em reta é exato, em arco cada quadrilátero vira dois triângulos). Topo e base planos. Com `join` (F2.4)
 * os cantos e encostos usam as faixas de junção inclinadas; sem ela, o corte vertical sobre a base é deslocado.
 */
export declare function extrudeLayerTilted(b: SolidBatch, bands: LayerBand[], rw: ResolvedWall, tiltDeg: number, h: TiltHelpers, join?: {
    all: WallTiltJoin;
    layer: WallTiltJoinLayer;
}): void;
