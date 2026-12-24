import { type Project, type SheetViewport } from '@hestia/model';
import { type ViewportParts } from './types.ts';
import { type Lang } from '../i18n.ts';
/** Tamanho da vista unifilar em mm de papel na escala natural 1:50; a altura cresce com circuitos e módulos DR. */
export declare function tamanhoDoUnifilarMm(p: Project, view: Extract<SheetViewport['view'], {
    kind: 'unifilar';
}>, escala: number): {
    w: number;
    h: number;
};
/**
 * Diagrama unifilar de um quadro desenhado na caixa da vista, em mm de papel. Sem circuito: o aviso no centro. Quadro
 * inexistente não quebra a prancha: o nome vem do quadro de cargas como "Quadro inexistente" e a vista fica vazia.
 */
export declare function unifilarPartsOf(p: Project, vp: SheetViewport, lang?: Lang): ViewportParts;
