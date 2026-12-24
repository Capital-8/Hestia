import { type Project, type SheetViewport } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import { type ViewportParts } from './types.ts';
/** Tabela do dimensionamento hidráulico em mm de papel na caixa da vista. */
export declare function tabelaDimensionamentoHidraulicoPartsOf(p: Project, vp: SheetViewport, lang?: Lang): ViewportParts;
