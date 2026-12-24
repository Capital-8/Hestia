import { type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { type Lang } from '../../i18n.ts';
import { type ViewportParts } from '../types.ts';
/** Partes de uma tabela de quantitativo do preventivo (incendio/placas) na caixa da vista. */
export declare function tabelaPreventivoPartsOf(p: Project, vp: SheetViewport, view: Extract<SheetViewSource, {
    kind: 'mepTable';
}>, lang: Lang, semPlacasNaGeral: boolean): ViewportParts;
