/**
 * Serviço host de geometria (`ctx.geometry`, docs/plugins/11-plataforma.md §ctx.geometry): consultas espaciais
 * (`geometry.query`) sobre a cena tesselada e operações de kernel 2D (`geometry.kernel`) sobre `@hestia/geom`.
 *
 * Puro em relação ao editor: recebe a cena por `getScene` e, opcionalmente, o projeto por `getProject` (faces
 * paramétricas). Sem DOM/React/three; roda igual nos testes em Node. Malhas da cena já vêm em coordenadas de mundo
 * (`SceneContent`), trianguladas. O kernel é 2D (MultiPolygon em metros): não há booleanas 3D nem fillet aqui.
 */
import {
  closeGaps as geomCloseGaps,
  difference as geomDifference,
  intersection as geomIntersection,
  multiArea,
  offsetMulti,
  union as geomUnion,
  type MultiPolygon as GeomMultiPolygon,
  type Vec2 as GeomVec2,
} from '@hestia/geom';
import { availableFacesForElement, type FaceLayerTarget, type FaceSlot, type Project } from '@hestia/model';
import { unwrapElementFace } from '@hestia/engine/src/faceUnwrap.ts';
import {
  normalizeGeometryBox,
  normalizeGeometryDelta,
  normalizeGeometryDirection,
  normalizeGeometryEps,
  normalizeGeometryFace,
  normalizeGeometryId,
  normalizeGeometryIds,
  normalizeGeometryLayer,
  normalizeGeometryMultiPolygon,
  normalizeGeometryOperands,
  normalizeGeometryVec3,
  normalizeRaycastOptions,
  type GeometryBBox,
  type GeometryFace,
  type GeometryFaceInfo,
  type GeometryLayerTarget,
  type GeometryMultiPolygon,
  type GeometryPort,
  type GeometryRaycastHit,
  type GeometryRaycastOptions,
  type GeometryVec3,
  type SceneContent,
  type SceneEntity,
  type SceneMesh,
} from '@hestia/plugin-api';

/** Operações síncronas do kernel 2D (injetáveis nos testes; o padrão usa `@hestia/geom`). */
export interface GeometryKernelOps {
  union(a: GeometryMultiPolygon, b: GeometryMultiPolygon): GeometryMultiPolygon;
  difference(a: GeometryMultiPolygon, b: GeometryMultiPolygon): GeometryMultiPolygon;
  intersection(a: GeometryMultiPolygon, b: GeometryMultiPolygon): GeometryMultiPolygon;
  offset(m: GeometryMultiPolygon, delta: number): GeometryMultiPolygon;
  closeGaps(m: GeometryMultiPolygon, eps?: number): GeometryMultiPolygon;
  area(m: GeometryMultiPolygon): number;
}

export interface GeometryServiceOptions {
  /** Cena atual (entidades com malha triangulada em coordenadas de mundo). */
  getScene: () => SceneContent;
  /** Projeto atual para faces paramétricas; ausente = `faceList`/`face` não existem na porta. */
  getProject?: () => Project;
  /** Sobrescreve operações do kernel (testes/DI); as não informadas usam `@hestia/geom`. */
  kernel?: Partial<GeometryKernelOps>;
}

/** Operações síncronas do kernel devolvidas pelo serviço (mesma forma de `GeometryKernelPort`, sem promessas). */
export interface GeometryKernelSyncPort {
  union(a: GeometryMultiPolygon, b: GeometryMultiPolygon): GeometryMultiPolygon;
  difference(a: GeometryMultiPolygon, b: GeometryMultiPolygon): GeometryMultiPolygon;
  intersection(a: GeometryMultiPolygon, b: GeometryMultiPolygon): GeometryMultiPolygon;
  offset(m: GeometryMultiPolygon, delta: number): GeometryMultiPolygon;
  closeGaps(m: GeometryMultiPolygon, eps?: number): GeometryMultiPolygon;
  area(m: GeometryMultiPolygon): number;
}

export interface GeometryService extends GeometryPort {
  bbox(ids?: string[]): Record<string, GeometryBBox>;
  mesh(id: string): SceneMesh | null;
  inBox(min: GeometryVec3, max: GeometryVec3): string[];
  raycast(origin: GeometryVec3, direction: GeometryVec3, opts?: GeometryRaycastOptions): GeometryRaycastHit | null;
  faceList?(id: string): GeometryFaceInfo[];
  face?(id: string, face: string, layer?: GeometryLayerTarget): GeometryFace | null;
  kernel: GeometryKernelSyncPort;
}

