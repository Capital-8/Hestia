import { levelElevation, type Id, type Project } from '@hestia/model';
import type { V3 } from './rotaPorTuboBase.ts';

/*
 * Pilares e vigas como prismas em planta com faixa de cota (absoluta), para o eletroduto desviar e para a conferência. O pilar não
 * se atravessa; a viga só de passagem (a prumo ou quase de través), nunca ao longo dela.
 */

export interface PrismaEstrutural {
  id: Id;
  cx: number;
  cy: number;
  /** Eixo local u (unitário) em planta; para a viga, o comprimento corre nele. */
  ux: number;
  uy: number;
  meiaU: number;
  meiaV: number;
  z0: number;
  z1: number;
}

/** Desvio mínimo (graus) entre o tubo e o eixo da viga para contar como travessia, e não como tubo correndo por dentro dela. */
export const TRAVESSIA_MINIMA_GRAUS = 60;

export function pilaresEVigas(p: Project): { pilares: PrismaEstrutural[]; vigas: PrismaEstrutural[] } {
  const pilares: PrismaEstrutural[] = [];
  const vigas: PrismaEstrutural[] = [];
  for (const e of Object.values(p.elements)) {
    if (e.kind === 'column') {
      const t = p.columnTypes?.[e.typeId] as { width?: number; depth?: number } | undefined;
      const z0 = levelElevation(p, e.levelId) + (e.baseOffset ?? 0);
      const z1 = e.topLevelId ? levelElevation(p, e.topLevelId) + (e.topOffset ?? 0) : z0 + (e.height ?? 2.8);
      const r = e.rotation ?? 0;
      pilares.push({ id: e.id, cx: e.at.x, cy: e.at.y, ux: Math.cos(r), uy: Math.sin(r), meiaU: (t?.width ?? 0.3) / 2, meiaV: (t?.depth ?? 0.3) / 2, z0, z1 });
    } else if (e.kind === 'beam') {
      const t = p.beamTypes?.[e.typeId] as { width?: number; depth?: number } | undefined;
      const topo = levelElevation(p, e.levelId) + (e.zOffset ?? 0);
      const l = Math.hypot(e.b.x - e.a.x, e.b.y - e.a.y) || 1;
      vigas.push({ id: e.id, cx: (e.a.x + e.b.x) / 2, cy: (e.a.y + e.b.y) / 2, ux: (e.b.x - e.a.x) / l, uy: (e.b.y - e.a.y) / l, meiaU: l / 2, meiaV: (t?.width ?? 0.2) / 2, z0: topo - (t?.depth ?? 0.4), z1: topo });
    }
  }
  return { pilares, vigas };
}

/** O ponto está no prisma, inflado de `folga`. */
export function noPrisma(s: PrismaEstrutural, x: number, y: number, z: number, folga = 0): boolean {
  if (z <= s.z0 - folga || z >= s.z1 + folga) return false;
  const dx = x - s.cx;
  const dy = y - s.cy;
  const alcance = s.meiaU + s.meiaV + 2 * folga;
  if (dx > alcance || dx < -alcance || dy > alcance || dy < -alcance) return false;
  return Math.abs(dx * s.ux + dy * s.uy) < s.meiaU + folga && Math.abs(-dx * s.uy + dy * s.ux) < s.meiaV + folga;
}

/** O trecho `a`→`b` passa pela viga sem correr ao longo dela (a prumo sempre passa). */
export function atravessaDeTraves(viga: PrismaEstrutural, a: V3, b: V3): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const h = Math.hypot(dx, dy);
  if (h < 1e-6 || h < 0.3 * Math.abs(b[2] - a[2])) return true;
  const aoLongo = Math.abs(dx * viga.ux + dy * viga.uy) / h;
  return aoLongo <= Math.cos((TRAVESSIA_MINIMA_GRAUS * Math.PI) / 180) + 1e-6;
}
