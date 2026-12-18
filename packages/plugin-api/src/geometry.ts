/**
 * Porta de geometria/consultas espaciais (`geometry.query`) e kernel 2D (`geometry.kernel`)
 * — docs/plugins/11-plataforma.md §ctx.geometry.
 *
 * Aqui só há TIPOS, limites, validação de argumentos e o portão de permissão. Nada de DOM, three, store ou kernel:
 * o aplicativo implementa o serviço (`apps/web/src/plugins/geometryService.ts`) sobre a cena tesselada
 * (`SceneContent`) e o kernel 2D de `@hestia/geom`. Toda chamada passa pelo portão (`pluginGeometryApi`) e de novo
 * pelo `ScriptHost`, que valida os dados não confiáveis vindos do Worker.
 */
import type { CapabilityV2 } from './permissions.ts';
import { PermissionDeniedError } from './modelPort.ts';
import type { SceneMesh } from './scene.ts';

/** Capacidade das consultas espaciais/geométricas (`ctx.geometry`): conferida a CADA chamada. */
export const CAP_GEOMETRY_QUERY = 'geometry.query' satisfies CapabilityV2;
/** Capacidade das operações de kernel 2D (`ctx.geometry.kernel`): exige `geometry.query` (e `model.read`). */
export const CAP_GEOMETRY_KERNEL = 'geometry.kernel' satisfies CapabilityV2;

/** Tetos de higiene dos argumentos que chegam do script. */
export const GEOMETRY_MAX_IDS = 10_000;
/** Teto de pontos de UM MultiPolygon (anéis somados) em metros. */
export const GEOMETRY_MAX_POINTS = 50_000;
/** Teto de pontos somados dos operandos de uma chamada de kernel (ex.: união de dois polígonos). */
export const GEOMETRY_MAX_TOTAL_POINTS = 50_000;
/** Teto absoluto de qualquer coordenada (metros): evita valores explosivos no kernel e no raycast. */
export const GEOMETRY_MAX_COORD = 1e9;
/** Teto do deslocamento de `offset` (metros). */
export const GEOMETRY_MAX_DELTA = 1e6;
/** Teto do épsilon de `closeGaps` (metros) e da camada numérica. */
export const GEOMETRY_MAX_EPS = 1e3;
export const GEOMETRY_MAX_LAYER = 10_000;

export type GeometryVec3 = [number, number, number];
export type GeometryLayerTarget = number | 'all';

export interface GeometryBBox {
  min: GeometryVec3;
  max: GeometryVec3;
}

export interface GeometryRaycastOptions {
  /** Distância máxima do raio, em metros. */
  maxDistance?: number;
}

export interface GeometryRaycastHit {
  elementId: string;
  /** Distância em metros ao longo da direção (normalizada pelo host). */
  distance: number;
  /** Ponto atingido, em coordenadas de mundo (metros). */
  point: GeometryVec3;
  /** Índice do triângulo atingido na malha (0 = primeiro triângulo). */
  faceIndex: number;
}

/** Ponto 2D em metros: `[x, y]` (formato JSON de `Vec2` do `@hestia/geom`). */
export type GeometryPoint2 = [number, number];
/** Anel 2D simples (sem repetir o primeiro ponto no fim). */
export type GeometryRing = GeometryPoint2[];
/** Polígono 2D: anel externo seguido de furos. */
export type GeometryPolygon = GeometryRing[];
/** Conjunto de polígonos 2D (mesma forma do `MultiPolygon` de `@hestia/geom` em JSON). */
export type GeometryMultiPolygon = GeometryPolygon[];

export interface GeometryFaceInfo {
  face: string;
  kind: 'wall' | 'floor' | 'slab';
}

