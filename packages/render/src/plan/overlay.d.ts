import { orientedRect } from '@hestia/geom';
import type { Project } from '@hestia/model';
import type { Guide, Inference, PreviewItem, PreviewTone } from '@hestia/tools';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
import { type Lang } from '../i18n.ts';
export interface Overlay {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/**
 * Marcador de captura: a forma diz qual regra foi usada (extremidade, meio, interseção…). É um marcador em pixels
 * ancorado no ponto capturado (ver `marcadores.ts`): tem o mesmo tamanho na tela para qualquer zoom.
 */
export declare function snapMarker(inf: Inference, theme: PlanTheme): StrokeOp[];
/** Rótulo flutuante junto ao cursor com a captura ativa (AutoCAD / Revit Snap Tooltip). */
export declare function snapTooltipLabel(inf: Inference, p?: Project, lang?: Lang): LabelOp | null;
export declare function guideStrokes(guides: Guide[], theme: PlanTheme): StrokeOp[];
/** Cor de um tom da prévia; sem tom, a cor de destaque da ferramenta. `invalid` é a abertura sem espaço (vermelho). */
export declare function toneColor(tone: PreviewTone | undefined, theme: PlanTheme): string;
/** Pré-visualização da ferramenta ativa. Itens com tom (escada) usam a cor do tom; os demais, a de destaque. */
export declare function previewOverlay(items: PreviewItem[], theme: PlanTheme, highlight: (ids: string[]) => FillOp[]): Overlay;
export { orientedRect };
