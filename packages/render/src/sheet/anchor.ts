import type { Vec2 } from '@hestia/geom';
import { areaPlanOf, sectionLineOf, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import { caixaDaSecaoHorizontalPilar } from '../armaduras/secaoPilar.ts';
import { levelBox } from '../plan/molduraDoNivel.ts';
import { sectionBox } from '../section/highlight.ts';
import { computeSectionCached } from './partsCache.ts';

const finite = (v: Vec2 | undefined): v is Vec2 => v !== undefined && Number.isFinite(v.x) && Number.isFinite(v.y);

const centreOf = (b: { minX: number; minY: number; maxX: number; maxY: number } | null): Vec2 =>
  b ? { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 } : { x: 0, y: 0 };

type ViewLike = Pick<SheetViewport, 'view' | 'scale'> & Partial<Pick<SheetViewport, 'anchorModel'>>;

/**
 * Ponto padrão do modelo que a vista centra na âncora (m): o centro do conteúdo calculado como antes do
 * `anchorModel`. Só é chamado quando o arquivo ainda não tem o campo ou ao gravá-lo na primeira edição.
 */
export function defaultViewportModelPoint(p: Project, v: Pick<SheetViewport, 'view' | 'scale'>): Vec2 {
  const view = v.view;
  if (view.kind === 'plan') return centreOf(levelBox(p, view.levelId));
  if (view.kind === 'areaPlan') {
    const plan = areaPlanOf(p, view.planId);
    return plan ? centreOf(levelBox(p, plan.levelId)) : { x: 0, y: 0 };
  }
  if (view.kind === 'section') {
    const section = p.views.find((x) => x.id === view.sectionId);
    if (!section) return { x: 0, y: 0 };
    if (section.kind === 'columnSection') {
      return centreOf(caixaDaSecaoHorizontalPilar(p, section.columnId ?? '', {
        ...(section.cutOffsetM !== undefined ? { cutOffsetM: section.cutOffsetM } : {}),
        escala: 20,
      }));
    }
    return centreOf(sectionBox(computeSectionCached(p, sectionLineOf(p, section))));
  }
  if (view.kind === 'planoEmergencia') return centreOf(levelBox(p, view.levelId));
  return { x: 0, y: 0 };
}

/**
 * Ponto do modelo preso à âncora da vista: o `anchorModel` quando gravado; senão o centro padrão do conteúdo. O
 * `fallback` evita recalcular um centro que quem chama já tem em mãos (corte/seção projetada); com `anchorModel`
 * presente ele nem é chamado.
 */
export function viewportModelPoint(
  p: Project,
  v: ViewLike,
  fallback?: () => Vec2,
): Vec2 {
  if (finite(v.anchorModel)) return v.anchorModel;
  return fallback ? fallback() : defaultViewportModelPoint(p, v);
}

/** Ponto do modelo para uma fonte de vista nova, na escala em que vai entrar na prancha. */
export function viewportModelPointOfView(p: Project, view: SheetViewSource, scale: number): Vec2 {
  return defaultViewportModelPoint(p, { view, scale });
}
