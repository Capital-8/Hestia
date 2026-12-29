import { DXF_LAYER_VEGETACAO as LAYER_VEGETACAO, type DxfLineEntity, type DxfPolylineEntity, type DxfSectionGeometry, type DxfSectionItem } from '@hestia/io';
import { plantasDoProjeto, type SectionResult } from '@hestia/engine';
import { graphicsOf, penMm, type CategoryOverride, type Id, type Project } from '@hestia/model';
import { dxfLineWeight } from '@hestia/io';
import { desenhosEmPlanta, frenteDaVegetacao, obterEspecieVegetacao, oclusor, silhuetasPlantaNoCorte, simboloPlanta, temDesenho } from '@hestia/render';

/** Camada do DXF para os símbolos de vegetação em planta. */
export const DXF_LAYER_VEGETACAO = LAYER_VEGETACAO;
/** Cor ACI da camada (verde), a mesma da categoria `vegetacao` na tabela de camadas. */
export const DXF_COR_VEGETACAO = 3;

/** Pena das duas linhas da vegetação no DXF: cor (índice do DXF) e, nas de dentro, a espessura própria. */
export interface PenaDxfDaVegetacao {
  contorno: { color?: number };
  interna: { color?: number; lineWeight?: number };
}

/** Índice de cor do DXF mais próximo (cores básicas). */
function indiceDaCor(cor: string): number {
  const rgb = (c: string): number[] => [1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16));
  const tabela: ReadonlyArray<readonly [number, string]> = [[1, '#ff0000'], [2, '#ffff00'], [3, '#00ff00'], [4, '#00ffff'], [5, '#0000ff'], [6, '#ff00ff'], [7, '#000000'], [8, '#808080'], [9, '#c0c0c0']];
  const alvo = rgb(cor);
  const distancia = (c: string): number => rgb(c).reduce((s, v, i) => s + (v - alvo[i]!) ** 2, 0);
  return [...tabela].sort((a, b) => distancia(a[1]) - distancia(b[1]))[0]![0];
}

export function penaDxfDaVegetacao(p: Project, vista: CategoryOverride | undefined, escala: number): PenaDxfDaVegetacao {
  const tabela = graphicsOf(p).penTable;
  const cor = (key: 'vegetacao.elev' | 'vegetacao.inner'): { color?: number } => {
    const c = vista?.color ?? tabela?.rows[key].color;
    return c ? { color: indiceDaCor(c) } : {};
  };
  return {
    contorno: cor('vegetacao.elev'),
    interna: { ...cor('vegetacao.inner'), ...(tabela ? { lineWeight: dxfLineWeight(penMm(tabela, 'vegetacao.inner', escala) * 100) } : {}) },
  };
}

/**
 * Símbolos de vegetação do nível no DXF: por planta (inserida ou gerada pelo pincel), os anéis da copa com o diâmetro real
 * e os traços (tronco, folhas de palmeira). Sem vegetação no nível: lista vazia, e o arquivo é o de antes. `ocultos` segue
 * a regra das demais categorias (categoria oculta na vista, Hide in View).
 */
export function dxfVegetacaoEntidades(p: Project, levelId: Id, layer: string = DXF_LAYER_VEGETACAO, ocultos?: ReadonlySet<Id>, pena: PenaDxfDaVegetacao = { contorno: {}, interna: {} }): Array<DxfPolylineEntity | DxfLineEntity> {
  const out: Array<DxfPolylineEntity | DxfLineEntity> = [];
  const plantas = plantasDoProjeto(p, levelId, ocultos);
  // Espécies com desenho tirado do modelo 3D: os mesmos traços da tela, sem o que as copas de cima e as paredes cobrem.
  for (const d of desenhosEmPlanta(plantas, 100, frenteDaVegetacao(p, levelId, ocultos))) {
    for (const t of d.visivel.linhas) out.push({ kind: 'polyline', layer, points: t, closed: false, ...pena.contorno });
    for (const t of d.visivel.internas) out.push({ kind: 'polyline', layer, points: t, closed: false, ...pena.interna });
  }
  for (const q of plantas) {
    if (temDesenho(q.especieId)) continue;
    const g = simboloPlanta(obterEspecieVegetacao(q.especieId).simbolo2d, q.at, q.copa, q.giro, q.semente);
    for (const anel of g.aneis) out.push({ kind: 'polyline', layer, points: anel, closed: true, ...pena.contorno });
    for (const t of g.tracos) out.push({ kind: 'polyline', layer, points: t, closed: false, ...pena.interna });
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
  pena: PenaDxfDaVegetacao = { contorno: {}, interna: {} },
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
    // o símbolo antigo vira linhas soltas, para o contorno e os traços levarem cada um a sua pena
    const contorno = v.cena ? v.tracos : v.aneis.map((anel) => [...anel, anel[0]!]);
    const internas = v.cena ? v.internas ?? [] : v.tracos;
    for (const [tracos, estilo] of [[contorno, pena.contorno], [internas, pena.interna]] as const) {
      for (const t of tracos) for (let i = 1; i < t.length; i++) linhas.push({ category: 'vegetacao', a: t[i - 1]!, b: t[i]!, ...estilo });
    }
  }
  return { itens, linhas };
}
