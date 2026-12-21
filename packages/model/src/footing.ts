/* eslint-disable max-lines -- tipos e geometria de sapatas e estacas no mesmo módulo. */
import { ringArea, type Vec2 } from '@hestia/geom';
import type { ArmaduraDef } from './armadura.ts';
import type { Lang } from './i18n.ts';
import { criarCachePorNivel } from './nivelCache.ts';
import { levelElevation } from './queries.ts';
import { isFooting, isPile, type Id, type Project } from './types.ts';
import { selfIntersects } from './validateFloors.ts';

export type FootingShape = 'retangular' | 'piramidal' | 'blocoEstaca';
export type PileArmaduraSecao = 'circular' | 'quadrada';

/** Penetração padrão da estaca no bloco (m): trecho acima da face inferior do bloco. */
export const ESTACA_PENETRACAO_PADRAO_M = 0.1;

/** Posição/configuração de uma estaca dentro de um bloco sob estaca (coordenadas locais relativas ao centro do bloco). */
export interface FootingPilePlacement {
  id?: Id;
  /** Tipo reutilizável de estaca (`Project.pileTypes`). */
  pileTypeId: Id;
  /** Posição do centro da estaca em planta (m), relativa ao centro do bloco, antes de excentricidade/rotação. */
  x: number;
  y: number;
  /** Parte da estaca que entra no bloco, acima da face inferior do bloco (m). */
  penetracaoM: number;
  /** Trecho da estaca abaixo da face inferior do bloco (m). */
  trechoAbaixoM: number;
}

export interface FootingType {
  id: Id;
  name: string;
  code: string;
  description: string;
  width: number;
  length: number;
  thickness: number;
  materialId: string;
  cost: number;
  /** Modelo geométrico do tipo. Ausente/`retangular` = comportamento histórico. */
  shape?: FootingShape;
  /** Sapata piramidal (tronco de pirâmide): largura/comprimento do topo (default = metade da base). */
  topWidth?: number;
  topLength?: number;
  /** Sapata piramidal: altura do prisma reto inferior antes do tronco (m, default 0). */
  baseHeight?: number;
  /** Bloco sob estaca: estacas posicionadas no bloco (reutilizam `Project.pileTypes`). */
  piles?: FootingPilePlacement[];
  /** Regras paramétricas de armadura do tipo. Ausente = sem regras. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão do tipo (mm) usado quando a regra não define `recobrimentoMm`. Ausente = 25 mm. */
  recobrimentoMm?: number;
}

/** Tipo reutilizável de estaca (fuste circular de concreto + armadura longitudinal/estribos). */
export interface PileType {
  id: Id;
  name: string;
  code: string;
  description: string;
  /** Raio do fuste circular da estaca (m). Diâmetro = 2 × radiusM. */
  radiusM: number;
  materialId: string;
  cost?: number;
  /** Forma da armadura interna (indicada no desenho): circular (estribo redondo) ou quadrada (4 cantos + estribo quadrado). */
  secaoArmadura?: PileArmaduraSecao;
  /** Regras paramétricas de armadura da estaca (mesmo schema dos pilares: longitudinal e estribo). */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão do tipo (mm) quando a regra não define `recobrimentoMm`. Ausente = 25 mm. */
  recobrimentoMm?: number;
}

/** Estaca isolada (fuste circular de concreto armado): topo no nível + deslocamento e comprimento abaixo. */
export interface Pile {
  id: Id;
  kind: 'pile';
  typeId: Id;
  levelId: Id;
  at: Vec2;
  rotation: number;
  /** Comprimento do fuste abaixo do topo (m). */
  length: number;
  /** Deslocamento vertical do topo em relação à cota do nível (m). Ausente = 0. */
  topOffset?: number;
  mark: string;
  comments: string;
  order: number;
  /** Marca estrutural opcional do elemento (ex.: E1). Ausente = sem marca estrutural. */
  marca?: string;
  /** Marca travada por edição manual: a renumeração nunca a altera e reserva o número. Ausente = falsa. */
  marcaFixa?: boolean;
  /** Armadura própria do elemento (substitui a do tipo quando presente; `[]` = sem barras). Ausente = usa a do tipo. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão próprio (mm) para as regras deste elemento; substitui o do tipo quando presente. Ausente = usa o do tipo. */
  recobrimentoMm?: number;
  /** Sobrescrita manual da numeração das posições da tabela de ferros: chave da barra idêntica → número da posição (N). Aditivo. */
  armaduraPosicoes?: Record<string, number>;
  /** Marca a instância como estrutural. Ausente = false. */
  estrutural?: boolean;
}

