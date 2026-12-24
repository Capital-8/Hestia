import { type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { type ViewportParts } from '../types.ts';
import { type Lang } from '../../i18n.ts';
/** Tamanho da caixa da legenda do preventivo (mm de papel) que cabe todos os itens: colunas extras até 250 mm de altura. */
export declare function legendaPreventivoSizeMm(p: Project, view: Extract<SheetViewSource, {
    kind: 'mepLegend';
}>, lang?: Lang): {
    w: number;
    h: number;
};
/** Legenda do preventivo (parte incêndio/sinalização) na caixa da vista. */
export declare function legendaPreventivoPartsOf(p: Project, vp: SheetViewport, view: Extract<SheetViewSource, {
    kind: 'mepLegend';
}>, lang?: Lang): ViewportParts;
