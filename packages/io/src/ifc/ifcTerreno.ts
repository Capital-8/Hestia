import {
  isTerrain,
  isTerrainRegion,
  materialDaRegiaoNoRender,
  materialDoTerrenoNoRender,
  materialDoTerrenoParaCena,
  type Id,
  type Project,
  type Terrain,
  type TerrainRegion,
} from '@hestia/model';
import { gid, langOf, materialOf, type IfcCtx } from './ifcCtx.ts';
import { faceSetOf, tessellatedShape } from './ifcGeneric.ts';
import { localPlacement } from './ifcSolids.ts';
import { en, list, num, OMIT, ref, stepString } from './ifcStep.ts';
import type { IfcGeometry, IfcTerrenoGeo, IfcTerrenoParteGeo } from './ifcTypes.ts';
import { t } from '../i18n.ts';

/**
 * Terreno no IFC4 (A.7 do plano do terreno): um `IFCGEOGRAPHICELEMENT` de tipo `TERRAIN` por terreno, com a malha da superfície PROPOSTA (sem saia nem
 * base) em `IFCTRIANGULATEDFACESET`, contido no `IFCSITE` (e não num pavimento). A malha vem do kernel (consulta `terreno_malha`) já resolvida em
 * `geo.terrenos`; este módulo não calcula geometria. Quando o montador entrega `partes` separadas por `regiaoId`, cada região recebe seu próprio face set,
 * estilo de superfície (`IFCSTYLEDITEM`) e associação de material (`IFCMATERIAL` / `IFCMATERIALCONSTITUENTSET`). As cotas saem como no projeto (z do projeto,
 * como as dos pavimentos); a altitude real da cota 0 vai em `RefElevation` do `IFCSITE`. Sem `geo.terrenos` (kernel não pronto) o terreno NÃO sai e o
 * exportador avisa, sem falhar.
 */

/** Aviso de exportação: o terreno ficou fora do arquivo porque o kernel não deu a malha. */
export function avisoTerrenoSemKernel(c: IfcCtx, nome: string): void {
  c.avisos?.push(t(langOf(c), 'io_ifc_terrain_without_kernel', { name: nome }));
}

const porOrdemEId = (a: Terrain, b: Terrain): number => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Agrupa partes da superfície pelo `regiaoId` e ordena deterministicamente: base (`null`) primeiro, regiões por `(order, id)`. */
function agruparPartes(c: IfcCtx, partes: readonly IfcTerrenoParteGeo[]): IfcTerrenoParteGeo[] {
  const porRegiao = new Map<Id | null, { positions: number[]; indices: number[] }>();
  for (const parte of partes) {
    const key = parte.regiaoId ?? null;
    let acc = porRegiao.get(key);
    if (!acc) {
      acc = { positions: [], indices: [] };
      porRegiao.set(key, acc);
    }
    const base = acc.positions.length / 3;
    for (const v of parte.mesh.positions) acc.positions.push(v);
    for (const i of parte.mesh.indices) acc.indices.push(i + base);
  }
  const ordem = (id: Id): number => {
    const e = c.p.elements[id];
    return isTerrainRegion(e) ? e.order : Number.MAX_SAFE_INTEGER;
  };
  return [...porRegiao.entries()]
    .sort(([a], [b]) => {
      if (a === b) return 0;
      if (a === null) return -1;
      if (b === null) return 1;
      return ordem(a) - ordem(b) || (a < b ? -1 : a > b ? 1 : 0);
    })
    .map(([regiaoId, mesh]) => ({ regiaoId, mesh }));
}

function resolverMaterialDaParte(c: IfcCtx, tn: Terrain, regiaoId: Id | null): { materialId: Id; regiao: TerrainRegion | null } {
  if (regiaoId === null) return { materialId: materialDoTerrenoNoRender(c.p, tn), regiao: null };
  const rg = c.p.elements[regiaoId];
  if (isTerrainRegion(rg)) return { materialId: materialDaRegiaoNoRender(c.p, rg), regiao: rg };
  return { materialId: materialDoTerrenoNoRender(c.p, tn), regiao: null };
}

