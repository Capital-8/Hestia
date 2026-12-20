/* eslint-disable max-lines -- propriedades estruturais e extrato do projeto no mesmo módulo. */
/**
 * Dados de engenharia/estruturais puros (sem solver, sem engine/THREE): propriedades de seção de pilares, vigas e
 * sapatas, leitura normalizada do bloco `Material.fisico` e um extrato estrutural do projeto (nós, barras e placas).
 *
 * Convenções de unidades e eixos (iguais às do modelo):
 * - dimensões em metro (m); área em m2; volume em m3; momentos de inércia em m⁴; módulos de seção em m3; raio de
 *   giração em m.
 * - na seção transversal, o eixo local **x** é a horizontal (ao longo da largura `width`/`flangeWidth`) e o eixo local
 *   **y** é a vertical (ao longo da profundidade `depth`). `ix`/`wx`/`rx` são em torno de x (o eixo forte das seções
 *   usuais de viga, com alma vertical) e `iy`/`wy`/`ry` em torno de y.
 * - em seção assimétrica (`t-section` de viga), o centróide é calculado pela composição das áreas e `wx` usa a
 *   distância à fibra mais afastada do centróide (módulo de seção mínimo/conservador).
 * - `Material.fisico`: densidade kg/m3, resistências e módulo de elasticidade MPa, condutividade W/(m·K), dilatação 1/K.
 * - em `collectStructuralModel`, o eixo de pilar é vertical na posição `at`; o de viga fica no plano médio da altura
 *   (`z1 - depth/2`), com comprimento real (arco quando `sag` ≠ 0); paredes, lajes e pisos viram placas com a espessura
 *   do miolo estrutural (camadas `structure`; sem elas, a espessura total), área e material do miolo. Na parede
 *   cortina a espessura é a profundidade do sistema (`wallThicknessOf`) e não há material de miolo: a camada-sombra
 *   não é fonte de verdade.
 */
import type { Vec2 } from '@hestia/geom';
import { beamElevationSpan, beamLength, beamProfileDims, findBeamType, type BeamType } from './beam.ts';
import { columnElevationSpan, findColumnType, type ColumnType } from './column.ts';
import { floorArea, floorTypeThickness } from './floor.ts';
import { findFootingType, footingElevationSpan, footingShapeDims, type FootingType } from './footing.ts';
import { levelElevation, wallBaseElevation, wallHeight, wallLength, wallType as typeOfWall } from './queries.ts';
import { slabArea, slabTypeThickness } from './slab.ts';
import {
  isBeam, isColumn, isFloor, isFooting, isSlab, isWall,
  type Floor, type Layer, type Project, type Slab, type SlabSlope, type Wall,
} from './types.ts';
import type { MaterialFisico } from './materialBlocks.ts';
import { coreRange, isCurtainType, layerSpans, wallThicknessOf } from './wallType.ts';

export interface SectionProperties {
  /** Área da seção transversal (m2). */
  area: number;
  /** Momento de inércia em torno do eixo local x, horizontal (m⁴). */
  ix: number;
  /** Momento de inércia em torno do eixo local y, vertical (m⁴). */
  iy: number;
  /** Módulo de seção elástico em torno de x: Ix / c_x,max (m3). */
  wx: number;
  /** Módulo de seção elástico em torno de y: Iy / c_y,max (m3). */
  wy: number;
  /** Raio de giração em torno de x: sqrt(Ix / A) (m). */
  rx: number;
  /** Raio de giração em torno de y: sqrt(Iy / A) (m). */
  ry: number;
}

export interface FootingProperties extends SectionProperties {
  /** Volume da sapata/bloco: área de base × espessura (m3). */
  volume: number;
  /** Espessura (m). */
  thickness: number;
}

const pos = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0);
const optPos = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback);
const radius = (i: number, area: number): number => (area > 0 ? Math.sqrt(Math.max(0, i) / area) : 0);

