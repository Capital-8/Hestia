import type { Vec2 } from '@hestia/geom';
import type { FillOp, StrokeOp } from './types.ts';
/**
 * Marcadores em pixels de tela (alças, anéis, cruzes, setas): o ponto de ancoragem fica em metros e o desenho, em pixels
 * a partir dele (`deslocamentoPx`). O tamanho na tela é o mesmo para qualquer zoom, e a geometria do nível não guarda
 * coordenada que dependa do zoom (ver `resolverZoom`).
 */
/** Meio lado das alças quadradas de seleção, em pixels. */
export declare const ALCA_PX = 4.5;
/** Forma de marcador: o traço (ou anel) com a âncora repetida em cada vértice e os deslocamentos em pixels. */
export interface FormaPx {
    pts: Vec2[];
    closed: boolean;
    deslocamentoPx: Vec2[];
}
/** Forma ancorada em `c`, com os vértices `offs` (pixels, eixos do mundo: y para cima). */
export declare function formaEm(c: Vec2, offs: readonly Vec2[], closed: boolean): FormaPx;
/** Os quatro cantos de um quadrado de meio lado `meio` (px), na ordem de sempre: (−,−), (+,−), (+,+), (−,+). */
export declare const cantosDoQuadrado: (meio: number) => Vec2[];
/** Quadrado de meio lado `meio` px ancorado em `c`: o traço do contorno e o polígono do preenchimento. */
export declare function quadradoEm(c: Vec2, meio: number): {
    traco: FormaPx;
    fill: Pick<FillOp, 'polygons' | 'deslocamentoPx'>;
};
/** Preenchimento de um polígono-marcador ancorado em `c` com os vértices `offs` (px). */
export declare function poligonoEm(c: Vec2, offs: readonly Vec2[]): Pick<FillOp, 'polygons' | 'deslocamentoPx'>;
/** Traço-marcador (sem estilo) ancorado em `c`: o resto do `StrokeOp` o chamador completa. */
export declare function tracoEm(c: Vec2, offs: readonly Vec2[], closed: boolean): Pick<StrokeOp, 'pts' | 'closed' | 'deslocamentoPx'>;
