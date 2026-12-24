import { type EsquemaDeMontagem, type Project, type SheetViewport } from '@hestia/model';
import { type ViewportParts } from './types.ts';
import { type Lang } from '../i18n.ts';
/** Tamanho natural da vista em mm de papel na escala 1:`escala`. */
export declare function tamanhoDoEsquemaDoQuadro(e: Pick<EsquemaDeMontagem, 'L' | 'A' | 'circuitos'>, escala: number): {
    w: number;
    h: number;
};
export declare function esquemaQuadroPartsOf(p: Project, vp: SheetViewport, lang?: Lang): ViewportParts;
