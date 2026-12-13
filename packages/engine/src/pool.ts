import { dist, multiArea, pointInMulti, type MultiPolygon, type Ring, type Vec2 } from '@hestia/geom';
import { isPool, levelElevation, poolAverageDepth, poolEdgePerimeter, poolInternalsOf, poolOutline, poolPolygon, poolTypeOf, poolWaterDepth, poolWaterPolygon, poolWaterRing, type Id, type Pool, type PoolInternal, type PoolType, type Project, type Slab } from '@hestia/model';
import { lineIntervals, rect, sectionFrame, type SectionLine } from './sectionGeom.ts';

/** Piscinas do nível, na ordem de criação. */
export function poolsOnLevel(p: Project, levelId: Id): Pool[] {
  return Object.values(p.elements)
    .filter(isPool)
    .filter((x) => x.levelId === levelId)
    .sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Piscina de um projeto pelo id. */
export const poolById = (p: Project, id: Id): Pool | undefined => {
  const e = p.elements[id];
  return isPool(e) ? e : undefined;
};

/** Tipo da piscina pelo id gravado (fallback: o primeiro do projeto ou os padrões). */
export const poolTypeFor = (p: Project, pool: Pool): PoolType => poolTypeOf(p.poolTypes, pool.typeId);

export interface PoolInternalsQuantity {
  /** Área de revestimento acrescentada pelos elementos internos (m²). */
  liningArea: number;
  /** Volume de água que os elementos internos tiram (m³). */
  waterRemoved: number;
}

/**
 * Quantitativos da piscina (item 5): volume de água, área de revestimento e perímetro de borda. O fundo é o plano
 * médio quando há fundo inclinado; os elementos internos somam revestimento e tiram volume, de forma conservadora.
 */
export interface PoolQuantity {
  poolId: Id;
  typeId: Id;
  levelId: Id;
  /** Área do contorno externo (borda incluída), m². */
  planArea: number;
  /** Área da superfície da água (contorno menos a borda), m². */
  waterArea: number;
  /** Perímetro do contorno externo (perímetro de borda), m. */
  edgePerimeter: number;
  /** Perímetro interno da água, m. */
  waterPerimeter: number;
  /** Profundidade nominal do tipo, m. */
  depth: number;
  /** Profundidade média da água (fundo inclinado usa a média), m. */
  averageDepth: number;
  /** Altura da água abaixo da borda, m. */
  waterDrop: number;
  /** Profundidade da água (média menos a altura abaixo da borda), m. */
  waterDepth: number;
  /** Volume de água, m³. */
  waterVolume: number;
  /** Área de revestimento (fundo + paredes + elementos internos), m². */
  liningArea: number;
  /** Parcela do fundo, m². */
  floorLiningArea: number;
  /** Parcela das paredes, m². */
  wallLiningArea: number;
  /** Parcela dos elementos internos, m². */
  internalsLiningArea: number;
  /** Área da borda em planta (contorno externo menos água), m². */
  edgeArea: number;
  /** Volume da caixa abaixo da borda (paredes e fundo), m³. */
  boxVolume: number;
  internals: PoolInternalsQuantity;
}

const ringLength = (ring: readonly Vec2[]): number => {
  let s = 0;
  for (let i = 0; i < ring.length; i++) s += dist(ring[i]!, ring[(i + 1) % ring.length]!);
  return s;
};

/** Soma de revestimento e volume tirado por um elemento interno. */
function internalQuantities(internal: PoolInternal, type: PoolType, waterArea: number): { lining: number; removed: number } {
  const width = Math.max(0, internal.width ?? 0);
  const length = Math.max(0, internal.length ?? 0);
  const depth = Math.max(0, internal.depth ?? 0);
  switch (internal.kind) {
    case 'steps': {
      const n = Math.max(1, Math.round(internal.steps ?? 3));
      const tread = Math.max(0.15, length || 0.3);
      const riser = Math.max(0.1, depth || type.depth / (n + 1));
      const w = width || Math.min(2, Math.sqrt(waterArea));
      return { lining: n * w * (tread + riser), removed: (n * w * tread * riser) / 2 };
    }
    case 'beach':
      return { lining: width * length, removed: width * length * Math.max(0, type.depth - type.waterDrop) };
    case 'bench':
      return { lining: width * (length + 2 * depth), removed: width * length * depth };
    case 'slope': {
      const shallow = Math.max(0, internal.depth ?? type.depth * 0.5);
      const deep = Math.max(shallow, internal.deepDepth ?? type.depth);
      const run = Math.max(0.5, internal.length ?? Math.max(1, Math.sqrt(waterArea)));
      const extra = waterArea * (Math.sqrt(1 + ((deep - shallow) / run) ** 2) - 1);
      return { lining: extra, removed: 0 };
    }
  }
}

export function poolQuantity(p: Project, pool: Pool): PoolQuantity {
  const type = poolTypeFor(p, pool);
  const polygon = poolPolygon(pool, type);
  const waterPolygon = poolWaterPolygon(pool, type);
  const planArea = multiArea(polygon);
  const waterArea = multiArea(waterPolygon);
  const edgePerimeter = poolEdgePerimeter(pool, type);
  const waterRing = poolWaterRing(pool, type);
  const waterPerimeter = ringLength(waterRing);
  const averageDepth = poolAverageDepth(pool, type);
  const waterDepth = Math.max(0, averageDepth - type.waterDrop);
  let liningExtra = 0;
  let removed = 0;
  for (const internal of poolInternalsOf(pool, type)) {
    const q = internalQuantities(internal, type, waterArea);
    liningExtra += q.lining;
    removed += q.removed;
  }
  const floorLiningArea = waterArea + (poolInternalsOf(pool, type).some((i) => i.kind === 'slope') ? 0 : 0);
  const wallLiningArea = waterPerimeter * waterDepth;
  const waterVolume = Math.max(0, waterArea * waterDepth - removed);
  const boxVolume = Math.max(0, planArea * (type.depth + type.boxThickness) - waterArea * Math.max(0, type.depth));
  return {
    poolId: pool.id,
    typeId: pool.typeId,
    levelId: pool.levelId,
    planArea,
    waterArea,
    edgePerimeter,
    waterPerimeter,
    depth: type.depth,
    averageDepth,
    waterDrop: type.waterDrop,
    waterDepth,
    waterVolume,
    liningArea: floorLiningArea + wallLiningArea + liningExtra,
    floorLiningArea,
    wallLiningArea,
    internalsLiningArea: liningExtra,
    edgeArea: Math.max(0, planArea - waterArea),
    boxVolume,
    internals: { liningArea: liningExtra, waterRemoved: removed },
  };
}

/** Quantitativos de todas as piscinas de um nível (ou do projeto, sem nível). */
export function poolQuantities(p: Project, levelId?: Id): PoolQuantity[] {
  const pools = Object.values(p.elements).filter(isPool).filter((x) => levelId === undefined || x.levelId === levelId);
  return pools.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)).map((x) => poolQuantity(p, x));
}

