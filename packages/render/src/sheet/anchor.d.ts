import type { Vec2 } from '@hestia/geom';
import { type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
type ViewLike = Pick<SheetViewport, 'view' | 'scale'> & Partial<Pick<SheetViewport, 'anchorModel'>>;
/**
 * Ponto padrão do modelo que a vista centra na âncora (m): o centro do conteúdo calculado como antes do
 * `anchorModel`. Só é chamado quando o arquivo ainda não tem o campo ou ao gravá-lo na primeira edição.
 */
export declare function defaultViewportModelPoint(p: Project, v: Pick<SheetViewport, 'view' | 'scale'>): Vec2;
/**
 * Ponto do modelo preso à âncora da vista: o `anchorModel` quando gravado; senão o centro padrão do conteúdo. O
 * `fallback` evita recalcular um centro que quem chama já tem em mãos (corte/seção projetada); com `anchorModel`
 * presente ele nem é chamado.
 */
export declare function viewportModelPoint(p: Project, v: ViewLike, fallback?: () => Vec2): Vec2;
/** Ponto do modelo para uma fonte de vista nova, na escala em que vai entrar na prancha. */
export declare function viewportModelPointOfView(p: Project, view: SheetViewSource, scale: number): Vec2;
export {};
