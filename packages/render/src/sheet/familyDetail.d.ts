import { type Project, type SheetViewport } from '@hestia/model';
import { type ViewportParts } from './types.ts';
export type FamilyDetailSource = Extract<SheetViewport['view'], {
    kind: 'familyDetail';
}>;
/** Tamanho do conteúdo (mm de papel) do detalhe na escala dada, com a tabela embaixo; null se não resolve. */
export declare function familyDetailContentMm(p: Project, view: FamilyDetailSource, scale: number): {
    w: number;
    h: number;
} | null;
/** Partes do viewport de detalhe de família, em mm de papel (caixa em `vp.at`, âncora em `viewportAnchor`). */
export declare function familyDetailPartsOf(p: Project, vp: SheetViewport): ViewportParts;