/** Soma dos quantitativos de um conjunto de piscinas. */
export function somaPoolQuantities(qs: readonly PoolQuantity[]): { waterVolume: number; liningArea: number; edgePerimeter: number } {
  return qs.reduce(
    (s, q) => ({ waterVolume: s.waterVolume + q.waterVolume, liningArea: s.liningArea + q.liningArea, edgePerimeter: s.edgePerimeter + q.edgePerimeter }),
    { waterVolume: 0, liningArea: 0, edgePerimeter: 0 },
  );
}

/**
 * Recorte que a piscina faz na laje `slab`: o contorno externo (a caixa ocupa a laje) quando a piscina está no mesmo
 * nível e o contorno cabe inteiro na laje; senão null. A laje já resolve os furos; este é o contrato para os testes e
 * para a junção.
 */
export function poolHolesForSlab(p: Project, slab: Slab): Vec2[][] {
  const out: Vec2[][] = [];
  const slabPoly = [[slab.boundary, ...slab.holes]] as MultiPolygon;
  for (const pool of Object.values(p.elements).filter(isPool)) {
    if (pool.cutHost === false || pool.levelId !== slab.levelId) continue;
    const type = poolTypeFor(p, pool);
    const ring = poolOutline(pool, type);
    if (ring.length < 3) continue;
    if (!ring.every((q) => pointInMulti(q, slabPoly))) continue;
    out.push(ring);
  }
  return out;
}

/** Piscinas cujo contorno corta a laje `slab` (as que entram em `poolHolesForSlab`). */
export function poolsCortandoLaje(p: Project, slab: Slab): Pool[] {
  const holes = new Set(poolHolesForSlab(p, slab).map((r) => r[0]));
  return Object.values(p.elements)
    .filter(isPool)
    .filter((pool) => pool.levelId === slab.levelId && pool.cutHost !== false)
    .filter((pool) => holes.has(poolOutline(pool, poolTypeFor(p, pool))[0]));
}

/** Um plano de corte/elevação para a piscina: cortes e itens vistos além do plano, em (t, z). */
export interface PoolSectionPiece {
  poolId: Id;
  materialId: Id;
  kind: 'wall' | 'floor' | 'water';
  polygons: MultiPolygon;
}

