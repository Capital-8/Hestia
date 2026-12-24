import type { Project, Sheet, SheetViewport, SheetViewSource } from '@hestia/model';
import { type ViewportParts } from './types.ts';
import { type Lang } from '../i18n.ts';
/** Altura das linhas do carimbo e largura da caixa (mm de papel). */
export declare const STAMP_W = 120;
export declare const STAMP_ROW = 8;
export declare const STAMP_HEAD = 12;
export declare const STAMP_H: number;
/** Nome da vista na legenda: nível, corte ou o ponto de vista 3D. Vista sem origem válida fica "Vista inexistente". */
export declare function captionOf(p: Project, view: SheetViewSource, vp: SheetViewport, lang?: Lang): string;
/** Linha de escala da legenda, logo abaixo do nome: "1:50" (ou "ESC 1:50" no perfil de detalhamento). Vista 3D e tabela de papel não têm escala de desenho: "Sem escala". */
export declare function scaleCaptionOf(view: SheetViewSource, vp: SheetViewport, lang?: Lang, detalhamento?: boolean): string;
/** Altura total do carimbo, já contando a tabela de revisões (uma linha por revisão, acima do bloco). */
export declare const stampHeightOf: (s: Pick<Sheet, "revisions">) => number;
/**
 * Moldura, legenda de cada vista e carimbo, em mm de papel. Fica por cima das vistas (o carimbo tem fundo branco e
 * cobre o que estiver sob ele).
 */
export declare function furnitureParts(p: Project, s: Sheet, lang?: Lang): ViewportParts;
