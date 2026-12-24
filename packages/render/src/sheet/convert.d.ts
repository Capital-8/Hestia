import type { Vec2 } from '@hestia/geom';
import type { PlanDrawList, PlanTheme } from '../plan/types.ts';
import type { SheetPoint, ViewportParts } from './types.ts';
import type { SheetViewport } from '@hestia/model';
type VpBox = Pick<SheetViewport, 'at' | 'size' | 'scale'> & Partial<Pick<SheetViewport, 'offset' | 'anchor'>>;
type ToPaperBox = Pick<SheetViewport, 'at' | 'size'> & Partial<Pick<SheetViewport, 'offset' | 'anchor'>>;
/**
 * Conversão do mundo (m) e das listas de desenho da tela para a folha (mm de papel). A vista é montada com zoom
 * `1e6 / escala`, de modo que 1 mm de papel vale 1000 px: a largura de linha vira `px / 1000` sem o mínimo de 1 px do
 * `paperMmToPx`, e a escala da vista (1:S) sai certa sem outra conta.
 */
export declare const SHEET_PX_PER_MM = 1000;
/** Altura padrão do texto de rótulos sem tamanho próprio (mm de papel). */
export declare const LABEL_MM = 2.5;
/** Centro da caixa do conteúdo, no mundo: a vista é centrada nele (a prancha não tem deslocamento de vista). */
export interface ViewMapping {
    /** Zoom da lista de desenho: px por metro. */
    zoom: number;
    /** Caixa da vista na tela (px), igual à caixa de papel × SHEET_PX_PER_MM. */
    width: number;
    height: number;
    cx: number;
    cy: number;
    /** mm de papel por metro. */
    k: number;
}
export declare function viewMappingOf(v: Pick<VpBox, 'size' | 'scale'>, centre: Vec2): ViewMapping;
/**
 * Mundo → folha: o centro do desenho cai na âncora da vista (mm de papel). A âncora é o que permite redimensionar a
 * caixa sem mover o desenho; sem ela, vale o centro da caixa mais o `offset` (arquivos antigos).
 */
export declare const toPaper: (vp: ToPaperBox, m: ViewMapping) => (q: Vec2) => SheetPoint;
/** Converte a lista de desenho (mundo + px) para as partes da folha (mm de papel). `theme` dá a cor do texto. */
export declare function partsOf(list: PlanDrawList, to: (q: Vec2) => SheetPoint, theme: PlanTheme): ViewportParts;
export {};