function nomeConstituinte(c: IfcCtx, tn: Terrain, rg: TerrainRegion | null, materialId: Id, usados: Set<string>): string {
  const matNome = materialDoTerrenoParaCena(c.p, materialId)?.name ?? t(langOf(c), 'io_ifc_material_undefined');
  const base = rg ? (rg.name?.trim() || matNome) : (tn.name?.trim() ? `${tn.name} - ${matNome}` : matNome);
  let nome = base;
  if (usados.has(nome)) {
    nome = rg ? `${base} (${rg.id})` : `${base} (${tn.id})`;
  }
  usados.add(nome);
  return nome;
}

/** `RefElevation` do `IFCSITE`: a altitude real da cota 0 do projeto (`localizacao.cotaZero`); sem localização fica omitida. */
export const refElevationDoSitio = (p: Project): string => (p.localizacao ? num(p.localizacao.cotaZero) : OMIT);

/** Terrenos do projeto como `IFCGEOGRAPHICELEMENT` (`TERRAIN`) sob o `IFCSITE` (`site`: id e colocação); sem malha do kernel, só o aviso. */
export function addTerrenos(c: IfcCtx, geo: IfcGeometry, site: { id: number; place: number }): void {
  const terrenos = Object.values(c.p.elements).filter(isTerrain).sort(porOrdemEId);
  if (terrenos.length === 0) return;
  const geomMap = new Map((geo.terrenos ?? []).map((m) => [m.terrenoId, m] as const));
  const escritos: number[] = [];
  for (const tn of terrenos) {
    const geom: IfcTerrenoGeo | undefined = geomMap.get(tn.id);
    if (!geom) {
      avisoTerrenoSemKernel(c, tn.name || tn.id);
      continue;
    }
    const partes = geom.partes && geom.partes.length > 0 ? agruparPartes(c, geom.partes) : [{ regiaoId: null, mesh: geom.mesh }];
    const faceSets: number[] = [];
    const constituintes: Array<{ nome: string; materialId: Id }> = [];
    const usados = new Set<string>();
    for (const parte of partes) {
      const fs = faceSetOf(c.w, parte.mesh, 0);
      if (fs === null) continue;
      const { materialId, regiao } = resolverMaterialDaParte(c, tn, parte.regiaoId);
      faceSets.push(fs);
      c.itemStyles?.push({ item: fs, materialId });
      constituintes.push({ nome: nomeConstituinte(c, tn, regiao, materialId, usados), materialId });
    }
    if (faceSets.length === 0) {
      avisoTerrenoSemKernel(c, tn.name || tn.id);
      continue;
    }
    const place = localPlacement(c.w, site.place, [0, 0, 0]);
    const shape = tessellatedShape(c.w, c.ctx, faceSets.length === 1 ? faceSets[0]! : faceSets);
    const produto = c.w.add('IFCGEOGRAPHICELEMENT', [gid(`terreno:${tn.id}`), OMIT, stepString(tn.name || tn.id), OMIT, OMIT, ref(place), ref(shape), OMIT, en('TERRAIN')]);
    c.products?.set(tn.id, produto);
    escritos.push(produto);

    if (constituintes.length === 1) {
      c.w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:terreno:${tn.id}`), OMIT, OMIT, OMIT, list([ref(produto)]), ref(materialOf(c, constituintes[0]!.materialId))]);
    } else {
      const items = constituintes.map((ct) => ref(c.w.add('IFCMATERIALCONSTITUENT', [stepString(ct.nome), OMIT, ref(materialOf(c, ct.materialId)), OMIT, OMIT])));
      const set = c.w.add('IFCMATERIALCONSTITUENTSET', [stepString(tn.name || tn.id), OMIT, list(items)]);
      c.w.add('IFCRELASSOCIATESMATERIAL', [gid(`mat:terreno:${tn.id}`), OMIT, OMIT, OMIT, list([ref(produto)]), ref(set)]);
    }
  }
  if (escritos.length > 0) {
    c.w.add('IFCRELCONTAINEDINSPATIALSTRUCTURE', [gid('contain:site:terreno'), OMIT, OMIT, OMIT, list(escritos.map(ref)), ref(site.id)]);
  }
}