function rectProps(width: number, depth: number): SectionProperties {
  const b = pos(width);
  const h = pos(depth);
  const area = b * h;
  const ix = (b * h ** 3) / 12;
  const iy = (h * b ** 3) / 12;
  return {
    area,
    ix,
    iy,
    wx: (b * h ** 2) / 6,
    wy: (h * b ** 2) / 6,
    rx: radius(ix, area),
    ry: radius(iy, area),
  };
}

function circleProps(diameter: number): SectionProperties {
  const d = pos(diameter);
  const area = (Math.PI * d ** 2) / 4;
  const i = (Math.PI * d ** 4) / 64;
  return {
    area,
    ix: i,
    iy: i,
    wx: (Math.PI * d ** 3) / 32,
    wy: (Math.PI * d ** 3) / 32,
    rx: d > 0 ? d / 4 : 0,
    ry: d > 0 ? d / 4 : 0,
  };
}

/** Seção dupla-T simétrica: mesas horizontais de largura `fw` nas extremidades do depth `d` e alma vertical `tw`. */
function doubleTProps(fw: number, d: number, tf: number, tw: number): SectionProperties {
  const flangeCount = Math.min(Math.max(tf, 0), d / 2) > 0 ? 2 : 0;
  const tfEff = flangeCount ? Math.min(tf, d / 2) : 0;
  const webH = d - flangeCount * tfEff;
  const Af = fw * tfEff;
  const Aw = tw * webH;
  const area = flangeCount * Af + Aw;
  const flangeDist = d / 2 - tfEff / 2;
  const ix = flangeCount * ((fw * tfEff ** 3) / 12 + Af * flangeDist ** 2) + (tw * webH ** 3) / 12;
  const iy = flangeCount * ((tfEff * fw ** 3) / 12) + (webH * tw ** 3) / 12;
  return {
    area,
    ix,
    iy,
    wx: d > 0 ? ix / (d / 2) : 0,
    wy: fw > 0 ? iy / (fw / 2) : 0,
    rx: radius(ix, area),
    ry: radius(iy, area),
  };
}

/** Seção T (mesa em cima, alma embaixo, centrada na largura): centróide e inércia calculados por composição. */
function tProps(fw: number, d: number, tf: number, tw: number): SectionProperties {
  const tfEff = Math.min(Math.max(tf, 0), d);
  const webH = Math.max(0, d - tfEff);
  const Af = fw * tfEff;
  const Aw = tw * webH;
  const area = Af + Aw;
  const yFlange = d - tfEff / 2;
  const yWeb = webH / 2;
  const ybar = area > 0 ? (Af * yFlange + Aw * yWeb) / area : 0;
  const ix = (fw * tfEff ** 3) / 12 + Af * (yFlange - ybar) ** 2 + (tw * webH ** 3) / 12 + Aw * (yWeb - ybar) ** 2;
  const iy = (tfEff * fw ** 3) / 12 + (webH * tw ** 3) / 12;
  const cMax = Math.max(ybar, d - ybar);
  return {
    area,
    ix,
    iy,
    wx: area > 0 && cMax > 0 ? ix / cMax : 0,
    wy: area > 0 && fw > 0 ? iy / (fw / 2) : 0,
    rx: radius(ix, area),
    ry: radius(iy, area),
  };
}

/** Propriedades da seção de um tipo de pilar (`rect`, `round` ou `i-section`). */
export function columnSectionProperties(
  t: Pick<ColumnType, 'shape' | 'width' | 'depth' | 'flangeThickness' | 'webThickness'>,
): SectionProperties {
  if (t.shape === 'round') return circleProps(t.width);
  if (t.shape === 'i-section') {
    const fw = pos(t.width);
    const d = pos(t.depth);
    const base = Math.min(fw || d, d || fw);
    const tf = optPos(t.flangeThickness, base * 0.1);
    const tw = optPos(t.webThickness, base * 0.08);
    return doubleTProps(fw, d, tf, Math.min(tw, fw));
  }
  return rectProps(t.width, t.depth);
}

