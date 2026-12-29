import { readdirSync, readFileSync } from 'node:fs';
import { pointInRing } from '@hestia/geom';
import { describe, expect, it } from 'vitest';
import { barrasDoElemento, beamPolygon, findBeamType, isBeam, isSlab, migrateProject, type Project, type Slab } from './index.ts';
import { bordasDaLaje } from './lajeBordasCobrimento.ts';

const pasta = new URL('../../../modelos/', import.meta.url);
type P2 = { x: number; y: number };
const doPonto = (p: P2, a: P2, b: P2): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
const cruz = (o: P2, a: P2, b: P2): number => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
const entreTrechos = (a: P2, b: P2, c: P2, d: P2): number =>
  cruz(a, b, c) * cruz(a, b, d) < -1e-12 && cruz(c, d, a) * cruz(c, d, b) < -1e-12
    ? 0
    : Math.min(doPonto(a, c, d), doPonto(b, c, d), doPonto(c, a, b), doPonto(d, a, b));

describe('varredura dos modelos: cobrimento das barras de laje nos vãos e bordas livres', () => {
  for (const nome of readdirSync(pasta).filter((n) => n.endsWith('.hestia.json'))) {
    it(nome, () => {
      const bruto = JSON.parse(readFileSync(new URL(nome, pasta), 'utf8')) as { project?: Project };
      const p = migrateProject(bruto.project ?? bruto) as Project;
      const faltas: string[] = [];
      for (const laje of Object.values(p.elements).filter((e): e is Slab => !!e && isSlab(e))) {
        const cobrimento = (laje.recobrimentoMm ?? p.slabTypes[laje.typeId]?.recobrimentoMm ?? 25) / 1000;
        // Contorno encostado em outra laje não é borda de concreto: a barra pode passar para a vizinha.
        const outras = Object.values(p.elements).filter((e): e is Slab => !!e && isSlab(e) && e.levelId === laje.levelId && e.id !== laje.id);
        const extremos = laje.boundary.map((q, i) => {
          const r = laje.boundary[(i + 1) % laje.boundary.length]!;
          const L = Math.hypot(r.x - q.x, r.y - q.y) || 1;
          let n = { x: -(r.y - q.y) / L, y: (r.x - q.x) / L };
          if (!pointInRing({ x: (q.x + r.x) / 2 + n.x * 1e-3, y: (q.y + r.y) / 2 + n.y * 1e-3 }, laje.boundary)) n = { x: -n.x, y: -n.y };
          return { a: q, b: r, dentro: n };
        });
        const vigas = Object.values(p.elements).flatMap((e) => (e && isBeam(e) && e.levelId === laje.levelId ? [beamPolygon(e, findBeamType(p, e.typeId))] : []));
        const bordas = [...bordasDaLaje(p, laje), ...extremos.filter((s) => {
          const fora = { x: (s.a.x + s.b.x) / 2 - s.dentro.x * 0.002, y: (s.a.y + s.b.y) / 2 - s.dentro.y * 0.002 };
          return !vigas.some((v) => pointInRing(fora, v));
        })].filter((s) => {
          const fora = { x: (s.a.x + s.b.x) / 2 - s.dentro.x * 0.02, y: (s.a.y + s.b.y) / 2 - s.dentro.y * 0.02 };
          return !outras.some((o) => pointInRing(fora, o.boundary));
        });
        for (const barra of barrasDoElemento(p, laje.id)) {
          for (let i = 1; i < barra.pontos.length; i++) {
            const a = { x: barra.pontos[i - 1]![0]!, y: barra.pontos[i - 1]![1]! };
            const b = { x: barra.pontos[i]![0]!, y: barra.pontos[i]![1]! };
            if (Math.hypot(b.x - a.x, b.y - a.y) < 1e-6) continue;
            const folga = Math.min(Infinity, ...bordas.map((s) => entreTrechos(a, b, s.a, s.b))) - barra.bitolaMm / 2000;
            if (folga < cobrimento - 0.0006) faltas.push(`${laje.id} ${barra.papel} ø${barra.bitolaMm}: ${Math.round(folga * 1000)} mm`);
          }
        }
      }
      expect(faltas).toEqual([]);
    }, 60_000);
  }
});