export interface Footing {
  id: Id;
  kind: 'footing';
  typeId: Id;
  levelId: Id;
  at: Vec2;
  rotation: number;
  heightOffset: number;
  eccentricityX?: number;
  eccentricityY?: number;
  /** Contorno poligonal livre em planta, relativo a `at` (e ao deslocamento de excentricidade) antes de `rotation`. */
  outline?: Vec2[];
  columnId?: Id | null;
  mark: string;
  comments: string;
  order: number;
  /** Marca estrutural opcional do elemento (ex.: S1 ou B1 em bloco), única por tipo de elemento. Ausente = sem marca estrutural. */
  marca?: string;
  /** Marca travada por edição manual: a renumeração nunca a altera e reserva o número. Ausente = falsa. */
  marcaFixa?: boolean;
  /** Armadura própria do elemento (substitui a do tipo quando presente; `[]` = sem barras). Ausente = usa a do tipo. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão próprio (mm) para as regras deste elemento; substitui o do tipo quando presente. Ausente = usa o do tipo. */
  recobrimentoMm?: number;
  /** Sobrescrita manual da numeração das posições da tabela de ferros: chave da barra idêntica → número da posição (N). Aditivo. */
  armaduraPosicoes?: Record<string, number>;
  /** Marca a instância como estrutural. Ausente = false. */
  estrutural?: boolean;
}

export function footingTypes(lang: Lang = 'pt'): FootingType[] {
  const pt = lang === 'pt';
  return [
    {
      id: 'ft_iso_100x100',
      name: pt ? 'Sapata Isolada 100×100×40 cm' : 'Isolated Footing 100×100×40 cm',
      code: 'SP-01',
      description: pt ? 'Sapata isolada retangular de concreto armado 100×100×40 cm' : 'Reinforced concrete rectangular isolated footing 100×100×40 cm',
      shape: 'retangular',
      width: 1.0,
      length: 1.0,
      thickness: 0.4,
      materialId: 'mat_concreto',
      cost: 650,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
      ],
    },
    {
      id: 'ft_iso_150x150',
      name: pt ? 'Sapata Isolada 150×150×50 cm' : 'Isolated Footing 150×150×50 cm',
      code: 'SP-02',
      description: pt ? 'Sapata isolada retangular de concreto armado 150×150×50 cm' : 'Reinforced concrete rectangular isolated footing 150×150×50 cm',
      shape: 'retangular',
      width: 1.5,
      length: 1.5,
      thickness: 0.5,
      materialId: 'mat_concreto',
      cost: 1150,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
      ],
    },
    {
      id: 'ft_pir_150x150',
      name: pt ? 'Sapata Piramidal 150×150×60 cm' : 'Pyramidal Footing 150×150×60 cm',
      code: 'SP-03',
      description: pt ? 'Sapata piramidal (tronco de pirâmide) de concreto armado 150×150×60 cm, topo 75×75 cm' : 'Reinforced concrete pyramidal footing (frustum) 150×150×60 cm, top 75×75 cm',
      shape: 'piramidal',
      width: 1.5,
      length: 1.5,
      thickness: 0.6,
      topWidth: 0.75,
      topLength: 0.75,
      baseHeight: 0,
      materialId: 'mat_concreto',
      cost: 900,
      armadura: [
        { papel: 'malha', direcao: 'x', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'malha', direcao: 'y', face: 'inferior', bitolaMm: 10, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'malha', direcao: 'x', face: 'superior', bitolaMm: 8, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'malha', direcao: 'y', face: 'superior', bitolaMm: 8, espacamentoCm: 15, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'estribo', bitolaMm: 8, quantidade: 2, gancho: 135, recobrimentoMm: 25, material: 'CA-50' },
      ],
    },
    {
      id: 'ft_bloco_80x80',
      name: pt ? 'Bloco de Coroamento 80×80×60 cm' : 'Pile Cap 80×80×60 cm',
      code: 'BL-01',
      description: pt ? 'Bloco de coroamento sobre estaca (gaiola de estribos) 80×80×60 cm' : 'Pile cap on pile (stirrup cage) 80×80×60 cm',
      shape: 'blocoEstaca',
      width: 0.8,
      length: 0.8,
      thickness: 0.6,
      materialId: 'mat_concreto',
      cost: 590,
      piles: [
        { pileTypeId: 'pt_conc_30', x: 0, y: 0, penetracaoM: ESTACA_PENETRACAO_PADRAO_M, trechoAbaixoM: 4 },
      ],
      armadura: [
        { papel: 'estribo', bitolaMm: 8, quantidade: 2, gancho: 135, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'estriboVertical', direcao: 'x', bitolaMm: 8, quantidade: 2, gancho: 135, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'estriboVertical', direcao: 'y', bitolaMm: 8, quantidade: 2, gancho: 135, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'diagonalX', direcao: 'diagonalAmbas', bitolaMm: 8, quantidade: 1, gancho: 135, recobrimentoMm: 25, material: 'CA-50' },
      ],
    },
  ];
}

