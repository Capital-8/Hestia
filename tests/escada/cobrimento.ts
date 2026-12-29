/** Cobrimento no próprio desenho do corte: eixo de barra e centro de ponto a cobrimento + raio do contorno do concreto. */
import { expect } from 'vitest';
import { pointInRing, union, type Vec2 } from '@hestia/geom';
import { PALETAS } from '../../packages/render/src/detalhamento/estilo.ts';
import type { DesenhoDetalhe } from '../../packages/render/src/detalhamento/tipos.ts';

export const TOL = 0.001;

export const concretoDe = (d: DesenhoDetalhe): Vec2[][] =>
  d.lista.fills.filter((f) => f.color === PALETAS.cor.concreto).flatMap((f) => f.polygons.map((r) => r[0]!)).filter((r) => r.length > 2);

export function distancia(q: Vec2, pts: readonly Vec2[]): number {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]!;
    const b = pts[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((q.x - a.x) * dx + (q.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    d = Math.min(d, Math.hypot(q.x - a.x - dx * t, q.y - a.y - dy * t));
  }
  return d;
}

/** Cobrimento das barras nos tipos de escada dos casos. */
const COBRIMENTO = 0.025;

/** Arestas do contorno do concreto (união das peças), menos onde a laje foi só interrompida no desenho. */
export function facesDoConcreto(d: DesenhoDetalhe, pecas: Vec2[][]): { uniao: Vec2[][]; faces: [Vec2, Vec2][] } {
  const uniao = union(...pecas.map((r) => [[r]])).flatMap((poly) => poly);
  const interrompida = (a: Vec2, b: Vec2): boolean =>
    Math.abs(a.x - b.x) < 1e-4 &&
    d.lista.strokes.some(
      (s) =>
        s.role === 'cota' && s.pts.length === 2 && s.pts.every((q) => Math.abs(q.x - a.x) < 1e-4) &&
        Math.min(s.pts[0]!.y, s.pts[1]!.y) < Math.min(a.y, b.y) + 1e-4 && Math.max(s.pts[0]!.y, s.pts[1]!.y) > Math.max(a.y, b.y) - 1e-4,
    );
  const faces = uniao.flatMap((r) => r.map((a, i): [Vec2, Vec2] => [a, r[(i + 1) % r.length]!])).filter(([a, b]) => !interrompida(a, b));
  return { uniao, faces };
}

export function conferirCobrimento(corte: DesenhoDetalhe, linhas: DesenhoDetalhe['lista']['strokes'], aneis: Vec2[][], modelo: { b: { bitolaMm: number }; pts: Vec2[] }[]): void {
  const contornos = corte.lista.strokes.filter((s) => s.role === 'contorno-concreto' && s.closed).map((s) => s.pts as Vec2[]);
  const { uniao, faces } = facesDoConcreto(corte, [...aneis, ...contornos]);
  const folga = (q: Vec2): number => (uniao.some((r) => [-0.001, 0, 0.001].some((d) => pointInRing({ x: q.x + d, y: q.y }, r))) ? Math.min(...faces.map((f) => distancia(q, f))) : -Math.min(...faces.map((f) => distancia(q, f))));
  const bitola = (q: Vec2): number => [...modelo].sort((u, v) => distancia(q, u.pts) - distancia(q, v.pts))[0]!.b.bitolaMm / 1000;
  // As barras desdobradas ficam inteiras abaixo do concreto.
  const base = Math.min(...uniao.flat().map((q) => q.y));
  for (const s of linhas.filter((x) => Math.max(...x.pts.map((q) => q.y)) > base)) {
    for (let i = 0; i + 1 < s.pts.length; i++) {
      const a = s.pts[i]!;
      const b = s.pts[i + 1]!;
      for (let t = 0; t <= 1; t += 0.05) {
        const q = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
        expect(folga(q), `${corte.id} barra sem cobrimento em ${q.x.toFixed(3)},${q.y.toFixed(3)}`).toBeGreaterThan(COBRIMENTO + bitola(q) / 2 - TOL);
      }
    }
  }
  const pontos = corte.lista.fills.filter((x) => x.color === PALETAS.cor.barra || x.color === PALETAS.cor.negativa).map((f) => f.polygons[0]![0]!);
  for (const pts of pontos) {
    const c = { x: pts.reduce((t, q) => t + q.x, 0) / pts.length, y: pts.reduce((t, q) => t + q.y, 0) / pts.length };
    expect(folga(c), `${corte.id} ponto sem cobrimento em ${c.x.toFixed(3)},${c.y.toFixed(3)}`).toBeGreaterThan(COBRIMENTO + 0.00315 - TOL);
  }
}
