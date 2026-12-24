import type { Vec2 } from '@hestia/geom';
/** Substitui cada vértice interno de uma polilinha por um arco de concordância de raio `r` (limitado pelos trechos vizinhos). */
export declare function arredondar(pts: readonly Vec2[], r: number, passos?: number): Vec2[];
/** Contorno fechado de uma barra de espessura `t` (linha dupla): os dois lados deslocados do eixo e as tampas das pontas. */
export declare function contornoDaBarra(eixo: readonly Vec2[], t: number): Vec2[];