export const DEFAULT_FOOTING_TYPES: FootingType[] = footingTypes('pt');

/** Tipos de estaca padrão (reutilizáveis em blocos sob estaca). */
export function pileTypes(lang: Lang = 'pt'): PileType[] {
  const pt = lang === 'pt';
  return [
    {
      id: 'pt_conc_30',
      name: pt ? 'Estaca de Concreto Ø30 cm' : 'Concrete Pile Ø30 cm',
      code: 'ES-01',
      description: pt ? 'Estaca de concreto armado com fuste circular de 30 cm de diâmetro' : 'Reinforced concrete pile, 30 cm circular shaft',
      radiusM: 0.15,
      materialId: 'mat_concreto',
      cost: 180,
      secaoArmadura: 'circular',
      recobrimentoMm: 25,
      armadura: [
        { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' },
        { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' },
      ],
    },
  ];
}

export const DEFAULT_PILE_TYPES: PileType[] = pileTypes('pt');

/** Mapa de tipos de estaca do projeto, preenchendo os padrões quando `project.pileTypes` ainda não existe. */
export function pileTypeMap(p: Project): Record<Id, PileType> {
  return {
    ...Object.fromEntries(DEFAULT_PILE_TYPES.map((t) => [t.id, t])),
    ...(p.pileTypes ?? {}),
  };
}

export function findPileType(p: Project, typeId: Id): PileType {
  const map = pileTypeMap(p);
  return map[typeId] ?? DEFAULT_PILE_TYPES[0]!;
}

/**
 * Completa o catálogo com os tipos padrão ausentes e atualiza apenas tipos padrão legados intocados (mesma geometria e
 * sem armadura/estacas configuradas) para o modelo/armadura pré-configurados atuais. Tipos editados pelo usuário são
 * preservados como estão. Idempotente.
 */
export function footingTypeMap(p: Pick<Project, 'footingTypes'>): Record<Id, FootingType> {
  const out: Record<Id, FootingType> = Object.fromEntries(
    DEFAULT_FOOTING_TYPES.map((t) => [t.id, { ...t, ...(t.piles ? { piles: t.piles.map((pl) => ({ ...pl })) } : {}), ...(t.armadura ? { armadura: t.armadura.map((r) => ({ ...r })) } : {}) }]),
  );
  const atuais = p.footingTypes ?? {};
  for (const [id, t] of Object.entries(atuais)) out[id] = t;
  const sameDims = (a: { width: number; length: number; thickness: number }, b: { width: number; length: number; thickness: number }): boolean =>
    Math.abs(a.width - b.width) < 1e-9 && Math.abs(a.length - b.length) < 1e-9 && Math.abs(a.thickness - b.thickness) < 1e-9;
  for (const def of DEFAULT_FOOTING_TYPES) {
    const cur = atuais[def.id];
    if (!cur) continue;
    const legadoSemArmadura = !Array.isArray(cur.armadura) && !(cur.piles && cur.piles.length > 0);
    if (!sameDims(cur, def)) continue;
    if (def.shape === 'retangular' && legadoSemArmadura && (cur.shape === undefined || cur.shape === 'retangular')) {
      out[def.id] = { ...cur, shape: 'retangular', ...(def.armadura ? { armadura: def.armadura.map((r) => ({ ...r })) } : {}) };
    } else if (def.shape === 'piramidal' && legadoSemArmadura && (cur.shape === undefined || cur.shape === 'piramidal')) {
      out[def.id] = {
        ...cur,
        shape: 'piramidal',
        topWidth: cur.topWidth ?? def.topWidth,
        topLength: cur.topLength ?? def.topLength,
        baseHeight: cur.baseHeight ?? def.baseHeight,
        ...(def.armadura ? { armadura: def.armadura.map((r) => ({ ...r })) } : {}),
      };
    } else if (def.shape === 'blocoEstaca' && legadoSemArmadura && (cur.shape === undefined || cur.shape === 'blocoEstaca')) {
      out[def.id] = {
        ...cur,
        shape: 'blocoEstaca',
        piles: cur.piles && cur.piles.length > 0 ? cur.piles : (def.piles ?? []).map((pl) => ({ ...pl })),
        ...(def.armadura ? { armadura: def.armadura.map((r) => ({ ...r })) } : {}),
      };
    }
  }
  return out;
}

export function findFootingType(p: Project, typeId: Id): FootingType {
  const map = footingTypeMap(p);
  return map[typeId] ?? DEFAULT_FOOTING_TYPES[0]!;
}

export const footingsOnLevel = criarCachePorNivel(isFooting);

export function makeFooting(
  input: { id: Id; typeId: Id; levelId: Id; at: Vec2 } & Partial<Omit<Footing, 'id' | 'kind' | 'order'>>,
): Omit<Footing, 'order'> {
  return {
    kind: 'footing',
    rotation: 0,
    heightOffset: 0,
    eccentricityX: 0,
    eccentricityY: 0,
    columnId: null,
    mark: '',
    comments: '',
    ...input,
  };
}

/**
 * Valida o contorno livre de sapata (`Footing.outline`): >= 3 pontos finitos, anel simples (sem auto-interseção) e área
 * não nula. Devolve a primeira mensagem legível, ou `null` se válido. O ponto final repetindo o inicial é tolerado.
 */
export function footingOutlineIssue(outline: unknown): string | null {
  if (!Array.isArray(outline)) return 'Contorno da sapata deve ser uma lista de pontos.';
  if (outline.length < 3) return `Contorno da sapata precisa de ao menos 3 pontos (recebeu ${outline.length}).`;
  const pts: Vec2[] = [];
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i] as Partial<Vec2> | null | undefined;
    if (!p || typeof p !== 'object' || typeof p.x !== 'number' || typeof p.y !== 'number' || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      return `Ponto ${i + 1} do contorno da sapata inválido (x e y finitos).`;
    }
    pts.push({ x: p.x, y: p.y });
  }
  const ring = pts.length > 3 && pts[0]!.x === pts[pts.length - 1]!.x && pts[0]!.y === pts[pts.length - 1]!.y ? pts.slice(0, -1) : pts;
  if (ring.length < 3) return 'Contorno da sapata precisa de ao menos 3 pontos distintos.';
  if (selfIntersects(ring)) return 'Contorno da sapata se cruza consigo mesmo.';
  if (Math.abs(ringArea(ring)) <= 1e-9) return 'Contorno da sapata tem área nula.';
  return null;
}

