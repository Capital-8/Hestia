import { describe, expect, it } from 'vitest';
import type { Polygon, Vec2 } from '@hestia/geom';
import { hatchSegments } from './hatch.ts';
import { hatchPartsOf } from '../sheet/hatch.ts';

const P = (x: number, y: number): Vec2 => ({ x, y });
const rect = (x0: number, y0: number, x1: number, y1: number): Polygon => [[P(x0, y0), P(x1, y0), P(x1, y1), P(x0, y1)]];

describe('padrões de piso: tela, prancha/PDF e densidade', () => {
  it('cerâmica: só retas horizontais e verticais no passo da peça (produto 0,6 m)', () => {
    const segs = hatchSegments(rect(0.1, 0.2, 2.5, 2.3), 'tileGrid', 1, 0, { larguraM: 0.6, alturaM: 0.6 });
    expect(segs.length).toBeGreaterThan(4);
    const xs: number[] = [];
    const ys: number[] = [];
    for (const s of segs) {
      const dx = Math.abs(s.b.x - s.a.x);
      const dy = Math.abs(s.b.y - s.a.y);
      expect(Math.min(dx, dy)).toBeLessThan(1e-9);
      if (dx < 1e-9) xs.push(s.a.x);
      else ys.push(s.a.y);
    }
    for (const x of new Set(xs)) expect(Math.abs((x - 0.6) / 0.6 - Math.round((x - 0.6) / 0.6))).toBeLessThan(1e-6);
    for (const y of new Set(ys)) expect(Math.abs((y - 0.6) / 0.6 - Math.round((y - 0.6) / 0.6))).toBeLessThan(1e-6);
    const ux = [...new Set(xs)].sort((a, b) => a - b);
    const uy = [...new Set(ys)].sort((a, b) => a - b);
    expect(ux.length).toBeGreaterThan(1);
    expect(uy.length).toBeGreaterThan(1);
    for (let i = 1; i < ux.length; i++) expect(ux[i]! - ux[i - 1]!).toBeCloseTo(0.6, 6);
    for (let i = 1; i < uy.length; i++) expect(uy[i]! - uy[i - 1]!).toBeCloseTo(0.6, 6);
  });

  it('deck/madeira: juntas de topo desencontradas meia régua entre fiadas vizinhas', () => {
    const segs = hatchSegments(rect(0.1, -0.05, 2.6, 0.45), 'planks', 1, 0, { larguraM: 0.15, alturaM: 1.2 });
    const horiz = segs.filter((s) => Math.abs(s.a.y - s.b.y) < 1e-9).map((s) => s.a.y);
    const ys = [...new Set(horiz)].sort((a, b) => a - b);
    expect(ys.length).toBeGreaterThan(1);
    for (const y of ys) expect(Math.abs(y / 0.15 - Math.round(y / 0.15))).toBeLessThan(1e-6);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeCloseTo(0.15, 6);
    const vert = segs.filter((s) => Math.abs(s.a.x - s.b.x) < 1e-9);
    expect(vert.length).toBeGreaterThan(2);
    const porFiada = new Map<number, number[]>();
    for (const s of vert) {
      const len = Math.abs(s.b.y - s.a.y);
      // Trechos cortados pela borda do contorno não contam como junta inteira de uma fiada.
      if (Math.abs(len - 0.15) > 1e-6) continue;
      const midY = (s.a.y + s.b.y) / 2;
      const fiada = Math.floor(midY / 0.15);
      const xs = porFiada.get(fiada) ?? [];
      xs.push(s.a.x);
      porFiada.set(fiada, xs);
    }
    const mod = (x: number, m: number): number => ((x % m) + m) % m;
    const fase = (fiada: number): number => {
      const xs = porFiada.get(fiada)!;
      expect(xs.length).toBeGreaterThan(0);
      const f = mod(xs[0]!, 1.2);
      for (const x of xs) expect(Math.abs(mod(x, 1.2) - f)).toBeLessThan(1e-6);
      return f;
    };
    const f0 = fase(0);
    const f1 = fase(1);
    expect(Math.abs(f0 - f1)).toBeCloseTo(0.6, 6);
  });

  it('prancha 1:50: mesma malha em mm de papel, linha fina de 0,13 mm, e padrão denso demais é omitido', () => {
    const mm = 20; // 1:50: 1 m = 20 mm
    const polis = (p: Polygon) => p.map((ring) => ring.map((q) => ({ x: q.x * mm, y: q.y * mm })));
    const papel = { lineMm: 0.13, dotMm: 0.3, pitchMm: 1.5, escala: 50 };
    const grade = hatchPartsOf([polis(rect(0, 0, 2.4, 0.6))], 'tileGrid', '#333', papel, 0, { tamanho: { larguraM: 0.6, alturaM: 0.6 }, mmPorM: mm });
    expect(grade.paths.length).toBeGreaterThan(4);
    for (const p of grade.paths) expect(p.widthMm).toBe(0.13);
    const vertX = [...new Set(grade.paths.filter((p) => Math.abs(p.pts[0]!.x - p.pts[1]!.x) < 1e-9).map((p) => Math.round(p.pts[0]!.x * 1e6) / 1e6))].sort((a, b) => a - b);
    expect(vertX.length).toBeGreaterThan(1);
    for (let i = 1; i < vertX.length; i++) expect(vertX[i]! - vertX[i - 1]!).toBeCloseTo(0.6 * mm, 6);
    const horizY = [...new Set(grade.paths.filter((p) => Math.abs(p.pts[0]!.y - p.pts[1]!.y) < 1e-9).map((p) => Math.round(p.pts[0]!.y * 1e6) / 1e6))].sort((a, b) => a - b);
    for (let i = 1; i < horizY.length; i++) expect(horizY[i]! - horizY[i - 1]!).toBeCloseTo(0.6 * mm, 6);

    const reguas = hatchPartsOf([polis(rect(0, 0, 2.4, 0.45))], 'planks', '#333', papel, 0, { tamanho: { larguraM: 0.15, alturaM: 1.2 }, mmPorM: mm });
    expect(reguas.paths.length).toBeGreaterThan(2);
    for (const p of reguas.paths) expect(p.widthMm).toBe(0.13);
    const yReguas = [...new Set(reguas.paths.filter((p) => Math.abs(p.pts[0]!.y - p.pts[1]!.y) < 1e-9).map((p) => Math.round(p.pts[0]!.y * 1e6) / 1e6))].sort((a, b) => a - b);
    expect(yReguas.length).toBeGreaterThan(2);
    for (let i = 1; i < yReguas.length; i++) expect(yReguas[i]! - yReguas[i - 1]!).toBeCloseTo(0.15 * mm, 6);

    const denso = hatchPartsOf([polis(rect(0, 0, 0.2, 0.2))], 'tileGrid', '#333', papel, 0, { tamanho: { larguraM: 0.02, alturaM: 0.02 }, mmPorM: mm });
    expect(denso.paths).toHaveLength(0);
    expect(denso.fills).toHaveLength(0);
  });
});
