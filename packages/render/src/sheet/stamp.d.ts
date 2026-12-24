import type { ProjectStampField, Project, Sheet, StampFieldRef, StampTemplate } from '@hestia/model';
import { type Lang } from '../i18n.ts';
import type { ViewportParts } from './types.ts';
/** Rótulo curto de um campo no idioma (usado também pela interface do editor de carimbo); o criado usa o próprio nome. */
export declare const stampFieldLabel: (key: StampFieldRef, lang?: Lang, fields?: readonly ProjectStampField[]) => string;
/** Linhas e letra para o texto inteiro caber na caixa: primeiro quebra, depois reduz; nada é cortado. */
export declare function wrapStampText(content: string, sizeMm: number, wMm: number, hMm: number): {
    lines: string[];
    sizeMm: number;
};
/** Escalas usadas na prancha, ou "sem escala", quando o carimbo mostra o campo Escala. */
export type ScaleTextOf = (s: Sheet) => string;
/**
 * Acrescenta o carimbo da prancha às partes (fundo, contorno, elementos, tabela de revisões, logotipo).
 * `scaleText` é o resumo das escalas das vistas, usado quando a prancha não tem nota de escala própria.
 */
export declare function stampParts(out: ViewportParts, p: Project, sheet: Sheet, scaleText: string, lang: Lang, tpl?: StampTemplate): void;
/**
 * Prévia do carimbo sozinho, para o editor: o bloco ocupa uma folha do tamanho dele (origem no canto inferior esquerdo
 * do bloco), com os dados da prancha `s` (ou de uma prancha de exemplo). Nada de revisões nem de vistas.
 */
export declare function stampPreviewParts(p: Project, tpl: StampTemplate, s: Sheet, lang?: Lang): ViewportParts;