export interface GeometryFace {
  elementId: string;
  elementKind: 'wall' | 'floor' | 'slab';
  face: string;
  layer: GeometryLayerTarget;
  width: number;
  height: number;
  isCurved: boolean;
  curveRadius: number | null;
  concave: boolean;
  defaultMaterialId: string;
  /** Contorno desdobrado em (u, v) da face, em metros; furos dentro de cada polígono. */
  boundary: GeometryMultiPolygon;
  openings: Array<{
    openingId: string;
    kind: string;
    rect: { u0: number; v0: number; u1: number; v1: number };
    label: string;
  }>;
  layerDividers: Array<{ layerIndex: number; label: string; materialId: string; u0: number; v0: number; u1: number; v1: number }>;
  crossWalls: Array<{ wallId: string; u0: number; u1: number; v0: number; v1: number }>;
}

/** Operações do kernel 2D do host (porta; pode ser assíncrona). */
export interface GeometryKernelPort {
  union(a: GeometryMultiPolygon, b: GeometryMultiPolygon): GeometryMultiPolygon | Promise<GeometryMultiPolygon>;
  difference(a: GeometryMultiPolygon, b: GeometryMultiPolygon): GeometryMultiPolygon | Promise<GeometryMultiPolygon>;
  intersection(a: GeometryMultiPolygon, b: GeometryMultiPolygon): GeometryMultiPolygon | Promise<GeometryMultiPolygon>;
  offset(m: GeometryMultiPolygon, delta: number): GeometryMultiPolygon | Promise<GeometryMultiPolygon>;
  closeGaps(m: GeometryMultiPolygon, eps?: number): GeometryMultiPolygon | Promise<GeometryMultiPolygon>;
  area(m: GeometryMultiPolygon): number | Promise<number>;
}

/** Porta do host para consultas espaciais/geométricas e kernel 2D (`ctx.geometry`). */
export interface GeometryPort {
  bbox(ids?: string[]): Record<string, GeometryBBox> | Promise<Record<string, GeometryBBox>>;
  mesh(id: string): SceneMesh | null | Promise<SceneMesh | null>;
  inBox(min: GeometryVec3, max: GeometryVec3): string[] | Promise<string[]>;
  raycast(origin: GeometryVec3, direction: GeometryVec3, opts?: GeometryRaycastOptions): GeometryRaycastHit | null | Promise<GeometryRaycastHit | null>;
  /** Faces paramétricas disponíveis (`wall`/`floor`/`slab`); opcional (depende do projeto no host). */
  faceList?(id: string): GeometryFaceInfo[] | Promise<GeometryFaceInfo[]>;
  /** Face desdobrada em 2D; opcional (depende do projeto no host). */
  face?(id: string, face: string, layer?: GeometryLayerTarget): GeometryFace | null | Promise<GeometryFace | null>;
  /** Operações de kernel 2D; sem elas `ctx.geometry.kernel` falha como `unavailable`. */
  kernel?: GeometryKernelPort;
}

// ---- validação/normalização (dados não confiáveis vindos do script) ----

function finite(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v);
}

/** Id de elemento da cena/projeto: string curta, sem caracteres de controle. */
export function normalizeGeometryId(raw: unknown, label = 'id do elemento'): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 200) throw new Error(`${label} inválido`);
  for (let i = 0; i < raw.length; i++) {
    const c = raw.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) throw new Error(`${label} inválido`);
  }
  return raw;
}

/** Lista de ids (opcional em `bbox`): array de ids válidos e dentro do teto. */
export function normalizeGeometryIds(raw: unknown, label = 'ids'): string[] {
  if (!Array.isArray(raw)) throw new Error(`${label} deve ser lista de ids`);
  if (raw.length > GEOMETRY_MAX_IDS) throw new Error(`${label} acima do teto de ${GEOMETRY_MAX_IDS} entradas`);
  const out: string[] = [];
  for (const item of raw) out.push(normalizeGeometryId(item, label));
  return out;
}

/** Vetor 3D em metros: três números finitos e dentro do teto de coordenada. */
export function normalizeGeometryVec3(raw: unknown, label = 'vetor'): GeometryVec3 {
  if (!Array.isArray(raw) || raw.length !== 3) throw new Error(`${label} deve ser [x, y, z]`);
  const x = raw[0];
  const y = raw[1];
  const z = raw[2];
  if (!finite(x) || !finite(y) || !finite(z)) throw new Error(`${label} deve conter números finitos`);
  if (Math.abs(x) > GEOMETRY_MAX_COORD || Math.abs(y) > GEOMETRY_MAX_COORD || Math.abs(z) > GEOMETRY_MAX_COORD) {
    throw new Error(`${label} fora do limite de coordenadas`);
  }
  return [x, y, z];
}

