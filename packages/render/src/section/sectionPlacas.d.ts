import type { Vec2 } from '@hestia/geom';
import { type Component, type Lang, type Project } from '@hestia/model';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';
export interface ResultadoPlacaCorte {
    fills: FillOp[];
    strokes: StrokeOp[];
}
/** Partes da face da placa no corte/elevação, já em (t, z) do corte. */
export declare function desenhoPlacaNoCorte(p: Project, c: Component, linha: {
    a: Vec2;
    b: Vec2;
}, theme: PlanTheme, largura: {
    widthPx: number;
    papel?: StrokeOp['papel'];
}, lang?: Lang): ResultadoPlacaCorte;
