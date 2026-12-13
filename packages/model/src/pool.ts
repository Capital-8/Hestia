import { dist, multiArea, offsetMulti, type MultiPolygon, type Vec2 } from '@hestia/geom';
import { t, type Lang } from './i18n.ts';
import { POOL_LIMITS, type Pool, type PoolInternal, type PoolMepPoint, type PoolShapeParams, type PoolType } from './poolTypes.ts';

type PoolInput = Pick<Pool, 'id' | 'levelId' | 'typeId'> & Partial<Omit<Pool, 'kind' | 'order'>>;

/** Constrói uma piscina com os padrões do modelo; `order` é atribuído pelo comando addPool. */
export function makePool(p: PoolInput): Omit<Pool, 'order'> {
  return {
    kind: 'pool',
    shape: 'rect',
    mark: '',
    comments: '',
    ...p,
  };
}

const pt = (id: string, name: string, code: string, description: string, o: Omit<PoolType, 'id' | 'name' | 'code' | 'description' | 'cost'>, cost = 0): PoolType => ({ id, name, code, description, cost, ...o });

/** Tipos prontos e duplicáveis, no idioma pedido. Valores típicos de mercado (conferir). */
export function poolTypes(lang: Lang = 'pt'): PoolType[] {
  const comum = { waterMaterialId: 'mat_agua' } as const;
  return [
    pt('pool_alvenaria', t(lang, 'md_pool_type_alvenaria'), 'PIS-ALV', t(lang, 'md_pool_type_alvenaria_desc'), {
      ...comum,
      depth: 1.4,
      boxThickness: 0.2,
      floorMaterialId: 'mat_ceramica',
      wallMaterialId: 'mat_ceramica',
      edgeMaterialId: 'mat_pedra',
      edgeWidth: 0.3,
      waterDrop: 0.15,
      defaultWidth: 4,
      defaultLength: 8,
    }, 48000),
    pt('pool_vinil', t(lang, 'md_pool_type_vinil'), 'PIS-VIN', t(lang, 'md_pool_type_vinil_desc'), {
      ...comum,
      depth: 1.3,
      boxThickness: 0.15,
      floorMaterialId: 'mat_pvc',
      wallMaterialId: 'mat_pvc',
      edgeMaterialId: 'mat_pvc',
      edgeWidth: 0.25,
      waterDrop: 0.15,
      defaultWidth: 3.5,
      defaultLength: 7,
    }, 36000),
    pt('pool_prainha', t(lang, 'md_pool_type_prainha'), 'PIS-PRA', t(lang, 'md_pool_type_prainha_desc'), {
      ...comum,
      depth: 1.4,
      boxThickness: 0.2,
      floorMaterialId: 'mat_ceramica',
      wallMaterialId: 'mat_ceramica',
      edgeMaterialId: 'mat_pedra',
      edgeWidth: 0.3,
      waterDrop: 0.15,
      defaultWidth: 4,
      defaultLength: 8,
      defaultInternals: [{ id: 'beach', kind: 'beach', width: 3, length: 1.2, depth: 0.3 }],
    }, 56000),
    pt('pool_spa', t(lang, 'md_pool_type_spa'), 'PIS-SPA', t(lang, 'md_pool_type_spa_desc'), {
      ...comum,
      depth: 0.8,
      boxThickness: 0.15,
      floorMaterialId: 'mat_ceramica',
      wallMaterialId: 'mat_ceramica',
      edgeMaterialId: 'mat_pedra',
      edgeWidth: 0.2,
      waterDrop: 0.1,
      defaultWidth: 2.2,
      defaultLength: 2.2,
      defaultInternals: [{ id: 'bench', kind: 'bench', width: 1.8, length: 0.45, depth: 0.35 }],
    }, 42000),
    pt('pool_espelho', t(lang, 'md_pool_type_espelho'), 'PIS-ESP', t(lang, 'md_pool_type_espelho_desc'), {
      ...comum,
      depth: 0.4,
      boxThickness: 0.15,
      floorMaterialId: 'mat_concreto',
      wallMaterialId: 'mat_concreto',
      edgeMaterialId: 'mat_pedra',
      edgeWidth: 0.25,
      waterDrop: 0.1,
      defaultWidth: 2,
      defaultLength: 6,
    }, 18000),
  ];
}

