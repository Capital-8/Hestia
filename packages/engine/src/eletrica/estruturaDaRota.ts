import {
  beamAxisPolyline, beamElevationSpan, beamPolygon, columnElevationSpan, columnPolygon, findBeamType, findColumnType,
  type Beam, type Column, type Id, type Project,
} from '@hestia/model';
import type { Vec2 } from '@hestia/geom';
import type { V3 } from './rotaPorTuboBase.ts';

/*
 * Pilares e vigas como prismas (contorno em planta e faixa de cota absoluta), para conferir o caminho do eletroduto. O contorno
 * e a faixa são os do modelo: pilar redondo ou em perfil I pelo contorno real; viga curva e justificada pelo polígono dela (a
 * viga em perfil vale pelo retângulo que a envolve em corte). O pilar não se atravessa; a viga só de passagem.
 */

export interface PrismaEstrutural {
  id: Id;
  contorno: readonly Vec2[];
  /** Eixo em planta, para saber a direção local da viga; vazio no pilar. */
  eixo: readonly Vec2[];
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  z0: number;
  z1: number;
}

/** Desvio mínimo (graus) entre o tubo e o eixo da viga para contar como travessia, e não como tubo correndo por dentro dela. */
export const TRAVESSIA_MINIMA_GRAUS = 60;

function prisma(id: Id, contorno: readonly Vec2[], eixo: readonly Vec2[], z0: number, z1: number): PrismaEstrutural {
  const xs = contorno.map((q) => q.x);
  const ys = contorno.map((q) => q.y);
  return { id, contorno, eixo, minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys), z0, z1 };
}

export function prismaDoPilar(p: Project, c: Column): PrismaEstrutural {
  const { z0, height } = columnElevationSpan(p, c);
  return prisma(c.id, columnPolygon(c, findColumnType(p, c.typeId)), [], z0, z0 + height);
}

export function prismaDaViga(p: Project, b: Beam): PrismaEstrutural {
  const tipo = findBeamType(p, b.typeId);
  const { z0, z1 } = beamElevationSpan(p, b, tipo);
  return prisma(b.id, beamPolygon(b, tipo), beamAxisPolyline(b), z0, z1);
}

function distanciaAoTrecho(x: number, y: number, a: Vec2, b: Vec2): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / l2)) : 0;
  return Math.hypot(x - a.x - t * dx, y - a.y - t * dy);
}

/** O ponto está no prisma, inflado de `folga` (negativa encolhe). */
export function noPrisma(s: PrismaEstrutural, x: number, y: number, z: number, folga = 0): boolean {
  if (z <= s.z0 - folga || z >= s.z1 + folga) return false;
  if (x <= s.minX - folga || x >= s.maxX + folga || y <= s.minY - folga || y >= s.maxY + folga) return false;
  let dentro = false;
  let borda = Infinity;
  for (let i = 0, j = s.contorno.length - 1; i < s.contorno.length; j = i++) {
    const a = s.contorno[i]!;
    const b = s.contorno[j]!;
    if (a.y > y !== b.y > y && x < a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)) dentro = !dentro;
    borda = Math.min(borda, distanciaAoTrecho(x, y, a, b));
  }
  return folga >= 0 ? dentro || borda < folga : dentro && borda > -folga;
}

/** O trecho `a`→`b` passa pela viga, no ponto `em`, sem correr ao longo dela (a prumo sempre passa). */
export function atravessaDeTraves(viga: PrismaEstrutural, a: V3, b: V3, em: Vec2): boolean {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const h = Math.hypot(dx, dy);
  if (h < 1e-6 || h < 0.3 * Math.abs(b[2] - a[2])) return true;
  let perto = Infinity;
  let ux = 1;
  let uy = 0;
  for (let i = 1; i < viga.eixo.length; i++) {
    const de = viga.eixo[i - 1]!;
    const ate = viga.eixo[i]!;
    const d = distanciaAoTrecho(em.x, em.y, de, ate);
    const l = Math.hypot(ate.x - de.x, ate.y - de.y);
    if (d < perto && l > 0) {
      perto = d;
      ux = (ate.x - de.x) / l;
      uy = (ate.y - de.y) / l;
    }
  }
  return Math.abs(dx * ux + dy * uy) / h <= Math.cos((TRAVESSIA_MINIMA_GRAUS * Math.PI) / 180) + 1e-6;
}
