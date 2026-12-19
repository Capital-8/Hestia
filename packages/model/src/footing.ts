import { ringArea, type Vec2 } from '@hestia/geom';
import type { ArmaduraDef } from './armadura.ts';
import type { Lang } from './i18n.ts';
import { criarCachePorNivel } from './nivelCache.ts';
import { levelElevation } from './queries.ts';
import { isFooting, type Id, type Project } from './types.ts';
import { selfIntersects } from './validateFloors.ts';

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
  /** Regras paramétricas de armadura do tipo. Ausente = sem regras. */
  armadura?: ArmaduraDef[];
  /** Recobrimento padrão do tipo (mm) usado quando a regra não define `recobrimentoMm`. Ausente = 25 mm. */
  recobrimentoMm?: number;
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
      description: pt ? 'Sapata isolada de concreto armado 100×100×40 cm' : 'Reinforced concrete isolated footing 100×100×40 cm',
      width: 1.0,
      length: 1.0,
      thickness: 0.4,
      materialId: 'mat_concreto',
      cost: 650,
    },
    {
      id: 'ft_iso_150x150',
      name: pt ? 'Sapata Isolada 150×150×50 cm' : 'Isolated Footing 150×150×50 cm',
      code: 'SP-02',
      description: pt ? 'Sapata isolada de concreto armado 150×150×50 cm' : 'Reinforced concrete isolated footing 150×150×50 cm',
      width: 1.5,
      length: 1.5,
      thickness: 0.5,
      materialId: 'mat_concreto',
      cost: 1150,
    },
    {
      id: 'ft_bloco_80x80',
      name: pt ? 'Bloco de Coroamento 80×80×60 cm' : 'Pile Cap 80×80×60 cm',
      code: 'BL-01',
      description: pt ? 'Bloco de coroamento para estacas 80×80×60 cm' : 'Pile cap 80×80×60 cm',
      width: 0.8,
      length: 0.8,
      thickness: 0.6,
      materialId: 'mat_concreto',
      cost: 590,
    },
  ];
}

export const DEFAULT_FOOTING_TYPES: FootingType[] = footingTypes('pt');

export function footingTypeMap(p: Project): Record<Id, FootingType> {
  return p.footingTypes ?? Object.fromEntries(DEFAULT_FOOTING_TYPES.map((t) => [t.id, t]));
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
