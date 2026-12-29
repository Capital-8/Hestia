import type { MultiPolygon, Ring } from '@hestia/geom';
import type { SectionBeyond } from '@hestia/engine';
import {
  formatQuantity, MAPA_ACABAMENTOS, materialDoAcabamento, materialDoCatalogoUnico, wallLayerTexturaOf,
  type Id, type Material, type Project, type ResolvedUnits,
} from '@hestia/model';
import { MATERIAIS_DE_COMPONENTE } from '../model3d/componentSolids.ts';
import { rotacaoDaTexturaCamada } from '../plan/materialPlan.ts';

/**
 * Folga do limiar da hachura (px/m). O `zoomMin` vai por vértice e a GPU interpola em float32: no zoom exato do limiar a
 * interpolação pode cair um fio acima de 40 e esconder o padrão. Um milésimo de px/m abaixo elimina o caso sem mudar o
 * desenho em nenhum zoom observável.
 */
export const HATCH_ZOOM_EPS = 1e-3;

/** Giro da textura da camada de origem (parede, piso, laje, forro ou telhado) no corte/elevação. */
export function rotacaoDaCamadaDaOrigem(p: Project, b: SectionBeyond): number | undefined {
  if (b.wallId !== undefined) return rotacaoDaTexturaCamada(wallLayerTexturaOf(p, b.wallId, b.layerIndex));
  const e = [b.floorId, b.slabId, b.ceilingId, b.roofId].map((id) => (id === undefined ? undefined : p.elements[id])).find((x) => x !== undefined);
  return e && rotacaoDaTexturaCamada((e.kind === 'floor' ? p.floorTypes[e.typeId]?.layers : e.kind === 'slab' ? p.slabTypes[e.typeId]?.layers : e.kind === 'ceiling' ? p.ceilingTypes[e.typeId]?.layers : e.kind === 'roof' ? p.roofTypes[e.typeId]?.layers : undefined)?.[b.layerIndex]?.textura);
}

export const ringsOf = (m: MultiPolygon): Ring[] => m.flatMap((p) => p);

export const fmt = (u: ResolvedUnits, z: number): string => `${z >= 0 ? '+' : '−'}${formatQuantity(u, 'length', Math.abs(z), { withUnit: false })}`;

export const materialComponente = (id: Id): Material | undefined => MATERIAIS_DE_COMPONENTE[id] ?? (MAPA_ACABAMENTOS[id] ? materialDoAcabamento(MAPA_ACABAMENTOS[id]!) : undefined) ?? materialDoCatalogoUnico(id);