/** Direção de raio: vetor 3D finito e não nulo (o serviço normaliza). */
export function normalizeGeometryDirection(raw: unknown): GeometryVec3 {
  const v = normalizeGeometryVec3(raw, 'direção');
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!(len > 0) || !Number.isFinite(len)) throw new Error('direção inválida (vetor nulo)');
  return v;
}

/** Caixa alinhada aos eixos: dois vetores 3D finitos com `min <= max` em cada eixo. */
export function normalizeGeometryBox(minRaw: unknown, maxRaw: unknown): [GeometryVec3, GeometryVec3] {
  const min = normalizeGeometryVec3(minRaw, 'caixa (min)');
  const max = normalizeGeometryVec3(maxRaw, 'caixa (max)');
  for (let i = 0; i < 3; i++) {
    if (min[i]! > max[i]!) throw new Error(`caixa inválida: min maior que max no eixo ${'xyz'[i]}`);
  }
  return [min, max];
}

/** Opções de `raycast`: objeto opcional com `maxDistance` finita e não negativa. */
export function normalizeRaycastOptions(raw: unknown): GeometryRaycastOptions | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (typeof raw !== 'object' || Array.isArray(raw)) throw new Error('opções de raycast inválidas');
  const md = (raw as { maxDistance?: unknown }).maxDistance;
  if (md === undefined) return undefined;
  if (!finite(md) || md < 0 || md > GEOMETRY_MAX_COORD) throw new Error('maxDistance inválido (número finito >= 0)');
  return { maxDistance: md };
}

/** MultiPolygon 2D em JSON: lista de polígonos → anéis (>= 3 pontos) → `[x, y]` finitos, dentro dos tetos. */
export function normalizeGeometryMultiPolygon(raw: unknown, label = 'multipolygon'): GeometryMultiPolygon {
  if (!Array.isArray(raw)) throw new Error(`${label} inválido: espera lista de polígonos`);
  const out: GeometryMultiPolygon = [];
  let points = 0;
  for (const polyRaw of raw) {
    if (!Array.isArray(polyRaw)) throw new Error(`${label} inválido: polígono deve ser lista de anéis`);
    const poly: GeometryPolygon = [];
    for (const ringRaw of polyRaw) {
      if (!Array.isArray(ringRaw)) throw new Error(`${label} inválido: anel deve ser lista de pontos`);
      if (ringRaw.length < 3) throw new Error(`${label} inválido: anel com menos de 3 pontos`);
      points += ringRaw.length;
      if (points > GEOMETRY_MAX_POINTS) throw new Error(`${label} acima do teto de ${GEOMETRY_MAX_POINTS} pontos`);
      const ring: GeometryRing = [];
      for (const ptRaw of ringRaw) {
        if (!Array.isArray(ptRaw) || ptRaw.length !== 2) throw new Error(`${label} inválido: ponto deve ser [x, y]`);
        const x = ptRaw[0];
        const y = ptRaw[1];
        if (!finite(x) || !finite(y)) throw new Error(`${label} inválido: coordenadas devem ser números finitos`);
        if (Math.abs(x) > GEOMETRY_MAX_COORD || Math.abs(y) > GEOMETRY_MAX_COORD) {
          throw new Error(`${label} inválido: coordenada fora do limite`);
        }
        ring.push([x, y]);
      }
      poly.push(ring);
    }
    out.push(poly);
  }
  return out;
}

/** Soma de pontos de um MultiPolygon já validado. */
export function geometryPointCount(m: GeometryMultiPolygon): number {
  let n = 0;
  for (const p of m) for (const r of p) n += r.length;
  return n;
}

