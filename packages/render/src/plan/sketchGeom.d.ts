import { type Arc, type Ring, type SketchLoop, type SketchSeg, type Vec2 } from '@hestia/geom';
/** Arco da aresta; `null` quando a aresta é reta (flecha ausente ou zero). */
export declare function arcOf(seg: SketchSeg): Arc | null;
/** Pontos da aresta de `a` até `b`: a reta, ou o arco amostrado com erro de até `tolM` metros. */
export declare function polyOf(seg: SketchSeg, tolM: number): Vec2[];
/** Meio da aresta (sobre o arco, quando há) e a tangente unitária no sentido de `a` para `b`. */
export declare function edgeFrame(seg: SketchSeg): {
    at: Vec2;
    t: Vec2;
};
/** Normal unitária da aresta voltada para fora do anel: o lado da perpendicular que cai fora da área do laço. */
export declare function outwardNormal(at: Vec2, t: Vec2, ring: Ring): Vec2;
/** Laço externo do resultado da validação, ou `null` quando não há (esboço aberto ou vazio). */
export declare function outerLoop(loops: SketchLoop[]): SketchLoop | null;