/** Propriedades da seção de um tipo de viga (`rect`, `t-section` ou `i-section`). */
export function beamSectionProperties(
  t: Pick<BeamType, 'shape' | 'width' | 'depth' | 'flangeWidth' | 'flangeThickness' | 'webThickness'>,
): SectionProperties {
  if (t.shape === 'rect') return rectProps(t.width, t.depth);
  const { fw, tf, tw } = beamProfileDims(t, t.depth);
  const d = Math.max(0.02, t.depth ?? 0.4);
  return t.shape === 't-section' ? tProps(fw, d, tf, tw) : doubleTProps(fw, d, tf, tw);
}

/** Perímetro da seção transversal (m), para área de superfície/forma. */
export function beamSectionPerimeter(
  t: Pick<BeamType, 'shape' | 'width' | 'depth' | 'flangeWidth' | 'flangeThickness' | 'webThickness'>,
): number {
  if (t.shape === 'rect') return 2 * (pos(t.width) + pos(t.depth));
  const { fw, tw } = beamProfileDims(t, t.depth);
  const d = Math.max(0.02, t.depth ?? 0.4);
  if (t.shape === 't-section') return 2 * (fw + d);
  return 4 * fw - 2 * tw + 2 * d;
}

/** Propriedades da sapata/bloco vistas em planta (base retangular `width` × `length`) e volume. */
export function footingProperties(
  t: Pick<FootingType, 'width' | 'length' | 'thickness' | 'shape' | 'topWidth' | 'topLength' | 'baseHeight'>,
): FootingProperties {
  const dims = footingShapeDims(t);
  const b = dims.width;
  const l = dims.length;
  const thickness = dims.thickness;
  const area = b * l;
  const ix = (b * l ** 3) / 12;
  const iy = (l * b ** 3) / 12;
  let volume = area * thickness;
  if (dims.shape === 'piramidal') {
    const aBase = b * l;
    const aTop = dims.topWidth * dims.topLength;
    volume =
      aBase * dims.baseHeight +
      (dims.slopedHeight / 3) * (aBase + aTop + Math.sqrt(Math.max(0, aBase * aTop)));
  }
  return {
    area,
    volume,
    thickness,
    ix,
    iy,
    wx: (b * l ** 2) / 6,
    wy: (l * b ** 2) / 6,
    rx: radius(ix, area),
    ry: radius(iy, area),
  };
}

/** Propriedades mecânicas normalizadas de um material; campo ausente/inválido vira `null` (nunca inventa valor). */
export interface MaterialMechanical {
  /** Massa específica (kg/m3). */
  densidade: number | null;
  /** Resistência à compressão (MPa). */
  resistenciaCompressao: number | null;
  /** Resistência à tração (MPa). */
  resistenciaTracao: number | null;
  /** Módulo de elasticidade (MPa). */
  moduloElasticidade: number | null;
  /** Módulo de elasticidade em Pa (MPa × 1e6), para análise em SI. */
  moduloElasticidadePa: number | null;
  /** Condutividade térmica (W/(m·K)). */
  condutividade: number | null;
  /** Coeficiente de dilatação linear (1/K). */
  dilatacao: number | null;
  /** Peso específico (kN/m3): densidade × g / 1000, g = 9,80665 m/s². */
  pesoEspecifico: number | null;
  /** `true` se ao menos um campo físico válido foi informado. */
  informado: boolean;
}

const positive = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null);
const nonNegative = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);
const GRAVITY = 9.80665;

