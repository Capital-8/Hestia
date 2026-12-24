import type { Vec2 } from '@hestia/geom';
/** Vista 2D: centro no mundo (m), zoom em pixels por metro, tamanho do canvas em pixels CSS. */
export interface Viewport {
    cx: number;
    cy: number;
    zoom: number;
    width: number;
    height: number;
    /** Intervalo da grade de pontos (m); ausente ou 0 = automático pelo zoom (ver `gridStepOf`). */
    gridStep?: number;
}
export declare const worldToScreen: (v: Viewport, p: Vec2) => Vec2;
export declare const screenToWorld: (v: Viewport, s: Vec2) => Vec2;
export declare const metersPerPixel: (v: Viewport) => number;
/** Limite mínimo de zoom da planta (px por metro), compartilhado pelo enquadramento e pela roda do mouse. */
export declare const MIN_ZOOM = 0.001;
export declare function visibleBounds(v: Viewport): {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
};
/** Zoom em torno de um ponto de tela (a roda do mouse mantém o ponto sob o cursor). */
export declare function zoomAt(v: Viewport, screen: Vec2, factor: number): Viewport;
export declare function panBy(v: Viewport, dxPx: number, dyPx: number): Viewport;
/** Enquadra uma caixa com margem. */
export declare function fitBox(v: Viewport, box: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}, marginPx?: number): Viewport;
