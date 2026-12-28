import { semFrestas, type SectionOrigin, type SectionRegion } from '@hestia/engine';
import { union } from '@hestia/geom';
import { DXF_SECTION_LAYER_SILHOUETTE, dxfLayerCanonical, dxfLayerOfMaterial, dxfLayersOf, dxfLineRoleOf, dxfLineWeight, dxfSectionLayersOf, dxfSectionLineRoleOf, type DxfLevelGeometry, type DxfPolygons as DxfPolys, type DxfSectionGeometry, type DxfSectionItem } from '@hestia/io';
import { camadasDaRegiao, pecasPorPoligono, type PecaDeCamada } from '@hestia/render';
import { divisaCabeNoPapel, espessuraDoPoligono, graphicsOf, lineWeightMm, penDaCamada, penKeysOfCategory, penMm, PEN_LAYERED, planGraphicsOf, sectionGraphicsOf, type CategoryOverride, type GraphicsCategory, type Id, type PenLayered, type PenLayerKey, type PenTable, type Project, type ProjectGraphics } from '@hestia/model';

/** Larguras de linha do DXF pela tabela única de penas (o mesmo cálculo da tela e do PDF). */

/**
 * Largura (mm de papel) de uma categoria na vista: a exceção da vista (peso 1 a 16) vale sobre tudo; sem ela, a tabela única
 * de penas (quando o projeto tem uma) e, no projeto antigo, o peso da categoria na tabela de 16 pesos.
 */
function larguraDaCategoria(pg: ProjectGraphics, over: CategoryOverride, category: GraphicsCategory, view: 'cut' | 'projection', scale: number, vista: 'view' | 'elev' = 'view'): number {
  const exc = view === 'cut' ? over.cutWeight : over.projectionWeight;
  if (pg.penTable && exc === undefined) {
    const k = penKeysOfCategory(category);
    return penMm(pg.penTable, view === 'cut' ? k.cut : k[vista], scale);
  }
  const base = pg.categories[category];
  return lineWeightMm(pg.lineWeights, exc ?? (view === 'cut' ? base.cutWeight : base.projectionWeight), scale);
}

const porLargura = <T extends { lineWeight?: number }>(a: T, b: T): number => (a.lineWeight ?? 0) - (b.lineWeight ?? 0);

/** Os polígonos de uma região separados pela pena da camada (a mais grossa das funções presentes), sem a divisa que não cabe. */
function porPena(table: PenTable, scale: number, polygons: DxfPolys, pecas: PecaDeCamada[][]): Array<{ key?: PenLayerKey; polygons: DxfPolys }> {
  const grupos = new Map<PenLayerKey | undefined, DxfPolys>();
  polygons.forEach((poly, i) => {
    let key: PenLayerKey | undefined;
    for (const q of pecas[i] ?? []) {
      const k = penDaCamada(table, q.el, [q.funcao])!;
      if (!key || penMm(table, k, scale) > penMm(table, key, scale)) key = k;
    }
    if (key && !divisaCabeNoPapel(espessuraDoPoligono(poly), scale, penMm(table, key, scale))) return;
    grupos.set(key, [...(grupos.get(key) ?? []), poly]);
  });
  return [...grupos].map(([key, lista]) => ({ ...(key ? { key } : {}), polygons: lista }));
}

/**
 * Tabela de penas na planta: cada divisa de camada com a espessura da função dela (código 370), das finas para as grossas, e sem
 * a que não cabe no papel, como na tela e no PDF. Projeto sem a tabela: nada muda.
 */
