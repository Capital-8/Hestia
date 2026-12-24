import {
  arcFromSagitta as arcFromSagittaGeom,
  arcPointAt,
  arcTangentAt,
  intersectLines,
  type MultiPolygon,
  type Vec2,
} from '@hestia/geom';
import {
  beamAxisPolyline,
  beamJustifyOffsets,
  beamLength,
  findBeamType,
  type Beam,
} from './beam.ts';
import { add, distPontoContorno, mul, pontoDentro, sub } from './lajePaineisGeometria.ts';
import { levelElevation } from './queries.ts';
import type { Project } from './types.ts';

const EPS = 1e-9;
const TOL_ALTURA = 1e-3;
const TOL_LADO = 0.002;
const RAIO_INICIAL = 1e-4;

export interface VigaInfo {
  beam: Beam;
  o1: number;
  o2: number;
  sMid: number;
  width: number;
  halfWidth: number;
  comp: number;
  eixo: Vec2[];
}

export function vigaInfo(b: Beam, p: Project): VigaInfo {
  const tipo = findBeamType(p, b.typeId);
  const off = beamJustifyOffsets(b, tipo);
  const comp = beamLength(b);
  const eixo = beamAxisPolyline(b, off.sMid, 0.005);
  return {
    beam: b,
    o1: off.o1,
    o2: off.o2,
    sMid: off.sMid,
    width: off.width,
    halfWidth: off.width / 2,
    comp,
    eixo,
  };
}

export function pontoViga(info: VigaInfo, t: number, s: number): Vec2 {
  const b = info.beam;
  const arc = b.sag ? arcFromSagittaInfo(b) : null;
  if (arc) {
    // Importação local para manter o módulo leve e a fórmula igual à de beam.ts.
    return pontoArco(arc, t, s);
  }
  const dx = b.b.x - b.a.x;
  const dy = b.b.y - b.a.y;
  const len = Math.hypot(dx, dy);
  if (len < EPS) return { x: b.a.x, y: b.a.y };
  const ux = dx / len;
  const uy = dy / len;
  const nx = -uy;
  const ny = ux;
  return { x: b.a.x + ux * t + nx * s, y: b.a.y + uy * t + ny * s };
}

function arcFromSagittaInfo(b: Beam) {
  return arcFromSagittaGeom(b.a, b.b, b.sag ?? 0);
}

function pontoArco(arc: NonNullable<ReturnType<typeof arcFromSagittaInfo>>, t: number, s: number): Vec2 {
  return arcPointAt(arc, t, s);
}

function normalViga(info: VigaInfo, t: number): Vec2 {
  const b = info.beam;
  const arc = b.sag ? arcFromSagittaInfo(b) : null;
  if (arc) {
    const tg = arcTangentAt(arc, t);
    return { x: -tg.y, y: tg.x };
  }
  const dx = b.b.x - b.a.x;
  const dy = b.b.y - b.a.y;
  const len = Math.hypot(dx, dy);
  if (len < EPS) return { x: 0, y: 1 };
  return { x: -dy / len, y: dx / len };
}

/** Distância percorrida dentro do contorno a partir de uma face, na direção para fora da viga. */
function profundidadeDentro(poly: MultiPolygon, origem: Vec2, dir: Vec2): number {
  const p0 = add(origem, mul(dir, RAIO_INICIAL));
  if (!pontoDentro(poly, p0)) return 0;
  let best = Infinity;
  for (const pl of poly) {
    for (const r of pl) {
      for (let i = 0; i < r.length; i++) {
        const a = r[i]!;
        const b = r[(i + 1) % r.length]!;
        const ab = sub(b, a);
        if (Math.hypot(ab.x, ab.y) < EPS) continue;
        const hit = intersectLines(origem, dir, a, ab);
        if (!hit) continue;
        if (hit.t > RAIO_INICIAL * 0.5 && hit.t < best && hit.u >= -1e-9 && hit.u <= 1 + 1e-9) best = hit.t;
      }
    }
  }
  return Number.isFinite(best) ? Math.max(0, best) : 0;
}

export type ClasseViga = { tipo: 'cortar' } | { tipo: 'encostar'; lado: 'esq' | 'dir' } | { tipo: 'fora' };

export function classificarViga(info: VigaInfo, poly: MultiPolygon, tambem?: MultiPolygon): ClasseViga {
  if (info.comp < 1e-6) return { tipo: 'fora' };
  let cortar = 0;
  let esq = 0;
  let dir = 0;
  const N = 9;
  for (let i = 0; i < N; i++) {
    const f = 0.1 + (0.8 * i) / (N - 1);
    const t = info.comp * f;
    const n = normalViga(info, t);
    const oL = pontoViga(info, t, info.o2);
    const oR = pontoViga(info, t, info.o1);
    const dL = Math.max(profundidadeDentro(poly, oL, n), tambem ? profundidadeDentro(tambem, oL, n) : 0);
    const dR = Math.max(
      profundidadeDentro(poly, oR, { x: -n.x, y: -n.y }),
      tambem ? profundidadeDentro(tambem, oR, { x: -n.x, y: -n.y }) : 0,
    );
    if (dL <= TOL_LADO && dR <= TOL_LADO) continue;
    const lim = info.halfWidth + 1e-6;
    if (dL > lim && dR > lim) {
      cortar++;
    } else if (dL <= lim && dR > lim) {
      esq++;
    } else if (dR <= lim && dL > lim) {
      dir++;
    } else if (dL > dR) {
      dir++;
    } else if (dR > dL) {
      esq++;
    } else {
      cortar++;
    }
  }
  if (cortar === 0 && esq === 0 && dir === 0) return { tipo: 'fora' };
  if (cortar >= esq && cortar >= dir) return { tipo: 'cortar' };
  return { tipo: 'encostar', lado: esq >= dir ? 'esq' : 'dir' };
}

export function estaPertoDeContorno(pt: Vec2, rings: readonly (readonly Vec2[])[], tol: number): boolean {
  return distPontoContorno(pt, rings) <= tol;
}

export function motivoAlturaOk(p: Project, b: Beam, slabTop: number, slabBottom: number): boolean {
  const z1 = levelElevation(p, b.levelId) + b.zOffset;
  // O topo da viga precisa estar na altura da laje (entre a face inferior e a superior, com folga de 1 mm).
  // Nada de cálculo estrutural: só a compatibilidade vertical com a espessura do tipo de laje.
  return z1 >= slabBottom - TOL_ALTURA && z1 <= slabTop + TOL_ALTURA;
}