/** Lê `Material.fisico` com validação defensiva; material sem bloco ou campo inválido devolve `null` no campo. */
export function materialMechanical(material?: { fisico?: MaterialFisico } | null): MaterialMechanical {
  const f = material?.fisico;
  const densidade = positive(f?.densidade);
  const resistenciaCompressao = positive(f?.resistenciaCompressao);
  const resistenciaTracao = positive(f?.resistenciaTracao);
  const moduloElasticidade = positive(f?.moduloElasticidade);
  const condutividade = positive(f?.condutividade);
  const dilatacao = nonNegative(f?.dilatacao);
  return {
    densidade,
    resistenciaCompressao,
    resistenciaTracao,
    moduloElasticidade,
    moduloElasticidadePa: moduloElasticidade === null ? null : moduloElasticidade * 1e6,
    condutividade,
    dilatacao,
    pesoEspecifico: densidade === null ? null : (densidade * GRAVITY) / 1000,
    informado: [densidade, resistenciaCompressao, resistenciaTracao, moduloElasticidade, condutividade, dilatacao].some((x) => x !== null),
  };
}

/** Alias de leitura estrutural de `materialMechanical` (mesmo contrato e unidades). */
export function materialStructuralProps(material?: { fisico?: MaterialFisico } | null): MaterialMechanical {
  return materialMechanical(material);
}

export interface StructuralPoint3 { x: number; y: number; z: number }

export interface StructuralNode extends StructuralPoint3 {
  id: string;
}

export interface StructuralBar {
  id: string;
  elementId: string;
  kind: 'column' | 'beam';
  nodeA: string;
  nodeB: string;
  a: StructuralPoint3;
  b: StructuralPoint3;
  /** Comprimento real (m): altura do pilar ou comprimento da viga (arco incluso). */
  length: number;
  levelId: string;
  typeId: string;
  typeName: string | null;
  typeCode: string | null;
  materialId: string | null;
  materialName: string | null;
  mechanical: MaterialMechanical;
  section: SectionProperties;
  mark: string;
  order: number;
  /** Rotação do pilar em torno de z (rad); 0 em vigas. */
  rotation: number;
  /** Flecha do eixo da viga (m); 0 em pilares. */
  sag: number;
  /** O elemento ou seu tipo está marcado como estrutural. */
  estrutural: boolean;
}

interface StructuralPlateBase {
  id: string;
  elementId: string;
  kind: 'wall' | 'slab' | 'floor';
  levelId: string;
  typeId: string;
  typeName: string | null;
  typeCode: string | null;
  materialId: string | null;
  materialName: string | null;
  mechanical: MaterialMechanical;
  /** Espessura estrutural (camadas `structure`; sem elas, a total), m. */
  thickness: number;
  /** Espessura total (soma das camadas; na parede cortina, a profundidade do sistema), m. */
  fullThickness: number;
  /** Área da placa (m2): face da parede (comprimento × altura) ou área líquida em planta. */
  area: number;
  z0: number;
  z1: number;
  mark: string;
  order: number;
  /** O tipo do elemento está marcado como estrutural. */
  estrutural: boolean;
}

export interface StructuralWallPlate extends StructuralPlateBase {
  kind: 'wall';
  /** Extremidades da linha de base no eixo da parede (z = z0). */
  a: StructuralPoint3;
  b: StructuralPoint3;
  height: number;
  sag: number;
}

export interface StructuralSurfacePlate extends StructuralPlateBase {
  kind: 'slab' | 'floor';
  boundary: Vec2[];
  holes: Vec2[][];
  slope: SlabSlope | null;
}

export type StructuralPlate = StructuralWallPlate | StructuralSurfacePlate;

export interface StructuralFooting {
  id: string;
  elementId: string;
  kind: 'footing';
  levelId: string;
  /** Ponto de referência (`at`, posição do pilar). */
  at: Vec2;
  /** Centroide da base em planta (já com excentricidade rotacionada). */
  x: number;
  y: number;
  z0: number;
  z1: number;
  rotation: number;
  eccentricityX: number;
  eccentricityY: number;
  columnId: string | null;
  typeId: string;
  typeName: string | null;
  typeCode: string | null;
  materialId: string | null;
  materialName: string | null;
  mechanical: MaterialMechanical;
  props: FootingProperties;
  mark: string;
  order: number;
  /** A instância está marcada como estrutural. */
  estrutural: boolean;
}

