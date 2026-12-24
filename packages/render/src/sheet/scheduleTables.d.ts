import { type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import { type PaperTableContent } from './paperTable.ts';
import { type ViewportParts } from './types.ts';
type ScheduleView = Extract<SheetViewSource, {
    kind: 'scheduleTable';
}>;
/** Conteúdo (linhas, colunas e título) do quadro completo, antes de qualquer quebra em blocos. */
export declare function scheduleTableContent(p: Project, view: ScheduleView, lang?: Lang): PaperTableContent;
/** Tamanho (mm de papel) do quadro, contando as linhas: o mesmo usado na inserção e no desenho. */
export declare function scheduleTableSizeMm(p: Project, view: ScheduleView, lang?: Lang): {
    w: number;
    h: number;
};
/** Desenho do quadro na caixa da vista, em mm de papel. */
export declare function scheduleTablePartsOf(p: Project, vp: SheetViewport, view: ScheduleView, lang?: Lang): ViewportParts;
export {};
