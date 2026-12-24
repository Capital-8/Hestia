import { type Project, type SheetViewport } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import { type PaperTableContent } from './paperTable.ts';
import type { ViewportParts } from './types.ts';
/**
 * Lista de desenhos da prancha (capa): tabela automática com número, título e revisão das pranchas do projeto, na ordem
 * da lista. Lê as pranchas na hora de montar a prancha, então acompanha qualquer número/nome/revisão alterado.
 */
export declare function sheetListContent(p: Pick<Project, 'sheets'>, lang?: Lang): PaperTableContent;
/** Tamanho (mm de papel) da lista de desenhos, contando as pranchas do projeto. */
export declare function sheetListSizeMm(p: Pick<Project, 'sheets'>, lang?: Lang): {
    w: number;
    h: number;
};
/** Desenho da lista de desenhos em mm de papel, dentro da caixa da vista. */
export declare function sheetListPartsOf(p: Pick<Project, 'sheets'>, vp: SheetViewport, lang?: Lang): ViewportParts;