export function clustersComPenas(p: Project, scale: number, clusters: DxfLevelGeometry['clusters'], walls: Parameters<typeof camadasDaRegiao>[1]): DxfLevelGeometry['clusters'] {
  const tabela = graphicsOf(p).penTable;
  if (!tabela) return clusters;
  return clusters.map((c) => ({
    ...c,
    regions: c.regions.flatMap((r) => {
      const ids = (c as { wallIds?: Id[] }).wallIds ?? [];
      const pecas = camadasDaRegiao(p, walls, ids, r.materialId, r.polygons as Parameters<typeof camadasDaRegiao>[4]);
      return porPena(tabela, scale, r.polygons, pecas).map((g) => ({ materialId: r.materialId, polygons: g.polygons, ...(g.key ? { lineWeight: dxfLineWeight(penMm(tabela, g.key, scale) * 100) } : {}) }));
    }).sort(porLargura),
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
  // Tabela de penas: a camada de material da parede leva a mais grossa das suas divisas; cada entidade leva a própria.
  const daParede = new Map<string, number>();
  if (pg.penTable) {
    for (const c of geo.clusters) for (const r of c.regions) {
      if (r.lineWeight === undefined) continue;
      const camada = dxfLayerCanonical(dxfLayerOfMaterial(p.materials[r.materialId]?.name ?? r.materialId));
      daParede.set(camada, Math.max(daParede.get(camada) ?? 0, r.lineWeight));
    }
  }
  for (const layer of dxfLayersOf(p, geo)) {
    const role = dxfLineRoleOf(layer);
    if (role === undefined) continue;
    const daCamada = daParede.get(dxfLayerCanonical(layer));
    if (daCamada !== undefined) {
      out[layer] = daCamada;
      continue;
    }
    if (pg.penTable && role === 'annotation') {
      out[layer] = dxfLineWeight(penMm(pg.penTable, 'dim', vg.scale) * 100);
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
    // Na tabela de penas, o que se vê no corte usa a linha de elevação; o contorno externo (só sem corte) também.
    const vista = pg.penTable && layer === DXF_SECTION_LAYER_SILHOUETTE ? 'projection' : role.view;
    out[layer] = dxfLineWeight(larguraDaCategoria(pg, vg.overrides[role.category], role.category, vista, vg.scale, 'elev') * 100);
  }
  return out;
}


/**
 * Espessura própria (centésimos de mm, código 370) de uma entidade na camada comum, pela tabela de penas: porta e janela dividem a
 * camada de vãos mas podem ter valores diferentes. Sem tabela no projeto, `undefined` (vale a da camada, como sempre).
 */
export function larguraDaEntidade(p: Project, overrides: Record<GraphicsCategory, CategoryOverride>, category: GraphicsCategory, view: 'cut' | 'projection', scale: number, vista: 'view' | 'elev' = 'view'): number | undefined {
  const pg = graphicsOf(p);
  return pg.penTable ? dxfLineWeight(larguraDaCategoria(pg, overrides[category], category, view, scale, vista) * 100) : undefined;
}

const emCamadas = (c: GraphicsCategory): PenLayered | undefined => (PEN_LAYERED as readonly string[]).includes(c) ? (c as PenLayered) : undefined;

/**
 * Itens do corte pela tabela de penas: nos elementos compostos, cada divisa com a espessura da função e o contorno de fora de
 * cada elemento com a de cortado dele (`fechar`, por último). Sem tabela, a região segue como um item só.
 */
export function penasDoCorteDxf(p: Project, overrides: Record<GraphicsCategory, CategoryOverride>, scale: number, categoria: (o: SectionOrigin) => GraphicsCategory, visivel: (o: SectionOrigin) => boolean): {
  regiao: (r: SectionRegion, category: GraphicsCategory, polygons: SectionRegion['polygons']) => DxfSectionItem[];
  fechar: () => DxfSectionItem[];
} {
  const tabela = graphicsOf(p).penTable;
  const contornos = new Map<PenLayered, Array<SectionRegion['polygons']>>();
  return {
    regiao(r, category, polygons) {
      if (!tabela) return [{ category, polygons }];
      for (const part of r.parts ?? []) {
        const el = emCamadas(categoria(part.origin));
        if (el && visivel(part.origin)) contornos.set(el, [...(contornos.get(el) ?? []), part.polygons]);
      }
      const pecas = (r.camadas ?? []).flatMap((c): PecaDeCamada[] => {
        const el = emCamadas(categoria(c.origin));
        return el && visivel(c.origin) ? [{ el, funcao: c.funcao, poly: c.polygon }] : [];
      });
      if (pecas.length === 0) return [{ category, polygons }];
      return porPena(tabela, scale, polygons as DxfPolys, pecasPorPoligono(polygons, pecas)).map((g) => (g.key
        ? { category: g.key.slice(0, g.key.indexOf('.')) as PenLayered, polygons: g.polygons, lineWeight: dxfLineWeight(penMm(tabela, g.key, scale) * 100) }
        : { category, polygons: g.polygons })).sort(porLargura);
    },
    fechar() {
      return [...contornos].map(([el, polys]): DxfSectionItem => ({ category: el, polygons: semFrestas(union(...polys)), lineWeight: larguraDaEntidade(p, overrides, el, 'cut', scale)! })).sort(porLargura);
    },
  };
}