export interface PoolSection {
  cut: PoolSectionPiece[];
  beyond: PoolSectionPiece[];
  zMin: number;
  zMax: number;
}

/**
 * Corte da piscina: caixa (paredes e fundo com espessura), água e fundo inclinado. O plano segue a seção da vista
 * (linha a→b); a cota do topo é a do nível. Sem interseção, devolve vazio.
 */
export function sectionOfPool(p: Project, pool: Pool, line: SectionLine): PoolSection {
  const type = poolTypeFor(p, pool);
  const outer = poolOutline(pool, type);
  const inner = poolWaterRing(pool, type);
  if (outer.length < 3 || inner.length < 3) return { cut: [], beyond: [], zMin: 0, zMax: 0 };
  const { d, n } = sectionFrame(line);
  const outerInt = lineIntervals([outer], line.a, d, n).filter(([a, b]) => b - a > 1e-6);
  const innerInt = lineIntervals([inner], line.a, d, n).filter(([a, b]) => b - a > 1e-6);
  if (outerInt.length === 0) return { cut: [], beyond: [], zMin: 0, zMax: 0 };
  const top = levelElevation(p, pool.levelId);
  const bottom = top - type.depth;
  const box = type.boxThickness;
  const waterTop = top - type.waterDrop;
  const waterBottom = bottom;
  const cut: PoolSectionPiece[] = [];
  const add = (materialId: Id, kind: PoolSectionPiece['kind'], polygons: MultiPolygon): void => {
    if (polygons.length > 0) cut.push({ poolId: pool.id, materialId, kind, polygons });
  };
  for (const [o0, o1] of outerInt) {
    // Intervalos da água dentro deste trecho externo; as paredes são o que sobra.
    const waterPieces = innerInt
      .map(([a, b]) => [Math.max(a, o0), Math.min(b, o1)] as [number, number])
      .filter(([a, b]) => b - a > 1e-6);
    const wallPieces: Array<[number, number]> = [];
    let cursor = o0;
    for (const [a, b] of waterPieces) {
      if (a > cursor + 1e-9) wallPieces.push([cursor, a]);
      cursor = Math.max(cursor, b);
    }
    if (cursor < o1 - 1e-9) wallPieces.push([cursor, o1]);
    for (const [a, b] of wallPieces) add(type.wallMaterialId, 'wall', [[rect(a, b, bottom, top)]]);
    for (const [a, b] of waterPieces) {
      const slope = poolInternalsOf(pool, type).find((i) => i.kind === 'slope');
      const water: Ring = slope
        ? [{ x: a, y: waterBottom + (slope.depth ?? type.depth * 0.5) }, { x: b, y: waterBottom + (slope.deepDepth ?? type.depth) }, { x: b, y: waterTop }, { x: a, y: waterTop }]
        : rect(a, b, waterBottom, waterTop);
      add(type.waterMaterialId ?? 'mat_agua', 'water', [[water]]);
    }
    // Fundo com espessura, sob todo o trecho externo.
    add(type.floorMaterialId, 'floor', [[rect(o0, o1, bottom - box, bottom)]]);
  }
  return { cut, beyond: [], zMin: bottom - box, zMax: top };
}

/** Cortes de todas as piscinas do nível. */
export function sectionOfPools(p: Project, levelId: Id, line: SectionLine): PoolSection {
  const out: PoolSection = { cut: [], beyond: [], zMin: Infinity, zMax: -Infinity };
  for (const pool of poolsOnLevel(p, levelId)) {
    const s = sectionOfPool(p, pool, line);
    out.cut.push(...s.cut);
    out.beyond.push(...s.beyond);
    if (s.cut.length > 0) {
      out.zMin = Math.min(out.zMin, s.zMin);
      out.zMax = Math.max(out.zMax, s.zMax);
    }
  }
  if (!Number.isFinite(out.zMin)) out.zMin = 0;
  if (!Number.isFinite(out.zMax)) out.zMax = 0;
  return out;
}

/** Cota da água no ponto (para o 3D e o corte): topo do nível menos a altura da água abaixo da borda. */
export const poolWaterTopZ = (p: Project, pool: Pool): number => levelElevation(p, pool.levelId) - poolTypeFor(p, pool).waterDrop;

/** Profundidade da água usada pela superfície (o fundo inclinado não muda a cota do nível d'água). */
export const poolWaterDepthOf = (p: Project, pool: Pool): number => poolWaterDepth(poolTypeFor(p, pool));
