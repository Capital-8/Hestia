import { buildFrame, pointAt, ServicoTerreno, servicoTerreno } from '@hestia/engine';
import {
  isFloor,
  isSlab,
  isTerrain,
  isTerrainRegion,
  isWall,
  levelElevation,
  wallBaseElevation,
  wallHeight,
  type HospedeiroPlanta,
  type Id,
  type Project,
  type Trepadeira,
} from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { PointerInfo, SegmentoPrevia3D, Tool } from './types.ts';

/*
 * Prévia 3D das ferramentas de vegetação. O apoio sob o cursor é calculado UMA vez por aqui e serve à prévia e ao
 * clique: o que aparece translúcido é exatamente o que o clique grava.
 */

type V3 = [number, number, number];

/** Onde a vegetação se apoia no ponto apontado na vista 3D. */
export interface ApoioVegetacao {
  levelId: Id;
  at: Vec2;
  /** Cota absoluta (m) do pé da planta: a mesma que as vistas calculam para o elemento gravado. */
  z: number;
  hospedeiro: HospedeiroPlanta;
  hospedeiroId?: Id;
  cotaBase: number;
}

/** O que a vista 3D desenha em malha translúcida (os contornos saem de `preview3d`). */
export type FantasmaVegetacao =
  | { tipo: 'planta'; especieId: string; x: number; y: number; z: number; altura: number; copa: number; giro: number }
  /** Faixa vertical sobre uma face: pares (base, topo) ao longo da parede. */
  | { tipo: 'faixa'; pontos: V3[] };

export interface ToolComFantasma extends Tool {
  fantasma3d(): FantasmaVegetacao | null;
  /** O cursor saiu da vista: a prévia some até o próximo movimento. */
  esconderPrevia3d(): void;
}

export function temFantasma3d(t: Tool): t is ToolComFantasma {
  return typeof (t as Partial<ToolComFantasma>).fantasma3d === 'function';
}

/** Cota do terreno em cada ponto, numa consulta só; `reserva` onde não há terreno nem kernel. */
export function cotasNoTerreno(p: Project, pontos: readonly Vec2[], reserva: number): number[] {
  if (!ServicoTerreno.temTerreno(p)) return pontos.map(() => reserva);
  let cotas: ReturnType<ReturnType<typeof servicoTerreno>['cotaDoTerreno']> = null;
  try {
    cotas = servicoTerreno().cotaDoTerreno(p, pontos, 1);
  } catch {
    cotas = null;
  }
  return pontos.map((_, i) => {
    const z = cotas?.[i]?.z;
    return typeof z === 'number' && Number.isFinite(z) ? z : reserva;
  });
}

/**
 * Apoio sob o cursor na vista 3D: terreno (ou região dele), laje ou piso, o que estiver na frente. Parede, telhado,
 * móvel ou o vazio não apoiam planta: `null`.
 */
export function apoioSob(p: Project, nivelAtivo: Id, ptr: PointerInfo): ApoioVegetacao | null {
  const s = ptr.superficies3d?.[0];
  if (!s) return null;
  const el = p.elements[s.elementId];
  if (!el) return null;
  const at = { x: s.ponto[0], y: s.ponto[1] };
  if (isTerrain(el) || isTerrainRegion(el)) {
    const kernel = cotasNoTerreno(p, [at], Number.NaN)[0]!;
    // A lateral e o fundo do bloco do terreno não são apoio: a planta iria parar no topo, longe do cursor.
    if (Number.isFinite(kernel) && Math.abs(kernel - s.ponto[2]) > 0.1) return null;
    const z = Number.isFinite(kernel) ? kernel : levelElevation(p, nivelAtivo);
    return { levelId: nivelAtivo, at, z, hospedeiro: 'terreno', cotaBase: 0 };
  }
  if (isFloor(el) || isSlab(el)) {
    const elev = levelElevation(p, el.levelId);
    const cotaBase = Math.round((s.ponto[2] - elev) * 1e4) / 1e4;
    return { levelId: el.levelId, at, z: elev + cotaBase, hospedeiro: 'laje', hospedeiroId: el.id, cotaBase };
  }
  return null;
}

export function circuloEm(at: Vec2, r: number, n = 40): Vec2[] {
  return Array.from({ length: n }, (_, i) => ({ x: at.x + Math.cos((i / n) * Math.PI * 2) * r, y: at.y + Math.sin((i / n) * Math.PI * 2) * r }));
}

/** Folga (m) para o traço não sumir dentro da superfície. */
const FOLGA = 0.02;

/** Cotas do contorno sobre o apoio: acompanham o terreno; em laje ou piso, ficam na cota do apoio. */
export function cotasSobreApoio(p: Project, a: ApoioVegetacao, pontos: readonly Vec2[]): number[] {
  return a.hospedeiro === 'terreno' ? cotasNoTerreno(p, pontos, a.z) : pontos.map(() => a.z);
}

export function polilinha3d(pts: readonly Vec2[], z: readonly number[], fechada: boolean, estilo: { dashed?: boolean; invalid?: boolean } = {}): SegmentoPrevia3D[] {
  const n = fechada ? pts.length : pts.length - 1;
  const out: SegmentoPrevia3D[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % pts.length;
    out.push({ a: [pts[i]!.x, pts[i]!.y, z[i]! + FOLGA], b: [pts[j]!.x, pts[j]!.y, z[j]! + FOLGA], ...estilo });
  }
  return out;
}

/** Faixa que a trepadeira vai cobrir na face da parede: pares (base, topo), com a altura limitada à da parede. */
export function faixaDaTrepadeira(p: Project, t: Pick<Trepadeira, 'hostId' | 'face' | 'altura' | 'espessura' | 'de' | 'ate'>): V3[] {
  const w = p.elements[t.hostId];
  if (!isWall(w)) return [];
  const type = p.wallTypes[w.typeId];
  if (!type) return [];
  const f = buildFrame(w, type);
  if (!f) return [];
  const z0 = wallBaseElevation(p, w);
  const z1 = z0 + Math.min(t.altura, wallHeight(p, w));
  const sinal = t.face === 'a' ? 1 : -1;
  const s = (t.face === 'a' ? f.sHi : f.sLo) + sinal * (t.espessura / 2 + FOLGA);
  const n = f.arc ? Math.max(4, Math.ceil(f.length / 0.4)) : 1;
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const u = f.length * (t.de + ((t.ate - t.de) * i) / n);
    const q = pointAt(f, u, s);
    out.push([q.x, q.y, z0], [q.x, q.y, z1]);
  }
  return out;
}

export function contornoDaFaixa(pontos: readonly V3[]): SegmentoPrevia3D[] {
  const out: SegmentoPrevia3D[] = [];
  const n = pontos.length / 2;
  if (n < 2) return out;
  for (let i = 0; i + 1 < n; i++) {
    out.push({ a: pontos[i * 2]!, b: pontos[i * 2 + 2]! }, { a: pontos[i * 2 + 1]!, b: pontos[i * 2 + 3]! });
  }
  out.push({ a: pontos[0]!, b: pontos[1]! }, { a: pontos[n * 2 - 2]!, b: pontos[n * 2 - 1]! });
  return out;
}