export interface StructuralModel {
  nodes: StructuralNode[];
  bars: StructuralBar[];
  plates: StructuralPlate[];
  footings: StructuralFooting[];
  counts: { nodes: number; bars: number; plates: number; footings: number };
}

const materialOf = (p: Project, materialId: string | null): { materialId: string | null; materialName: string | null; mechanical: MaterialMechanical } => {
  const m = materialId ? p.materials[materialId] : undefined;
  return { materialId, materialName: m?.name ?? materialId, mechanical: materialMechanical(m) };
};

function layeredCore(type: { layers: readonly Layer[] } | undefined, total: number): { thickness: number; fullThickness: number; materialId: string | null } {
  const spans = type ? layerSpans(type) : [];
  const { first, last } = type ? coreRange(type) : { first: 0, last: -1 };
  const core = last >= first ? spans.slice(first, last + 1) : [];
  const coreThickness = core.reduce((s, sp) => s + Math.max(0, sp.layer.thickness), 0);
  const firstLayer = core[0]?.layer ?? spans[0]?.layer;
  return {
    thickness: coreThickness > 0 ? coreThickness : total,
    fullThickness: total,
    materialId: firstLayer?.materialId ?? null,
  };
}

function safeTypeOfWall(p: Project, w: Wall) {
  try { return typeOfWall(p, w); } catch { return undefined; }
}

function wallPlate(p: Project, w: Wall): StructuralWallPlate {
  const type = safeTypeOfWall(p, w);
  const total = type ? wallThicknessOf(type) : 0;
  const core = layeredCore(type && !isCurtainType(type) ? type : undefined, total);
  const z0 = wallBaseElevation(p, w);
  const height = wallHeight(p, w);
  const mat = materialOf(p, core.materialId);
  return {
    id: w.id, elementId: w.id, kind: 'wall', levelId: w.levelId,
    typeId: w.typeId, typeName: type?.name ?? null, typeCode: type?.code ?? null,
    ...mat,
    thickness: core.thickness, fullThickness: core.fullThickness,
    area: wallLength(w) * height,
    z0, z1: z0 + height,
    a: { x: w.a.x, y: w.a.y, z: z0 }, b: { x: w.b.x, y: w.b.y, z: z0 },
    height, sag: w.sag, mark: w.mark, order: w.order,
    estrutural: type?.estrutural === true,
  };
}

function surfacePlate(p: Project, e: Slab | Floor): StructuralSurfacePlate {
  const slabT = e.kind === 'slab' ? p.slabTypes[e.typeId] : undefined;
  const floorT = e.kind === 'floor' ? p.floorTypes[e.typeId] : undefined;
  const type = slabT ?? floorT;
  const total = slabT ? slabTypeThickness(slabT) : floorT ? floorTypeThickness(floorT) : 0;
  const core = layeredCore(type, total);
  const z1 = levelElevation(p, e.levelId) + e.heightOffset;
  const mat = materialOf(p, core.materialId);
  return {
    id: e.id, elementId: e.id, kind: e.kind, levelId: e.levelId,
    typeId: e.typeId, typeName: type?.name ?? null, typeCode: type?.code ?? null,
    ...mat,
    thickness: core.thickness, fullThickness: core.fullThickness,
    area: e.kind === 'slab' ? slabArea(e) : floorArea(e),
    z0: z1 - total, z1,
    boundary: e.boundary, holes: e.holes,
    slope: e.kind === 'slab' ? e.slope : null,
    mark: e.mark, order: e.order,
    estrutural: type?.estrutural === true,
  };
}

/**
 * Extrato estrutural do projeto para um plugin de análise (puro, determinístico, sem solver): nós únicos (tolerância
 * de 1 µm), barras de pilares e vigas, placas de paredes/lajes/pisos e sapatas. Elementos ordenados por id; os ids de
 * barras/placas/sapatas são os ids dos elementos (e os de nó, `n1`, `n2`…). Não altera o projeto.
 */
