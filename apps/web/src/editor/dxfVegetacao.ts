import { DXF_LAYER_VEGETACAO as LAYER_VEGETACAO, type DxfLineEntity, type DxfPolylineEntity } from '@hestia/io';
import { plantasDoProjeto } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { obterEspecieVegetacao, simboloPlanta } from '@hestia/render';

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
  for (const q of plantasDoProjeto(p, levelId, ocultos)) {
    const g = simboloPlanta(obterEspecieVegetacao(q.especieId).simbolo2d, q.at, q.copa, q.giro, q.semente);
    for (const anel of g.aneis) out.push({ kind: 'polyline', layer, points: anel, closed: true });
    for (const t of g.tracos) out.push({ kind: 'polyline', layer, points: t, closed: false });
  }
  return out;
}
