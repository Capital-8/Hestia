import type { Layer } from '@hestia/model';
import { gid, langOf, materialOf, type IfcCtx } from './ifcCtx.ts';
import { list, num, OMIT, ref, stepString } from './ifcStep.ts';
import { t } from '../i18n.ts';

/*
 * Camadas na vista declarada: um `IfcMaterialConstituentSet` com um `IfcMaterialConstituent` por camada, na ordem do tipo
 * (parede: face externa → interna; laje, piso, forro e telhado: de cima para baixo) e com nome único; a espessura de cada
 * uma vai num `IfcPhysicalComplexQuantity` (`Discrimination` "layer", mesmo nome do constituinte, `IfcQuantityLength`
 * "Width") do conjunto de quantidades das camadas. Camada de espessura zero (membrana) não entra, como antes.
 */

const CONJUNTO_DAS_CAMADAS = 'Hestia_LayerQuantities';

export interface CamadaEscrita {
  nome: string;
  espessura: number;
}

export interface ConjuntoDeCamadas {
  id: number;
  camadas: readonly CamadaEscrita[];
}

export function conjuntoDeCamadas(c: IfcCtx, nome: string, layers: readonly Layer[]): ConjuntoDeCamadas | null {
  const positivas = layers.filter((l) => l.thickness > 0);
  if (positivas.length === 0) return null;
  const usados = new Set<string>();
  const camadas: CamadaEscrita[] = [];
  const constituintes = positivas.map((l) => {
    const base = c.p.materials[l.materialId]?.name ?? t(langOf(c), 'io_ifc_material_undefined');
    let unico = base;
    for (let n = 2; usados.has(unico); n++) unico = `${base} ${n}`;
    usados.add(unico);
    camadas.push({ nome: unico, espessura: l.thickness });
    return c.w.add('IFCMATERIALCONSTITUENT', [stepString(unico), OMIT, ref(materialOf(c, l.materialId)), OMIT, OMIT]);
  });
  const id = c.w.add('IFCMATERIALCONSTITUENTSET', [stepString(nome), OMIT, list(constituintes.map(ref))]);
  return { id, camadas };
}

/** `IfcRelAssociatesMaterial` do conjunto aos produtos, que ficam com as espessuras a escrever. */
export function associarCamadas(c: IfcCtx, chave: string, conjunto: ConjuntoDeCamadas, produtos: readonly number[]): void {
  c.w.add('IFCRELASSOCIATESMATERIAL', [gid(chave), OMIT, OMIT, OMIT, list(produtos.map(ref)), ref(conjunto.id)]);
  for (const produto of produtos) (c.camadas ??= new Map()).set(produto, conjunto.camadas);
}

/**
 * Um conjunto de quantidades por produto com camadas, com a espessura de cada uma. É um conjunto próprio: nos conjuntos
 * padrão (`Qto_*`) só entram os nomes de quantidade previstos para a classe (QTY001), e o nome aqui é o da camada.
 */
export function addEspessurasDasCamadas(c: IfcCtx): void {
  for (const [produto, camadas] of [...(c.camadas ?? [])].sort(([a], [b]) => a - b)) {
    const quantidades = camadas.map(({ nome, espessura }) => {
      const largura = c.w.add('IFCQUANTITYLENGTH', [stepString('Width'), OMIT, OMIT, num(espessura), OMIT]);
      return c.w.add('IFCPHYSICALCOMPLEXQUANTITY', [stepString(nome), OMIT, list([ref(largura)]), stepString('layer'), OMIT, OMIT]);
    });
    const chave = `camadas:${produto}`;
    const set = c.w.add('IFCELEMENTQUANTITY', [gid(chave), OMIT, stepString(CONJUNTO_DAS_CAMADAS), OMIT, stepString('BaseQuantities'), list(quantidades.map(ref))]);
    c.w.add('IFCRELDEFINESBYPROPERTIES', [gid(`${chave}:rel`), OMIT, OMIT, OMIT, list([ref(produto)]), ref(set)]);
  }
}
