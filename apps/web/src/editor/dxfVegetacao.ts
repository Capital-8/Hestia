import { DXF_LAYER_VEGETACAO as LAYER_VEGETACAO, type DxfLineEntity, type DxfPolylineEntity, type DxfSectionGeometry, type DxfSectionItem } from '@hestia/io';
import { plantasDoProjeto, type SectionResult } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { desenhosEmPlanta, frenteDaVegetacao, obterEspecieVegetacao, oclusor, silhuetasPlantaNoCorte, simboloPlanta, temDesenho } from '@hestia/render';

/** Camada do DXF para os símbolos de vegetação em planta. */
export const DXF_LAYER_VEGETACAO = LAYER_VEGETACAO;
/** Cor ACI da camada (verde), a mesma da categoria `vegetacao` na tabela de camadas. */
export const DXF_COR_VEGETACAO = 3;

/**
 * Símbolos de vegetação do nível no DXF: por planta (inserida ou gerada pelo pincel), os anéis da copa com o diâmetro real
 * e os traços (tronco, folhas de palmeira). Sem vegetação no nível: lista vazia, e o arquivo é o de antes. `ocultos` segue
 * a regra das demais categorias (categoria oculta na vista, Hide in View).
 */
export function dxfVegetacaoEntidades(p: Project, levelId: Id, layer: string = DXF_LAYER_VEGETACAO, ocultos?: ReadonlySet<Id>): Array<DxfPolylineEntity | DxfLineEntity> {
  const out: Array<DxfPolylineEntity | DxfLineEntity> = [];
  const plantas = plantasDoProjeto(p, levelId, ocultos);
  // Espécies com desenho tirado do modelo 3D: os mesmos traços da tela, sem o que as copas de cima e as paredes cobrem.
  for (const d of desenhosEmPlanta(plantas, 100, frenteDaVegetacao(p, levelId, ocultos))) {
    for (const t of d.visivel.linhas) out.push({ kind: 'polyline', layer, points: t, closed: false });
  }
  for (const q of plantas) {
    if (temDesenho(q.especieId)) continue;
    const g = simboloPlanta(obterEspecieVegetacao(q.especieId).simbolo2d, q.at, q.copa, q.giro, q.semente);
    for (const anel of g.aneis) out.push({ kind: 'polyline', layer, points: anel, closed: true });
    for (const t of g.tracos) out.push({ kind: 'polyline', layer, points: t, closed: false });
  }
  return out;
}

/**
 * Vegetação no corte/elevação: a mesma geometria da tela. As espécies com desenho tirado do modelo 3D saem em linhas,
 * já sem o que as plantas da frente e a construção da frente (o cortado, o visto além e os vãos) escondem.
 */
export function dxfVegetacaoNoCorte(
  p: Project,
  section: SectionResult,
  visivel: boolean,
  ocultos: ReadonlySet<Id>,
  cortado: readonly DxfSectionItem[],
  escala: number,
): { itens: DxfSectionItem[]; linhas: NonNullable<DxfSectionGeometry['lines']> } {
  const itens: DxfSectionItem[] = [];
  const linhas: NonNullable<DxfSectionGeometry['lines']> = [];
  if (!visivel) return { itens, linhas };
  const vistos = [...section.beyond, ...section.openings.filter((o) => !ocultos.has(o.openingId))];
  const predios = [
    ...cortado.flatMap((i) => i.polygons.map((poly) => ({ depth: 0, oclusor: oclusor(poly) }))),
    ...vistos.flatMap((b) => b.polygons.map((poly) => ({ depth: b.depth, oclusor: oclusor(poly) }))),
  ];
  for (const v of silhuetasPlantaNoCorte(p, section, ocultos, { predios, escala })) {
    if (v.aneis.length > 0) itens.push({ category: 'vegetacao', polygons: v.aneis.map((ring) => [ring]) });
    if (!v.cena) continue;
    for (const t of v.tracos) for (let i = 1; i < t.length; i++) linhas.push({ category: 'vegetacao', a: t[i - 1]!, b: t[i]! });
  }
  return { itens, linhas };
}
