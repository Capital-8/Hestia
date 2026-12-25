import type { Id, Layer } from '@hestia/model';
import { gid, langOf, materialOf, type IfcCtx } from './ifcCtx.ts';
import { list, num, OMIT, ref, stepString } from './ifcStep.ts';
import { t } from '../i18n.ts';

/*
 * Camadas na vista declarada: um `IfcMaterialConstituentSet` com um `IfcMaterialConstituent` por camada, na ordem do tipo
 * (parede: face externa → interna; laje, piso, forro e telhado: de cima para baixo) e com nome único; a espessura de cada
 * uma vai num `IfcPhysicalComplexQuantity` (`Discrimination` "layer", mesmo nome do constituinte, `IfcQuantityLength`
 * "Width") dentro da quantidade base do elemento. Camada de espessura zero (membrana) não entra, como antes.
 */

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

/** `IfcRelAssociatesMaterial` do conjunto aos produtos, que passam a dever a espessura das camadas na quantidade base. */
export function associarCamadas(c: IfcCtx, chave: string, conjunto: ConjuntoDeCamadas, produtos: readonly number[]): void {
  c.w.add('IFCRELASSOCIATESMATERIAL', [gid(chave), OMIT, OMIT, OMIT, list(produtos.map(ref)), ref(conjunto.id)]);
  for (const produto of produtos) (c.camadas ??= new Map()).set(produto, conjunto.camadas);
}

/** Quantidades complexas das camadas do produto (uma vez só: quem as recebe as tira da pendência). */
export function quantidadesDasCamadas(c: IfcCtx, produto: number): number[] {
  const camadas = c.camadas?.get(produto);
  if (!camadas) return [];
  c.camadas!.delete(produto);
  return camadas.map(({ nome, espessura }) => {
    const largura = c.w.add('IFCQUANTITYLENGTH', [stepString('Width'), OMIT, OMIT, num(espessura), OMIT]);
    return c.w.add('IFCPHYSICALCOMPLEXQUANTITY', [stepString(nome), OMIT, list([ref(largura)]), stepString('layer'), OMIT, OMIT]);
  });
}

const CONJUNTO_BASE: Record<string, string> = {
  IFCWALL: 'Qto_WallBaseQuantities',
  IFCSLAB: 'Qto_SlabBaseQuantities',
  IFCCOVERING: 'Qto_CoveringBaseQuantities',
  IFCROOF: 'Qto_RoofBaseQuantities',
};

/** Produtos com camadas e sem quantidade base (águas de telhado, por exemplo) ganham uma só com as espessuras. */
export function addCamadasPendentes(c: IfcCtx): void {
  if (!c.camadas || c.camadas.size === 0) return;
  const classes = new Map<number, string>();
  for (const linha of c.w.written) {
    const m = /^#(\d+)=(IFCWALL|IFCSLAB|IFCCOVERING|IFCROOF)\(/.exec(linha);
    if (m) classes.set(Number(m[1]), m[2]!);
  }
  for (const produto of [...c.camadas.keys()].sort((a, b) => a - b)) {
    const nome = CONJUNTO_BASE[classes.get(produto) ?? ''];
    if (!nome) continue;
    const chave: Id = `camadas:${produto}`;
    const set = c.w.add('IFCELEMENTQUANTITY', [gid(chave), OMIT, stepString(nome), OMIT, stepString('BaseQuantities'), list(quantidadesDasCamadas(c, produto).map(ref))]);
    c.w.add('IFCRELDEFINESBYPROPERTIES', [gid(`${chave}:rel`), OMIT, OMIT, OMIT, list([ref(produto)]), ref(set)]);
  }
}
