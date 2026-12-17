import { dxfLayerCanonical, dxfLayerOfMaterial, dxfLayersOf, dxfLineRoleOf, dxfLineWeight, dxfSectionLayersOf, dxfSectionLineRoleOf, type DxfLevelGeometry, type DxfSectionGeometry } from '@hestia/io';
import { divisaCabeNoPapel, espessuraDoPoligono, graphicsOf, lineWeightMm, materiaisDeEstrutura, penKeysOfCategory, penMm, planGraphicsOf, sectionGraphicsOf, type CategoryOverride, type GraphicsCategory, type Id, type PenKey, type Project, type ProjectGraphics } from '@hestia/model';

/** Larguras de linha do DXF pela tabela única de penas (o mesmo cálculo da tela e do PDF). */

/**
 * Largura (mm de papel) de uma categoria na vista: a exceção da vista (peso 1 a 16) vale sobre tudo; sem ela, a tabela única
 * de penas (quando o projeto tem uma) e, no projeto antigo, o peso da categoria na tabela de 16 pesos.
 */
function larguraDaCategoria(pg: ProjectGraphics, over: CategoryOverride, category: GraphicsCategory, view: 'cut' | 'projection', scale: number): number {
  const exc = view === 'cut' ? over.cutWeight : over.projectionWeight;
  if (pg.penTable && exc === undefined) {
    const k = penKeysOfCategory(category);
    return penMm(pg.penTable, view === 'cut' ? k.cut : k.view, scale);
  }
  const base = pg.categories[category];
  return lineWeightMm(pg.lineWeights, exc ?? (view === 'cut' ? base.cutWeight : base.projectionWeight), scale);
}

/**
 * Tabela única de penas: a divisa de uma camada de parede que não cabe no papel (mais fina que as duas linhas) não sai, como na
 * tela e no PDF. Projeto sem a tabela: nada muda.
 */
export function clustersSemDivisaFina(p: Project, scale: number, clusters: DxfLevelGeometry['clusters']): DxfLevelGeometry['clusters'] {
  const tabela = graphicsOf(p).penTable;
  if (!tabela) return clusters;
  const estrutura = materiaisDeEstrutura(p);
  return clusters.map((c) => ({
    ...c,
    regions: c.regions.map((r) => {
      const mm = penMm(tabela, estrutura.has(r.materialId) ? 'wall.structure' : 'wall.finish', scale);
      return { ...r, polygons: r.polygons.filter((poly) => divisaCabeNoPapel(espessuraDoPoligono(poly), scale, mm)) };
    }),
  }));
}

/**
 * Largura de linha (centésimos de mm) de cada camada da planta: o peso da categoria na escala da vista (decisão 0015 §2
 * item 7). Corte e projeção usam o peso próprio; a substituição da vista (`overrides[cat].cutWeight` e `projectionWeight`)
 * vale sobre o do projeto. A escala da vista entra pela tabela `lineWeightMm`. Marcas de escada saem com 0.
 */
export function lineWeightsOf(p: Project, levelId: Id, geo: DxfLevelGeometry, planId?: Id): Record<string, number> {
  const pg = graphicsOf(p);
  const vg = planGraphicsOf(p, levelId, planId);
  const out: Record<string, number> = {};
  // Tabela única de penas: as camadas de material da parede levam a linha de estrutura ou de revestimento, como a tela e o PDF.
  const linhaDaCamada = new Map<string, PenKey>();
  if (pg.penTable) {
    const estrutura = materiaisDeEstrutura(p);
    for (const c of geo.clusters) for (const r of c.regions) {
      const camada = dxfLayerCanonical(dxfLayerOfMaterial(p.materials[r.materialId]?.name ?? r.materialId));
      if (linhaDaCamada.get(camada) !== 'wall.structure') linhaDaCamada.set(camada, estrutura.has(r.materialId) ? 'wall.structure' : 'wall.finish');
    }
  }
  for (const layer of dxfLayersOf(p, geo)) {
    const role = dxfLineRoleOf(layer);
    if (role === undefined) continue;
    const chave = pg.penTable ? (linhaDaCamada.get(dxfLayerCanonical(layer)) ?? (role === 'annotation' ? 'dim' : undefined)) : undefined;
    if (pg.penTable && chave) {
      out[layer] = dxfLineWeight(penMm(pg.penTable, chave, vg.scale) * 100);
      continue;
    }
    if (role === 'annotation') {
      out[layer] = 0;
      continue;
    }
    out[layer] = dxfLineWeight(larguraDaCategoria(pg, vg.overrides[role.category], role.category, role.view, vg.scale) * 100);
  }
  return out;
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
      out[layer] = pg.penTable ? dxfLineWeight(penMm(pg.penTable, 'dim', vg.scale) * 100) : 0;
      continue;
    }
    out[layer] = dxfLineWeight(larguraDaCategoria(pg, vg.overrides[role.category], role.category, role.view, vg.scale) * 100);
  }
  return out;
}


/**
 * Espessura própria (centésimos de mm, código 370) de uma entidade na camada comum, pela tabela de penas: porta e janela dividem a
 * camada de vãos mas podem ter valores diferentes. Sem tabela no projeto, `undefined` (vale a da camada, como sempre).
 */
export function larguraDaEntidade(p: Project, overrides: Record<GraphicsCategory, CategoryOverride>, category: GraphicsCategory, view: 'cut' | 'projection', scale: number): number | undefined {
  const pg = graphicsOf(p);
  return pg.penTable ? dxfLineWeight(larguraDaCategoria(pg, overrides[category], category, view, scale) * 100) : undefined;
}

/** Espessura própria (370) e polígonos que cabem de uma região de parede no corte: estrutura ou revestimento. Sem tabela, o item segue como veio. */
export function paredeNoCorte<P extends ReadonlyArray<ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>>>(p: Project, materialId: string, polygons: P, scale: number): { polygons: P; lineWeight?: number } {
  const tabela = graphicsOf(p).penTable;
  if (!tabela) return { polygons };
  const mm = penMm(tabela, materiaisDeEstrutura(p).has(materialId) ? 'wall.structure' : 'wall.finish', scale);
  return { polygons: polygons.filter((poly) => divisaCabeNoPapel(espessuraDoPoligono(poly), scale, mm)) as unknown as P, lineWeight: dxfLineWeight(mm * 100) };
}