/**
 * Polígono da sapata em planta, em coordenadas de mundo. Usa `outline` (relativo a `at` + excentricidade, antes de
 * `rotation`) quando presente e válido (>= 3 pontos); senão o retângulo `width × length` do tipo, como antes.
 */
export function footingPolygon(
  f: Pick<Footing, 'at' | 'rotation' | 'eccentricityX' | 'eccentricityY' | 'outline'>,
  t?: Pick<FootingType, 'width' | 'length'>,
): [Vec2, Vec2, Vec2, Vec2] {
  const hw = (t?.width ?? 1.0) / 2;
  const hl = (t?.length ?? 1.0) / 2;
  const ex = f.eccentricityX ?? 0;
  const ey = f.eccentricityY ?? 0;
  const cos = Math.cos(f.rotation);
  const sin = Math.sin(f.rotation);
  const base: Vec2[] =
    Array.isArray(f.outline) && f.outline.length >= 3
      ? f.outline
      : [
          { x: -hw, y: -hl },
          { x: hw, y: -hl },
          { x: hw, y: hl },
          { x: -hw, y: hl },
        ];
  return base.map((pt) => {
    const lx = pt.x + ex;
    const ly = pt.y + ey;
    return {
      x: f.at.x + lx * cos - ly * sin,
      y: f.at.y + lx * sin + ly * cos,
    };
  }) as [Vec2, Vec2, Vec2, Vec2];
}

