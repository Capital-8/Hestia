import { type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import { type ViewportParts } from './types.ts';
export type TabelaMep = 'eletrico' | 'hidraulico' | 'placas' | 'incendio';
/** Tamanho da caixa (mm de papel) de cada tipo de legenda/tabela, já contando as linhas. */
export interface TamanhoTabelaMep {
    w: number;
    h: number;
}
/** A legenda do pavimento só tem placas de sinalização (sem símbolo elétrico nem de incêndio): o título e o rótulo são os da sinalização. */
export declare function legendaSoDePlacas(p: Project, levelId?: string, planId?: string): boolean;
/** Título traduzido de uma vista de legenda MEP (inteira ou de uma das partes da divisão). */
export declare function tituloLegendaMep(p: Project, view: Extract<SheetViewSource, {
    kind: 'mepLegend';
}>, lang?: Lang): string;
/** Tamanho (mm de papel) da legenda/tabela, contando as linhas — o mesmo usado na inserção e no desenho. */
export declare function mepSheetSizeMm(p: Project, view: SheetViewSource, lang?: Lang): TamanhoTabelaMep | null;
/** Partes da legenda/tabela MEP na caixa da vista (mm de papel). Origem inválida: sem partes. */
export declare function mepSheetPartsOf(p: Project, vp: SheetViewport, view: SheetViewSource, lang?: Lang): ViewportParts;