/** Tipos prontos em PT (compatibilidade); use `poolTypes(lang)` para o idioma ativo. */
export const DEFAULT_POOL_TYPES: PoolType[] = poolTypes('pt');

/** Tipo da piscina; sem tipo gravado usa o primeiro do projeto (arquivo antigo nunca fica sem tipo). */
export function poolTypeOf(types: Record<string, PoolType> | undefined, typeId: string, lang: Lang = 'pt'): PoolType {
  const found = types?.[typeId];
  if (found) return found;
  const first = types ? Object.values(types)[0] : undefined;
  return first ?? poolTypes(lang)[0]!;
}

/** Parâmetros completos da forma: o que está gravado, o tipo e os padrões. */
export function poolParamsOf(pool: Pool, type: PoolType): PoolShapeParams {
  const p = pool.params;
  const width = p?.width ?? type.defaultWidth;
  const length = p?.length ?? type.defaultLength;
  return {
    width,
    length,
    legWidth: p?.legWidth ?? Math.min(width, length) / 3,
    radius: p?.radius ?? Math.min(width, length) / 2,
    rx: p?.rx ?? width / 2,
    ry: p?.ry ?? length / 2,
    rotation: p?.rotation ?? 0,
    center: p?.center ?? { x: 0, y: 0 },
  };
}

const AMOSTRAS = 48;

/** Gira pontos em torno de um centro (rad, anti-horário). */
function girar(pts: readonly Vec2[], c: Vec2, a: number): Vec2[] {
  if (a === 0) return pts.map((q) => ({ x: q.x, y: q.y }));
  const co = Math.cos(a);
  const si = Math.sin(a);
  return pts.map((q) => {
    const x = q.x - c.x;
    const y = q.y - c.y;
    return { x: c.x + x * co - y * si, y: c.y + x * si + y * co };
  });
}

/** Desloca o centro para o meio da caixa delimitadora local. */
function centralizar(pts: Vec2[], center: Vec2): Vec2[] {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of pts) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  return pts.map((p) => ({ x: center.x + p.x - cx, y: center.y + p.y - cy }));
}

const amostra = (n: number, f: (t: number) => Vec2): Vec2[] => Array.from({ length: n }, (_, i) => f((2 * Math.PI * i) / n));

/** Contorno externo da piscina (anti-horário), a partir da forma e dos parâmetros. */
export function poolOutline(pool: Pool, type: PoolType): Vec2[] {
  if (pool.shape === 'free') return (pool.boundary ?? []).map((p) => ({ x: p.x, y: p.y }));
  const q = poolParamsOf(pool, type);
  const rot = girar;
  switch (pool.shape) {
    case 'rect': {
      const w = q.width / 2;
      const l = q.length / 2;
      const base = [{ x: -w, y: -l }, { x: w, y: -l }, { x: w, y: l }, { x: -w, y: l }];
      return girar(base.map((p) => ({ x: q.center.x + p.x, y: q.center.y + p.y })), q.center, q.rotation);
    }
    case 'lshape': {
      const w = q.width;
      const l = q.length;
      const a = Math.max(POOL_LIMITS.minDim, Math.min(q.legWidth, Math.min(w, l) / 2));
      const base = [
        { x: 0, y: 0 },
        { x: w, y: 0 },
        { x: w, y: a },
        { x: a, y: a },
        { x: a, y: l },
        { x: 0, y: l },
      ];
      return rot(centralizar(base, q.center), q.center, q.rotation);
    }
    case 'oval': {
      const base = amostra(AMOSTRAS, (t) => ({ x: q.rx * Math.cos(t), y: q.ry * Math.sin(t) }));
      return rot(base.map((p) => ({ x: q.center.x + p.x, y: q.center.y + p.y })), q.center, q.rotation);
    }
    case 'circle': {
      const base = amostra(AMOSTRAS, (t) => ({ x: q.radius * Math.cos(t), y: q.radius * Math.sin(t) }));
      return rot(base.map((p) => ({ x: q.center.x + p.x, y: q.center.y + p.y })), q.center, q.rotation);
    }
  }
}

/** Furos do contorno livre; formas prontas não têm furos. */
export const poolHoles = (pool: Pool): Vec2[][] => (pool.shape === 'free' ? (pool.holes ?? []) : []);