export function footingElevationSpan(
  p: Project,
  f: Footing,
  t?: Pick<FootingType, 'thickness'>,
): { z0: number; z1: number; thickness: number } {
  const thickness = t?.thickness ?? 0.4;
  const z1 = levelElevation(p, f.levelId) + f.heightOffset;
  const z0 = z1 - thickness;
  return { z0, z1, thickness };
}


/** Dimensões normalizadas da forma da sapata/bloco (base, topo, prisma reto e tronco). */
export interface FootingShapeDims {
  shape: FootingShape;
  width: number;
  length: number;
  thickness: number;
  topWidth: number;
  topLength: number;
  baseHeight: number;
  slopedHeight: number;
}

/** Normaliza a geometria do tipo de sapata (legado sem `shape` = retangular). */
export function footingShapeDims(t: Pick<FootingType, 'width' | 'length' | 'thickness' | 'shape' | 'topWidth' | 'topLength' | 'baseHeight'>): FootingShapeDims {
  const width = Math.max(0, t.width);
  const length = Math.max(0, t.length);
  const thickness = Math.max(0, t.thickness);
  const shape: FootingShape = t.shape === 'piramidal' || t.shape === 'blocoEstaca' ? t.shape : 'retangular';
  if (shape !== 'piramidal') {
    return { shape, width, length, thickness, topWidth: width, topLength: length, baseHeight: 0, slopedHeight: thickness };
  }
  const topWidth = Math.min(width, t.topWidth !== undefined && Number.isFinite(t.topWidth) && t.topWidth > 0 ? t.topWidth : width * 0.5);
  const topLength = Math.min(length, t.topLength !== undefined && Number.isFinite(t.topLength) && t.topLength > 0 ? t.topLength : length * 0.5);
  const baseHeight = Math.min(thickness, Math.max(0, t.baseHeight !== undefined && Number.isFinite(t.baseHeight) ? t.baseHeight : 0));
  return { shape, width, length, thickness, topWidth, topLength, baseHeight, slopedHeight: thickness - baseHeight };
}

/** Largura/comprimento da seção horizontal da sapata piramidal a uma altura `zAbs` (entre z0 e z1). */
export function footingSectionAtZ(dims: FootingShapeDims, z0: number, _z1: number, zAbs: number): { width: number; length: number } {
  if (dims.shape !== 'piramidal' || !(dims.slopedHeight > 1e-9)) return { width: dims.width, length: dims.length };
  const zIniTronco = z0 + dims.baseHeight;
  const f = Math.min(1, Math.max(0, (zAbs - zIniTronco) / dims.slopedHeight));
  return {
    width: dims.width + (dims.topWidth - dims.width) * f,
    length: dims.length + (dims.topLength - dims.length) * f,
  };
}

/** Retângulo local [minX,minY,maxX,maxY] da seção horizontal da sapata piramidal em `zAbs`. */
export function footingSectionRectAtZ(dims: FootingShapeDims, z0: number, z1: number, zAbs: number): { hx: number; hy: number } {
  const sec = footingSectionAtZ(dims, z0, z1, zAbs);
  return { hx: sec.width / 2, hy: sec.length / 2 };
}

