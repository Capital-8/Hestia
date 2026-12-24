import { type ResolvedUnits } from '@hestia/model';
import { type SketchDraft, type SketchLoop, type SketchSeg, type Vec2 } from '@hestia/geom';
import { type Viewport } from '../viewport.ts';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
/** Uma aresta do laço externo com o seu triângulo. */
export interface SlopeMark {
    seg: SketchSeg;
    /** Meio da aresta, em metros: âncora do triângulo. */
    at: Vec2;
    /** Normal unitária para fora do laço, em eixos do mundo. */
    n: Vec2;
    /** Efetivo: a aresta própria ou, na falta, o padrão do rascunho. */
    defines: boolean;
    pct: number;
}
/** Triângulos de todas as arestas do laço externo. Os valores efetivos vêm do rascunho pelo id da aresta. */
export declare function slopeMarks(draft: SketchDraft, loop: SketchLoop): SlopeMark[];
/** Centro do triângulo em pixels de tela: a âncora deslocada `SLOPE_GAP_PX` para fora (y da tela desce). */
export declare function triangleCenterPx(m: SlopeMark, view: Viewport): Vec2;
/** Vértices do triângulo em pixels nos eixos do mundo (y para cima, como `deslocamentoPx`), já afastados para fora. */
export declare function slopeOffsets(n: Vec2): Vec2[];
export interface SlopeOps {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/** Preenchimento ou contorno de cada triângulo, e o texto da inclinação nas arestas que a definem. */
export declare function slopeOps(marks: SlopeMark[], theme: PlanTheme, units?: ResolvedUnits): SlopeOps;
