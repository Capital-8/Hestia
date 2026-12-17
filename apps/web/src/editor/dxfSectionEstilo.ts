import { ownerOf } from '@hestia/render';
import type { SectionOrigin } from '@hestia/engine';
import { dxfLineWeight, dxfSectionLayersOf, dxfSectionLineRoleOf, type DxfSectionGeometry } from '@hestia/io';
import { graphicsOf, lineWeightMm, sectionGraphicsOf, type GraphicsCategory, type Project } from '@hestia/model';

/** Categoria gráfica de uma origem do corte, resolvida pelo modelo (`categoriaDoElemento`, via `ownerOf`). */
export function sectionCategoryOf(p: Project, o: SectionOrigin): GraphicsCategory {
  return ownerOf(o, p)?.kind ?? 'wall';
}

/**
 * Largura de linha (centésimos de mm) de cada camada do corte/elevação: o peso da categoria na escala da vista
 * (decisão 0015 §2.7), com a substituição da vista valendo sobre o peso do projeto. Níveis são anotação (0).
 */
export function sectionLineWeightsOf(p: Project, geo: DxfSectionGeometry): Record<string, number> {
  const pg = graphicsOf(p);
  const vg = sectionGraphicsOf(p);
  const out: Record<string, number> = {};
  for (const layer of dxfSectionLayersOf(geo)) {
    const role = dxfSectionLineRoleOf(layer);
    if (role === undefined) continue;
    if (role === 'annotation') {
      out[layer] = 0;
      continue;
    }
    const over = vg.overrides[role.category];
    const base = pg.categories[role.category];
    const weight = role.view === 'cut' ? (over.cutWeight ?? base.cutWeight) : (over.projectionWeight ?? base.projectionWeight);
    out[layer] = dxfLineWeight(lineWeightMm(pg.lineWeights, weight, vg.scale) * 100);
  }
  return out;
}
