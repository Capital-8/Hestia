import type { Vec2 } from '@hestia/geom';
import {
  beamElevationSpan,
  beamLength,
  beamPolygon,
  beamSectionArea,
  beamsOnLevel,
  columnElevationSpan,
  columnPolygon,
  columnSectionArea,
  columnSectionPerimeter,
  columnsOnLevel,
  findBeamType,
  findColumnType,
  findFootingType,
  footingElevationSpan,
  footingPolygon,
  footingsOnLevel,
  type Beam,
  type BeamType,
  type Column,
  type ColumnType,
  type Footing,
  type FootingType,
  type Id,
  type Project,
} from '@hestia/model';
import { resolveAllFloors, type ResolvedFloor } from './floors.ts';
import { resolveAllRoofs, roofThickness, roofTopAt, type ResolvedRoof } from './roofs.ts';
import { resolveAllSlabs, type ResolvedSlab } from './slabs.ts';
import { facesAt } from './wallAttach.ts';

/** Pilar resolvido em planta e cota, com geometria e quantitativos calculados. */
export interface ResolvedColumn {
  id: Id;
  column: Column;
  type: ColumnType;
  polygon: Vec2[];
  z0: number;
  z1: number;
  height: number;
  sectionArea: number;
  volume: number;
  areaFormwork: number;
  cost: number;
}

/** Viga resolvida em planta e cota, com geometria e quantitativos calculados. */
export interface ResolvedBeam {
  id: Id;
  beam: Beam;
  type: BeamType;
  polygon: Vec2[];
  length: number;
  z0: number;
  z1: number;
  volume: number;
  areaFormwork: number;
  cost: number;
}

/** Sapata resolvida em planta e cota, com geometria e quantitativos calculados. */
export interface ResolvedFooting {
  id: Id;
  footing: Footing;
  type: FootingType;
  polygon: [Vec2, Vec2, Vec2, Vec2];
  area: number;
  z0: number;
  z1: number;
  volume: number;
  cost: number;
}

/**
 * Cota da base e do topo do pilar com os anexos (comando Anexar topo/base): piso/laje na base, piso/laje ou telhado no
 * topo, com justificação (face de baixo, meio ou de cima do alvo) e afastamento. O pilar é medido no seu ponto (é uma
 * peça pontual em planta). Sem anexos, é a cota do modelo (`columnElevationSpan`). Nunca lança.
 */
export function columnZRange(
  p: Project,
  c: Column,
  floors: ResolvedFloor[] = resolveAllFloors(p),
  slabs: ResolvedSlab[] = resolveAllSlabs(p),
  roofs?: ResolvedRoof[],
): { z0: number; z1: number; height: number } {
  const nominal = columnElevationSpan(p, c);
  let z0 = nominal.z0;
  let z1 = nominal.z1;
  const offset = c.attachOffset ?? 0;
  if (c.attachBottomToFloor === true) {
    const faces = facesAt(c.levelId, c.at, floors, slabs);
    if (faces.tops.length) z0 = Math.max(...faces.tops) + offset;
  }
  if (c.attachTopToRoof === true) {
    const list = roofs ?? resolveAllRoofs(p);
    const rs = c.attachTopRoofId ? list.filter((r) => r.roofId === c.attachTopRoofId) : list;
    let bottom: number | null = null;
    let top: number | null = null;
    for (const r of rs) {
      const face = roofTopAt(r, c.at);
      if (face === null) continue;
      const b = face - roofThickness(r);
      if (b <= z0 + 0.01) continue;
      if (bottom === null || b < bottom) {
        bottom = b;
        top = face;
      }
    }
    if (bottom !== null && top !== null) {
      const j = c.attachJustify ?? 'min';
      z1 = (j === 'max' ? top : j === 'center' ? (bottom + top) / 2 : bottom) + offset;
    }
  } else if (c.attachTopToFloor === true && c.topLevelId) {
    const faces = facesAt(c.topLevelId, c.at, floors, slabs);
    if (faces.bottoms.length && faces.tops.length) {
      const lo = Math.min(...faces.bottoms);
      const hi = Math.max(...faces.tops);
      const j = c.attachJustify ?? 'min';
      z1 = (j === 'max' ? hi : j === 'center' ? (lo + hi) / 2 : lo) + offset;
    }
  }
  const height = Math.max(0.05, z1 - z0);
  return { z0, z1: z0 + height, height };
}

/** Resolve pilares de um nível com polígono, cota (z0..z1), volume, fôrma e custo. */
export function resolveColumnsOnLevel(p: Project, levelId: Id): ResolvedColumn[] {
  const floors = resolveAllFloors(p);
  const slabs = resolveAllSlabs(p);
  const roofs = resolveAllRoofs(p);
  return columnsOnLevel(p, levelId).map((c) => {
    const type = findColumnType(p, c.typeId);
    const polygon = columnPolygon(c, type);
    const { z0, z1, height } = columnZRange(p, c, floors, slabs, roofs);
    const sectionArea = columnSectionArea(type);
    const volume = sectionArea * height;
    const areaFormwork = columnSectionPerimeter(type) * height;
    const cost = volume * type.cost;
    return {
      id: c.id,
      column: c,
      type,
      polygon,
      z0,
      z1,
      height,
      sectionArea,
      volume,
      areaFormwork,
      cost,
    };
  });
}

/** Resolve vigas de um nível com polígono, cota (z0..z1), volume, fôrma e custo. */
export function resolveBeamsOnLevel(p: Project, levelId: Id): ResolvedBeam[] {
  return beamsOnLevel(p, levelId).map((b) => {
    const type = findBeamType(p, b.typeId);
    const polygon = beamPolygon(b, type);
    const length = beamLength(b);
    const { z0, z1 } = beamElevationSpan(p, b, type);
    const volume = beamSectionArea(type) * length;
    const areaFormwork = (type.width + 2 * type.depth) * length;
    const cost = volume * type.cost;
    return {
      id: b.id,
      beam: b,
      type,
      polygon,
      length,
      z0,
      z1,
      volume,
      areaFormwork,
      cost,
    };
  });
}

/** Resolve sapatas de um nível com polígono, cota (z0..z1), área, volume e custo. */
export function resolveFootingsOnLevel(p: Project, levelId: Id): ResolvedFooting[] {
  return footingsOnLevel(p, levelId).map((f) => {
    const type = findFootingType(p, f.typeId);
    const polygon = footingPolygon(f, type);
    const { z0, z1 } = footingElevationSpan(p, f, type);
    const area = type.width * type.length;
    const volume = area * type.thickness;
    const cost = volume * type.cost;
    return {
      id: f.id,
      footing: f,
      type,
      polygon,
      area,
      z0,
      z1,
      volume,
      cost,
    };
  });
}

/** Todos os pilares resolvidos do projeto, nível a nível. */
export function resolveAllColumns(p: Project): ResolvedColumn[] {
  return p.levels.flatMap((l) => resolveColumnsOnLevel(p, l.id));
}

/** Todas as vigas resolvidas do projeto, nível a nível. */
export function resolveAllBeams(p: Project): ResolvedBeam[] {
  return p.levels.flatMap((l) => resolveBeamsOnLevel(p, l.id));
}

/** Todas as sapatas resolvidas do projeto, nível a nível. */
export function resolveAllFootings(p: Project): ResolvedFooting[] {
  return p.levels.flatMap((l) => resolveFootingsOnLevel(p, l.id));
}