/** Polígono externo mais furos (MultiPolygon de um polígono). */
export const poolPolygon = (pool: Pool, type: PoolType): MultiPolygon => {
  const outer = poolOutline(pool, type);
  return outer.length >= 3 ? [[outer, ...poolHoles(pool)]] : [];
};

/** Área líquida em planta (contorno menos furos), m². */
export const poolArea = (pool: Pool, type: PoolType): number => multiArea(poolPolygon(pool, type));

/** Perímetro do contorno externo, m. */
export function ringLength(ring: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < ring.length; i++) s += dist(ring[i]!, ring[(i + 1) % ring.length]!);
  return s;
}

/** Perímetro de borda da piscina (contorno externo), m. */
export const poolEdgePerimeter = (pool: Pool, type: PoolType): number => ringLength(poolOutline(pool, type));

/**
 * Contorno da superfície da água: o externo recuado pela largura da borda. Pode devolver mais de um anel (formas
 * estreitas); o primeiro é o externo.
 */
export function poolWaterPolygon(pool: Pool, type: PoolType): MultiPolygon {
  const poly = poolPolygon(pool, type);
  if (poly.length === 0) return [];
  const w = Math.max(0, type.edgeWidth);
  if (w <= 0) return poly;
  return offsetMulti(poly, -w);
}

/** Contorno externo da água (primeiro anel), ou vazio quando a borda consome a forma. */
export function poolWaterRing(pool: Pool, type: PoolType): Vec2[] {
  return poolWaterPolygon(pool, type)[0]?.[0] ?? [];
}

/** Área da superfície da água, m². */
export const poolWaterArea = (pool: Pool, type: PoolType): number => multiArea(poolWaterPolygon(pool, type));

/** Profundidade média da água (fundo inclinado usa a média entre raso e fundo), m. */
export function poolAverageDepth(pool: Pool, type: PoolType): number {
  const slope = (pool.internals ?? type.defaultInternals ?? []).find((i) => i.kind === 'slope');
  if (!slope) return Math.max(0, type.depth);
  const shallow = clamp(slope.depth ?? type.depth * 0.5, 0, type.depth);
  const deep = clamp(slope.deepDepth ?? type.depth, shallow, type.depth);
  return (shallow + deep) / 2;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Number.isFinite(v) ? v : min));
}

/** Cota do nível d'água abaixo do topo da borda, m. */
export const poolWaterDepth = (type: PoolType): number => Math.max(0, type.depth - type.waterDrop);

/** Elementos internos efetivos: os gravados ou os do tipo. */
export const poolInternalsOf = (pool: Pool, type: PoolType): PoolInternal[] => pool.internals ?? type.defaultInternals ?? [];

/** Pontos MEP padrão derivados da forma: skimmer, retorno, dreno de fundo e iluminação. */
export function poolDefaultMepPoints(pool: Pool, type: PoolType): PoolMepPoint[] {
  const ring = poolOutline(pool, type);
  if (ring.length === 0) return [];
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of ring) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const water = Math.max(0, type.depth - type.waterDrop);
  return [
    { id: 'skimmer', kind: 'skimmer', at: { x: maxX, y: cy }, z: water - 0.05 },
    { id: 'return', kind: 'return', at: { x: minX, y: cy }, z: water * 0.4 },
    { id: 'drain', kind: 'drain', at: { x: cx, y: cy }, z: 0 },
    { id: 'light', kind: 'light', at: { x: cx, y: maxY }, z: water * 0.6 },
  ];
}

/** Pontos MEP efetivos: os gravados (se houver) ou os padrão. */
export const poolMepPointsOf = (pool: Pool, type: PoolType): PoolMepPoint[] => pool.mepPoints ?? poolDefaultMepPoints(pool, type);

/** O ponto MEP é compatível com um sistema hidráulico do projeto (sem sistema, vale o padrão hidráulico). */
export function poolMepPointCompatible(
  point: PoolMepPoint,
  sistemas: Record<string, { disciplina?: string }> | undefined,
): boolean {
  if (point.sistemaId === undefined) return true;
  return sistemas?.[point.sistemaId] !== undefined;
}

export { type Pool, type PoolInternal, type PoolMepPoint, type PoolShape, type PoolShapeParams, type PoolType } from './poolTypes.ts';