/** Converte um MultiPolygon do `@hestia/geom` (`{x,y}`) para o JSON do contrato (`[x,y]`). */
function geomToJson(m: GeomMultiPolygon): GeometryMultiPolygon {
  return m.map((poly) => poly.map((ring) => ring.map((p): [number, number] => [p.x, p.y])));
}

/** Converte o JSON do contrato (`[x,y]`) para o MultiPolygon do `@hestia/geom` (`{x,y}`). */
function jsonToGeom(m: GeometryMultiPolygon): GeomMultiPolygon {
  return m.map((poly) => poly.map((ring) => ring.map(([x, y]): GeomVec2 => ({ x, y }))));
}

const DEFAULT_KERNEL: GeometryKernelOps = {
  union: (a, b) => geomToJson(geomUnion(jsonToGeom(a), jsonToGeom(b))),
  difference: (a, b) => geomToJson(geomDifference(jsonToGeom(a), jsonToGeom(b))),
  intersection: (a, b) => geomToJson(geomIntersection(jsonToGeom(a), jsonToGeom(b))),
  offset: (m, delta) => geomToJson(offsetMulti(jsonToGeom(m), delta)),
  closeGaps: (m, eps) => geomToJson(eps === undefined ? geomCloseGaps(jsonToGeom(m)) : geomCloseGaps(jsonToGeom(m), eps)),
  area: (m) => multiArea(jsonToGeom(m)),
};

/** Erro do kernel com prefixo claro, preservando nome (ex.: `KernelV1Pendente`) e causa original. */
function kernelError(op: string, e: unknown): Error {
  const msg = e instanceof Error ? e.message : String(e);
  const err = new Error(`geometry.kernel.${op}: ${msg}`);
  err.name = e instanceof Error && e.name ? e.name : 'GeometryKernelError';
  (err as { cause?: unknown }).cause = e;
  return err;
}

function copyBBox(b: GeometryBBox): GeometryBBox {
  return { min: [b.min[0], b.min[1], b.min[2]], max: [b.max[0], b.max[1], b.max[2]] };
}

function copyMesh(m: SceneMesh): SceneMesh {
  const out: SceneMesh = {
    vertexCount: m.vertexCount,
    indexCount: m.indexCount,
    positions: [...m.positions],
    indices: [...m.indices],
    groups: m.groups.map((g) => ({ start: g.start, count: g.count, materialId: g.materialId })),
    hash: m.hash,
  };
  if (m.normals) out.normals = [...m.normals];
  if (m.uvs) out.uvs = [...m.uvs];
  return out;
}

/** Interseção raio × caixa alinhada (slab); `t` em [0, maxT]. */
function rayHitsBox(origin: GeometryVec3, dir: GeometryVec3, box: GeometryBBox, maxT: number): boolean {
  let tmin = 0;
  let tmax = maxT;
  for (let axis = 0; axis < 3; axis++) {
    const o = origin[axis]!;
    const d = dir[axis]!;
    const lo = box.min[axis]!;
    const hi = box.max[axis]!;
    if (d === 0) {
      if (o < lo || o > hi) return false;
      continue;
    }
    const inv = 1 / d;
    let t1 = (lo - o) * inv;
    let t2 = (hi - o) * inv;
    if (t1 > t2) {
      const s = t1;
      t1 = t2;
      t2 = s;
    }
    if (t1 > tmin) tmin = t1;
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return false;
  }
  return true;
}

/** Möller–Trumbore de face dupla: devolve `t` (metros, direção unitária) ou null. */
function intersectTriangle(
  positions: ArrayLike<number>,
  ia: number,
  ib: number,
  ic: number,
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxT: number,
): number | null {
  const ax = positions[ia]!;
  const ay = positions[ia + 1]!;
  const az = positions[ia + 2]!;
  const e1x = positions[ib]! - ax;
  const e1y = positions[ib + 1]! - ay;
  const e1z = positions[ib + 2]! - az;
  const e2x = positions[ic]! - ax;
  const e2y = positions[ic + 1]! - ay;
  const e2z = positions[ic + 2]! - az;

  const px = dy * e2z - dz * e2y;
  const py = dz * e2x - dx * e2z;
  const pz = dx * e2y - dy * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (!Number.isFinite(det) || Math.abs(det) < 1e-12) return null;
  const inv = 1 / det;

  const tx = ox - ax;
  const ty = oy - ay;
  const tz = oz - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (!(u >= 0) || u > 1) return null;

  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (dx * qx + dy * qy + dz * qz) * inv;
  if (!(v >= 0) || u + v > 1) return null;

  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  if (!Number.isFinite(t) || t < 0 || t > maxT) return null;
  return t;
}