/** Dois operandos do kernel: cada um limitado a `GEOMETRY_MAX_POINTS` e a soma a `GEOMETRY_MAX_TOTAL_POINTS`. */
export function normalizeGeometryOperands(aRaw: unknown, bRaw: unknown): [GeometryMultiPolygon, GeometryMultiPolygon] {
  const a = normalizeGeometryMultiPolygon(aRaw, 'operando A');
  const b = normalizeGeometryMultiPolygon(bRaw, 'operando B');
  if (geometryPointCount(a) + geometryPointCount(b) > GEOMETRY_MAX_TOTAL_POINTS) {
    throw new Error(`operandos acima do teto de ${GEOMETRY_MAX_TOTAL_POINTS} pontos`);
  }
  return [a, b];
}

/** Camada alvo de uma face: `'all'` (padrão) ou índice inteiro não negativo. */
export function normalizeGeometryLayer(raw: unknown): GeometryLayerTarget {
  if (raw === null || raw === undefined || raw === 'all') return 'all';
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= GEOMETRY_MAX_LAYER) return raw;
  throw new Error(`camada inválida (use "all" ou índice inteiro entre 0 e ${GEOMETRY_MAX_LAYER})`);
}

/** Nome de face paramétrica (`sideExt`, `top`, `edge:0:1`, ...). */
export function normalizeGeometryFace(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('nome de face inválido');
  const face = raw.trim();
  if (!face || face.length > 120) throw new Error('nome de face inválido');
  for (let i = 0; i < face.length; i++) {
    const c = face.charCodeAt(i);
    if (c < 0x20 || c === 0x7f) throw new Error('nome de face inválido');
  }
  return face;
}

/** Deslocamento de `offset` em metros: finito e dentro do teto. */
export function normalizeGeometryDelta(raw: unknown): number {
  if (!finite(raw) || Math.abs(raw) > GEOMETRY_MAX_DELTA) throw new Error(`deslocamento inválido (número finito entre -${GEOMETRY_MAX_DELTA} e ${GEOMETRY_MAX_DELTA})`);
  return raw;
}

/** Épsilon de `closeGaps` em metros: opcional, finito, positivo e dentro do teto. */
export function normalizeGeometryEps(raw: unknown): number | undefined {
  if (raw === null || raw === undefined) return undefined;
  if (!finite(raw) || raw <= 0 || raw > GEOMETRY_MAX_EPS) throw new Error(`épsilon inválido (número finito > 0 e <= ${GEOMETRY_MAX_EPS})`);
  return raw;
}

// ---- vista do script sobre a porta (`ctx.geometry`) ----

export interface PluginGeometryKernelApi {
  union(a: GeometryMultiPolygon, b: GeometryMultiPolygon): Promise<GeometryMultiPolygon>;
  difference(a: GeometryMultiPolygon, b: GeometryMultiPolygon): Promise<GeometryMultiPolygon>;
  intersection(a: GeometryMultiPolygon, b: GeometryMultiPolygon): Promise<GeometryMultiPolygon>;
  offset(m: GeometryMultiPolygon, delta: number): Promise<GeometryMultiPolygon>;
  closeGaps(m: GeometryMultiPolygon, eps?: number): Promise<GeometryMultiPolygon>;
  area(m: GeometryMultiPolygon): Promise<number>;
}

/** Vista do script sobre a porta (`ctx.geometry`): métodos assíncronos e permissão conferida a cada chamada. */
export interface PluginGeometryApi {
  bbox(ids?: string[]): Promise<Record<string, GeometryBBox>>;
  mesh(id: string): Promise<SceneMesh | null>;
  inBox(min: GeometryVec3, max: GeometryVec3): Promise<string[]>;
  raycast(origin: GeometryVec3, direction: GeometryVec3, opts?: GeometryRaycastOptions): Promise<GeometryRaycastHit | null>;
  faceList(id: string): Promise<GeometryFaceInfo[]>;
  face(id: string, face: string, layer?: GeometryLayerTarget): Promise<GeometryFace | null>;
  /** Só existe quando `geometry.kernel` está concedida (e a porta tem kernel). */
  readonly kernel?: PluginGeometryKernelApi;
}

