import { type DetalhePreventivoId, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import type { Lang } from '../../i18n.ts';
import { type ViewportParts } from '../types.ts';
import { Desenho } from './desenho.ts';
export type DetalhePreventivoSource = Extract<SheetViewSource, {
    kind: 'detalhePreventivo';
}>;
/** Desenha o detalhe na origem (0, 0) do papel e devolve o pincel com a caixa do que foi desenhado. */
export declare function desenhoDoDetalhe(view: DetalhePreventivoSource, scale: number, lang: Lang, dec: ',' | '.'): Desenho;
/** Tamanho do conteúdo (mm de papel) do detalhe na escala dada, com a folga. */
export declare function detalhePreventivoContentMm(p: Project, view: DetalhePreventivoSource, scale: number, lang?: Lang): {
    w: number;
    h: number;
};
/** Escala de nascimento do detalhe (denominador). */
export declare const escalaDoDetalhePreventivo: (id: DetalhePreventivoId) => number;
/** Partes do detalhe na caixa da vista: o desenho fica centrado na âncora da vista. */
export declare function detalhePreventivoPartsOf(p: Project, vp: SheetViewport, lang?: Lang): ViewportParts;