/** Cria o serviço host de geometria (consultas espaciais + kernel 2D + faces paramétricas opcionais). */
export function createGeometryService(opts: GeometryServiceOptions): GeometryService {
  const getScene = opts.getScene;
  const getProject = opts.getProject;
  const bboxCache = new Map<string, GeometryBBox>();

  const bboxOfEntity = (e: SceneEntity): GeometryBBox | null => {
    const mesh = e.mesh;
    if (!mesh || mesh.positions.length < 3) return null;
    const key = typeof mesh.hash === 'string' && mesh.hash.length > 0 ? mesh.hash : null;
    if (key) {
      const cached = bboxCache.get(key);
      if (cached) return cached;
    }
    const pos = mesh.positions;
    let minX = Infinity;
    let minY = Infinity;
    let minZ = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    let maxZ = -Infinity;
    for (let i = 0; i + 2 < pos.length; i += 3) {
      const x = pos[i]!;
      const y = pos[i + 1]!;
      const z = pos[i + 2]!;
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (z < minZ) minZ = z;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (z > maxZ) maxZ = z;
    }
    if (!Number.isFinite(minX)) return null;
    const box: GeometryBBox = { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
    if (key) bboxCache.set(key, box);
    return box;
  };

  const entityById = (id: string): SceneEntity | null => {
    for (const e of getScene().entities) if (e.id === id) return e;
    return null;
  };

  const ops: GeometryKernelOps = { ...DEFAULT_KERNEL, ...(opts.kernel ?? {}) };

  const runKernel = <T>(op: string, fn: () => T, check: (v: T) => T): T => {
    try {
      return check(fn());
    } catch (e) {
      throw kernelError(op, e);
    }
  };
  const polyOut = (v: GeometryMultiPolygon): GeometryMultiPolygon => normalizeGeometryMultiPolygon(v, 'resultado do kernel');

  const kernel: GeometryKernelSyncPort = {
    union(aRaw, bRaw) {
      const [a, b] = normalizeGeometryOperands(aRaw, bRaw);
      return runKernel('union', () => ops.union(a, b), polyOut);
    },
    difference(aRaw, bRaw) {
      const [a, b] = normalizeGeometryOperands(aRaw, bRaw);
      return runKernel('difference', () => ops.difference(a, b), polyOut);
    },
    intersection(aRaw, bRaw) {
      const [a, b] = normalizeGeometryOperands(aRaw, bRaw);
      return runKernel('intersection', () => ops.intersection(a, b), polyOut);
    },
    offset(mRaw, deltaRaw) {
      const m = normalizeGeometryMultiPolygon(mRaw, 'polígono');
      const delta = normalizeGeometryDelta(deltaRaw);
      return runKernel('offset', () => ops.offset(m, delta), polyOut);
    },
    closeGaps(mRaw, epsRaw) {
      const m = normalizeGeometryMultiPolygon(mRaw, 'polígono');
      const eps = normalizeGeometryEps(epsRaw);
      return runKernel('closeGaps', () => ops.closeGaps(m, eps), polyOut);
    },
    area(mRaw) {
      const m = normalizeGeometryMultiPolygon(mRaw, 'polígono');
      return runKernel(
        'area',
        () => ops.area(m),
        (v) => {
          if (!Number.isFinite(v)) throw new Error('área não finita');
          return v;
        },
      );
    },
  };

  const bbox: GeometryService['bbox'] = (idsRaw) => {
    const ids = idsRaw === undefined || idsRaw === null ? undefined : normalizeGeometryIds(idsRaw);
    const scene = getScene();
    const out: Record<string, GeometryBBox> = {};
    if (ids) {
      const byId = new Map<string, SceneEntity>();
      for (const e of scene.entities) byId.set(e.id, e);
      for (const id of ids) {
        if (Object.prototype.hasOwnProperty.call(out, id)) continue;
        const e = byId.get(id);
        const box = e ? bboxOfEntity(e) : null;
        if (box) out[id] = copyBBox(box);
      }
      return out;
    }
    for (const e of scene.entities) {
      const box = bboxOfEntity(e);
      if (box) out[e.id] = copyBBox(box);
    }
    return out;
  };

  const mesh: GeometryService['mesh'] = (idRaw) => {
    const id = normalizeGeometryId(idRaw);
    const e = entityById(id);
    if (!e || !e.mesh || e.mesh.positions.length < 3) return null;
    return copyMesh(e.mesh);
  };

  const inBox: GeometryService['inBox'] = (minRaw, maxRaw) => {
    const [min, max] = normalizeGeometryBox(minRaw, maxRaw);
    const out: string[] = [];
    for (const e of getScene().entities) {
      const b = bboxOfEntity(e);
      if (!b) continue;
      if (b.min[0] <= max[0] && b.max[0] >= min[0] && b.min[1] <= max[1] && b.max[1] >= min[1] && b.min[2] <= max[2] && b.max[2] >= min[2]) {
        out.push(e.id);
      }
    }
    out.sort();
    return out;
  };

  const raycast: GeometryService['raycast'] = (originRaw, directionRaw, optsRaw): GeometryRaycastHit | null => {
    const origin = normalizeGeometryVec3(originRaw, 'origem');
    const rawDir = normalizeGeometryDirection(directionRaw);
    const options: GeometryRaycastOptions | undefined = normalizeRaycastOptions(optsRaw);
    const len = Math.hypot(rawDir[0], rawDir[1], rawDir[2]);
    const dir: GeometryVec3 = [rawDir[0] / len, rawDir[1] / len, rawDir[2] / len];
    let bestT = options?.maxDistance ?? Infinity;
    let best: { elementId: string; faceIndex: number; t: number } | null = null;
    const [ox, oy, oz] = origin;
    const [dx, dy, dz] = dir;
    for (const e of getScene().entities) {
      const m = e.mesh;
      if (!m || m.positions.length < 3) continue;
      const b = bboxOfEntity(e);
      if (!b || !rayHitsBox(origin, dir, b, bestT)) continue;
      const pos = m.positions;
      const idx = m.indices;
      const triCount = Math.floor(idx.length / 3);
      for (let tri = 0; tri < triCount; tri++) {
        const ia = idx[tri * 3]! * 3;
        const ib = idx[tri * 3 + 1]! * 3;
        const ic = idx[tri * 3 + 2]! * 3;
        if (ia < 0 || ib < 0 || ic < 0 || ia + 2 >= pos.length || ib + 2 >= pos.length || ic + 2 >= pos.length) continue;
        const t = intersectTriangle(pos, ia, ib, ic, ox, oy, oz, dx, dy, dz, bestT);
        if (t !== null && (best === null ? t <= bestT : t < bestT)) {
          bestT = t;
          best = { elementId: e.id, faceIndex: tri, t };
        }
      }
    }
    if (!best) return null;
    const t = best.t;
    return {
      elementId: best.elementId,
      distance: t,
      point: [ox + dx * t, oy + dy * t, oz + dz * t],
      faceIndex: best.faceIndex,
    };
  };

  const faceList: NonNullable<GeometryService['faceList']> = (idRaw): GeometryFaceInfo[] => {
    const id = normalizeGeometryId(idRaw);
    const project = getProject?.();
    if (!project) return [];
    const el = project.elements[id];
    if (!el) return [];
    return availableFacesForElement(project, el).map((f) => ({ face: f.face as string, kind: f.kind }));
  };

  const face: NonNullable<GeometryService['face']> = (idRaw, faceRaw, layerRaw): GeometryFace | null => {
    const id = normalizeGeometryId(idRaw);
    const faceName = normalizeGeometryFace(faceRaw);
    const layer = normalizeGeometryLayer(layerRaw) as GeometryLayerTarget;
    const project = getProject?.();
    if (!project) return null;
    if (!project.elements[id]) return null;
    const u = unwrapElementFace(project, id, faceName as FaceSlot, layer as FaceLayerTarget);
    if (!u) return null;
    return {
      elementId: u.elementId,
      elementKind: u.elementKind,
      face: u.face as string,
      layer: u.layer as GeometryLayerTarget,
      width: u.width,
      height: u.height,
      isCurved: u.isCurved,
      curveRadius: u.curveRadius,
      concave: u.concave,
      defaultMaterialId: u.defaultMaterialId,
      boundary: geomToJson(u.boundary),
      openings: u.openings.map((o) => ({ openingId: o.openingId, kind: o.kind, rect: { ...o.rect }, label: o.label })),
      layerDividers: u.layerDividers.map((d) => ({ ...d })),
      crossWalls: u.crossWalls.map((w) => ({ ...w })),
    };
  };

  return {
    bbox,
    mesh,
    inBox,
    raycast,
    kernel,
    ...(getProject ? { faceList, face } : {}),
  };
}