/**
 * Portão de permissões da geometria: confere `geometry.query` (e `geometry.kernel`, que exige a primeira) a CADA
 * chamada e valida os argumentos. O namespace `kernel` só é exposto se `geometry.kernel` estiver concedida.
 */
export function pluginGeometryApi(port: GeometryPort, granted: () => readonly string[]): PluginGeometryApi {
  const needQuery = (): void => {
    if (!granted().includes(CAP_GEOMETRY_QUERY)) throw new PermissionDeniedError(CAP_GEOMETRY_QUERY);
  };
  const needKernel = (): void => {
    needQuery();
    if (!granted().includes(CAP_GEOMETRY_KERNEL)) throw new PermissionDeniedError(CAP_GEOMETRY_KERNEL);
  };
  const api: PluginGeometryApi = {
    async bbox(ids) {
      needQuery();
      const norm = ids === undefined || ids === null ? undefined : normalizeGeometryIds(ids);
      return port.bbox(norm);
    },
    async mesh(id) {
      needQuery();
      return port.mesh(normalizeGeometryId(id));
    },
    async inBox(min, max) {
      needQuery();
      const [mn, mx] = normalizeGeometryBox(min, max);
      return port.inBox(mn, mx);
    },
    async raycast(origin, direction, opts) {
      needQuery();
      const o = normalizeGeometryVec3(origin, 'origem');
      const d = normalizeGeometryDirection(direction);
      const options = normalizeRaycastOptions(opts);
      return port.raycast(o, d, options);
    },
    async faceList(id) {
      needQuery();
      const norm = normalizeGeometryId(id);
      if (!port.faceList) throw new Error('unavailable: geometry.faceList');
      return port.faceList(norm);
    },
    async face(id, face, layer) {
      needQuery();
      const normId = normalizeGeometryId(id);
      const normFace = normalizeGeometryFace(face);
      const normLayer = normalizeGeometryLayer(layer);
      if (!port.face) throw new Error('unavailable: geometry.face');
      return port.face(normId, normFace, normLayer);
    },
  };
  const kp = port.kernel;
  if (granted().includes(CAP_GEOMETRY_KERNEL)) {
    const kernel: PluginGeometryKernelApi = {
      async union(a, b) {
        needKernel();
        const [x, y] = normalizeGeometryOperands(a, b);
        if (!kp?.union) throw new Error('unavailable: geometry.kernel.union');
        return kp.union(x, y);
      },
      async difference(a, b) {
        needKernel();
        const [x, y] = normalizeGeometryOperands(a, b);
        if (!kp?.difference) throw new Error('unavailable: geometry.kernel.difference');
        return kp.difference(x, y);
      },
      async intersection(a, b) {
        needKernel();
        const [x, y] = normalizeGeometryOperands(a, b);
        if (!kp?.intersection) throw new Error('unavailable: geometry.kernel.intersection');
        return kp.intersection(x, y);
      },
      async offset(m, delta) {
        needKernel();
        const poly = normalizeGeometryMultiPolygon(m, 'polígono');
        const d = normalizeGeometryDelta(delta);
        if (!kp?.offset) throw new Error('unavailable: geometry.kernel.offset');
        return kp.offset(poly, d);
      },
      async closeGaps(m, eps) {
        needKernel();
        const poly = normalizeGeometryMultiPolygon(m, 'polígono');
        const e = normalizeGeometryEps(eps);
        if (!kp?.closeGaps) throw new Error('unavailable: geometry.kernel.closeGaps');
        return kp.closeGaps(poly, e);
      },
      async area(m) {
        needKernel();
        const poly = normalizeGeometryMultiPolygon(m, 'polígono');
        if (!kp?.area) throw new Error('unavailable: geometry.kernel.area');
        return kp.area(poly);
      },
    };
    Object.defineProperty(api, 'kernel', { value: Object.freeze(kernel), enumerable: true, configurable: false, writable: false });
  }
  return api;
}
