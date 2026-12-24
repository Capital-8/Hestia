import { type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import type { Lang } from '../../i18n.ts';
import { type ViewportParts } from '../types.ts';
/** Largura da legenda (mm de papel). */
export declare const LEGENDA_LARGURA = 58;
/**
 * Tamanho da caixa (mm de papel) do plano de emergência na escala dada: planta do nível com a folga de 30 mm mais a
 * legenda à direita, com a mesma largura que `planoEmergenciaPartsOf` reserva (58 mm ou até 38% da caixa em folhas
 * estreitas). É o mesmo cálculo da inserção e do desenho; sem geometria no nível, null.
 */
export declare function planoEmergenciaContentMm(p: Project, view: Extract<SheetViewSource, {
    kind: 'planoEmergencia';
}>, scale: number): {
    w: number;
    h: number;
} | null;
/** Plano de emergência na caixa da vista: planta, pictogramas, caminhos de saída e legenda. */
export declare function planoEmergenciaPartsOf(p: Project, vp: SheetViewport, lang?: Lang): ViewportParts;
