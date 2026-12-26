import { isPool, materialDoTerrenoParaCena, poolEdgePerimeter, poolOutline, poolTypeOf, poolWaterArea, type Id, type Pool, type PoolType } from '@hestia/model';
import { poolQuantity } from '@hestia/engine';
import { gid, langOf, materialOf, storeyOf, type IfcCtx } from './ifcCtx.ts';
import { addPropertySet, type PropValue } from './ifcProperties.ts';
import { bodyShape, extrudeSolid, localPlacement, normalizePolygon } from './ifcSolids.ts';
import { en, list, OMIT, ref, stepString } from './ifcStep.ts';
import { t } from '../i18n.ts';

/**
 * Piscina no IFC4: um `IFCBUILDINGELEMENTPROXY` por piscina, contido no pavimento do nível, com a caixa extrusada do
 * contorno externo (fundo mais espessura até a borda). O volume de água e os quantitativos vão em `Hestia_Piscina`
 * (item 5); o identificador estável do produto é `pool:<id>` e o pset nativo `Hestia_Element` se anexa por ele.
 *
 * A geometria vem do modelo (contorno paramétrico ou livre), não do kernel: a piscina é exportada sem depender de malha.
 */

function propriedades(c: IfcCtx, pool: Pool, type: PoolType): Array<readonly [string, PropValue]> {
  const q = poolQuantity(c.p, pool);
  return [
    ['TipoPiscina', type.name],
    ['VolumeAgua', q.waterVolume],
    ['AreaRevestimento', q.liningArea],
    ['PerimetroBorda', q.edgePerimeter],
    ['AreaAgua', q.waterArea],
    ['ProfundidadeAgua', q.waterDepth],
  ];
}

/** Escreve a piscina; false quando o nível não existe no arquivo. */
function addPool(c: IfcCtx, poolId: string): boolean {
  const el = c.p.elements[poolId];
  if (!isPool(el)) return false;
  const st = storeyOf(c, el.levelId);
  if (!st) return false;
  const type = poolTypeOf(c.p.poolTypes, el.typeId, langOf(c));
  const outline = poolOutline(el, type);
  const polygon = normalizePolygon([outline]);
  if (polygon.length === 0) return false;
  const bottom = -type.depth - type.boxThickness;
  const height = type.depth + type.boxThickness;
  const solid = extrudeSolid(c.w, polygon, bottom, height);
  const shape = bodyShape(c.w, c.ctx, 'SweptSolid', [solid]);
  const place = localPlacement(c.w, st.place, [0, 0, 0]);
  const proxy = c.w.add('IFCBUILDINGELEMENTPROXY', [
    gid(`pool:${el.id}`),
    OMIT,
    stepString(el.mark || type.name),
    OMIT,
    stepString('PISCINA'),
    ref(place),
    ref(shape),
    OMIT,
    en('ELEMENT'),
  ]);
  c.products?.set(el.id, proxy);
  st.contained.push(proxy);
  // A caixa usa o revestimento; a água entra como constituinte do mesmo produto (o pset já registra o material dela).
  const waterMat = type.waterMaterialId ?? 'mat_agua';
  const nomeDoMaterial = (id: Id): string => materialDoTerrenoParaCena(c.p, id)?.name ?? id;
  if (type.wallMaterialId === waterMat) {
    c.w.add('IFCRELASSOCIATESMATERIAL', [
      gid(`mat:pool:${el.id}`),
      OMIT,
      OMIT,
      OMIT,
      list([ref(proxy)]),
      ref(materialOf(c, type.wallMaterialId)),
    ]);
  } else {
    const constituents = [
      ref(c.w.add('IFCMATERIALCONSTITUENT', [stepString(nomeDoMaterial(type.wallMaterialId)), OMIT, ref(materialOf(c, type.wallMaterialId)), OMIT, OMIT])),
      ref(c.w.add('IFCMATERIALCONSTITUENT', [stepString(nomeDoMaterial(waterMat)), OMIT, ref(materialOf(c, waterMat)), OMIT, OMIT])),
    ];
    const set = c.w.add('IFCMATERIALCONSTITUENTSET', [stepString(type.name), OMIT, list(constituents)]);
    c.w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:pool:${el.id}`), OMIT, OMIT, OMIT, list([ref(proxy)]), ref(set)]);
  }
  const q = poolQuantity(c.p, el);
  addPropertySet(c, `pset:pool:${el.id}`, 'Hestia_Piscina', propriedades(c, el, type), proxy);
  addPropertySet(c, `pset:pool:agua:${el.id}`, 'Hestia_PiscinaAgua', [
    ['Volume', q.waterVolume],
    ['AreaSuperficie', poolWaterArea(el, type)],
    ['AreaContorno', q.planArea],
    ['PerimetroBorda', poolEdgePerimeter(el, type)],
    ['MaterialAgua', c.p.materials[waterMat]?.name ?? waterMat],
  ] as Array<readonly [string, PropValue]>, proxy);
  return true;
}

export function addPools(c: IfcCtx): void {
  const ids = Object.values(c.p.elements)
    .filter(isPool)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
    .map((x) => x.id);
  for (const id of ids) {
    if (!addPool(c, id)) c.avisos?.push(t(langOf(c), 'io_ifc_pool_without_level', { name: c.p.elements[id]?.kind === 'pool' ? (c.p.elements[id] as { mark: string }).mark || id : id }));
  }
}