export function collectStructuralModel(p: Project): StructuralModel {
  const nodes: StructuralNode[] = [];
  const nodeByKey = new Map<string, StructuralNode>();
  const nodeAt = (pt: StructuralPoint3): string => {
    const key = `${Math.round(pt.x * 1e6)}|${Math.round(pt.y * 1e6)}|${Math.round(pt.z * 1e6)}`;
    const hit = nodeByKey.get(key);
    if (hit) return hit.id;
    const node: StructuralNode = { id: `n${nodes.length + 1}`, x: pt.x, y: pt.y, z: pt.z };
    nodes.push(node);
    nodeByKey.set(key, node);
    return node.id;
  };

  const elements = Object.values(p.elements).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const bars: StructuralBar[] = [];
  const plates: StructuralPlate[] = [];
  const footings: StructuralFooting[] = [];

  for (const e of elements) {
    if (isColumn(e)) {
      const type = findColumnType(p, e.typeId);
      const span = columnElevationSpan(p, e);
      const section = columnSectionProperties(type);
      const a: StructuralPoint3 = { x: e.at.x, y: e.at.y, z: span.z0 };
      const b: StructuralPoint3 = { x: e.at.x, y: e.at.y, z: span.z0 + span.height };
      const mat = materialOf(p, type.materialId);
      const nodeA = nodeAt(a);
      const nodeB = nodeAt(b);
      bars.push({
        id: e.id, elementId: e.id, kind: 'column', nodeA, nodeB, a, b,
        length: span.height, levelId: e.levelId, typeId: e.typeId,
        typeName: type.name ?? null, typeCode: type.code ?? null,
        ...mat, section, mark: e.mark, order: e.order,
        rotation: e.rotation, sag: 0,
        estrutural: e.estrutural === true,
      });
    } else if (isBeam(e)) {
      const type = findBeamType(p, e.typeId);
      const span = beamElevationSpan(p, e, type);
      const section = beamSectionProperties(type);
      const z = span.z0 + span.depth / 2;
      const a: StructuralPoint3 = { x: e.a.x, y: e.a.y, z };
      const b: StructuralPoint3 = { x: e.b.x, y: e.b.y, z };
      const mat = materialOf(p, type.materialId);
      const nodeA = nodeAt(a);
      const nodeB = nodeAt(b);
      bars.push({
        id: e.id, elementId: e.id, kind: 'beam', nodeA, nodeB, a, b,
        length: beamLength(e), levelId: e.levelId, typeId: e.typeId,
        typeName: type.name ?? null, typeCode: type.code ?? null,
        ...mat, section, mark: e.mark, order: e.order,
        rotation: 0, sag: e.sag ?? 0,
        estrutural: e.estrutural === true,
      });
    } else if (isFooting(e)) {
      const type = findFootingType(p, e.typeId);
      const span = footingElevationSpan(p, e, type);
      const props = footingProperties(type);
      const mat = materialOf(p, type.materialId);
      const ex = e.eccentricityX ?? 0;
      const ey = e.eccentricityY ?? 0;
      const cos = Math.cos(e.rotation);
      const sin = Math.sin(e.rotation);
      footings.push({
        id: e.id, elementId: e.id, kind: 'footing', levelId: e.levelId,
        at: e.at, x: e.at.x + ex * cos - ey * sin, y: e.at.y + ex * sin + ey * cos,
        z0: span.z0, z1: span.z1, rotation: e.rotation,
        eccentricityX: ex, eccentricityY: ey, columnId: e.columnId ?? null,
        typeId: e.typeId, typeName: type.name ?? null, typeCode: type.code ?? null,
        ...mat, props, mark: e.mark, order: e.order,
        estrutural: e.estrutural === true,
      });
    } else if (isWall(e)) {
      plates.push(wallPlate(p, e));
    } else if (isSlab(e) || isFloor(e)) {
      plates.push(surfacePlate(p, e));
    }
  }

  return {
    nodes, bars, plates, footings,
    counts: { nodes: nodes.length, bars: bars.length, plates: plates.length, footings: footings.length },
  };
}