/** Altura local do concreto (topo da sapata piramidal) num ponto em coordenadas locais relativas ao centro. */
export function footingPyramidLocalTopZ(dims: FootingShapeDims, z0: number, z1: number, lx: number, ly: number): number {
  if (dims.shape !== 'piramidal' || !(dims.slopedHeight > 1e-9)) return z1;
  const ax = Math.abs(lx);
  const ay = Math.abs(ly);
  if (ax > dims.width / 2 + 1e-9 || ay > dims.length / 2 + 1e-9) return z1;
  let f = 1;
  const dw = (dims.width - dims.topWidth) / 2;
  const dl = (dims.length - dims.topLength) / 2;
  if (dw > 1e-9) f = Math.min(f, Math.max(0, (dims.width / 2 - ax) / dw));
  if (dl > 1e-9) f = Math.min(f, Math.max(0, (dims.length / 2 - ay) / dl));
  f = Math.min(1, Math.max(0, f));
  return z0 + dims.baseHeight + dims.slopedHeight * f;
}

/** Converte um ponto local relativo ao centro do bloco (x,y) em coordenadas de mundo, aplicando excentricidade/rotação. */
export function footingLocalToWorld(
  f: Pick<Footing, 'at' | 'rotation' | 'eccentricityX' | 'eccentricityY'>,
  lx: number,
  ly: number,
): Vec2 {
  const ex = f.eccentricityX ?? 0;
  const ey = f.eccentricityY ?? 0;
  const cos = Math.cos(f.rotation);
  const sin = Math.sin(f.rotation);
  const x = lx + ex;
  const y = ly + ey;
  return { x: f.at.x + x * cos - y * sin, y: f.at.y + x * sin + y * cos };
}

/** Retângulo em planta (mundo) centrado no bloco, com dimensões dadas (m). */
export function footingCenteredRectWorld(
  f: Pick<Footing, 'at' | 'rotation' | 'eccentricityX' | 'eccentricityY'>,
  width: number,
  length: number,
): Vec2[] {
  const hw = width / 2;
  const hl = length / 2;
  return [
    footingLocalToWorld(f, -hw, -hl),
    footingLocalToWorld(f, hw, -hl),
    footingLocalToWorld(f, hw, hl),
    footingLocalToWorld(f, -hw, hl),
  ];
}

/** Posição em planta (mundo) do centro de uma estaca no bloco (coordenadas locais relativas ao centro). */
export function footingPileWorld(
  f: Pick<Footing, 'at' | 'rotation' | 'eccentricityX' | 'eccentricityY'>,
  pile: Pick<FootingPilePlacement, 'x' | 'y'>,
): Vec2 {
  return footingLocalToWorld(f, pile.x, pile.y);
}

export function makePile(
  input: { id: Id; typeId: Id; levelId: Id; at: Vec2 } & Partial<Omit<Pile, 'id' | 'kind' | 'order'>>,
): Omit<Pile, 'order'> {
  return {
    kind: 'pile',
    rotation: 0,
    length: 4,
    topOffset: 0,
    mark: '',
    comments: '',
    ...input,
  };
}

/** Contorno circular da estaca isolada em planta (polígono de 24 lados). */
export function pilePolygon(
  pile: Pick<Pile, 'at'>,
  type: Pick<PileType, 'radiusM'>,
  lados = 24,
): Vec2[] {
  const r = Math.max(0, type.radiusM);
  const n = Math.max(8, Math.min(96, Math.round(lados)));
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    out.push({ x: pile.at.x + r * Math.cos(a), y: pile.at.y + r * Math.sin(a) });
  }
  return out;
}

/** Cota do topo e da ponta da estaca isolada (z0 <= z1). */
export function pileElevationSpan(
  p: Project,
  pile: Pick<Pile, 'levelId' | 'topOffset' | 'length'>,
): { z0: number; z1: number; length: number } {
  const length = Math.max(0, Number.isFinite(pile.length) ? pile.length : 0);
  const z1 = levelElevation(p, pile.levelId) + (pile.topOffset ?? 0);
  return { z0: z1 - length, z1, length };
}

export const pilesOnLevel = criarCachePorNivel(isPile);
