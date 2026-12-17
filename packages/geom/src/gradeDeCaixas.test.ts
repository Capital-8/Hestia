import { describe, expect, it } from 'vitest';
import { GradeDeCaixas } from './gradeDeCaixas.ts';
import { boxesOverlap, multiArea, type Box, type MultiPolygon } from './polygon.ts';
import { componentesDaUniao } from './uniaoPorComponentes.ts';
import { union, unionClipper } from './operacoesKernel.ts';

/** Gerador pseudoaleatório fixo (mulberry32): cenas reproduzíveis. */
function rng(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const retangulo = (x: number, y: number, w: number, h: number): MultiPolygon => [[[{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }]]];

describe('GradeDeCaixas', () => {
  it('a consulta devolve exatamente o que o laço de todos contra todos devolveria (inclusive caixas grandes e nulas)', () => {
    const r = rng(7);
    const caixas: Array<Box | null> = [];
    for (let i = 0; i < 400; i++) {
      if (i % 50 === 7) { caixas.push(null); continue; }
      const grande = i % 97 === 3;
      const x = r() * 100, y = r() * 100, w = grande ? 80 : r() * 3, h = grande ? 60 : r() * 3;
      caixas.push({ minX: x, minY: y, maxX: x + w, maxY: y + h });
    }
    const grade = new GradeDeCaixas(caixas);
    for (const pad of [0, 1e-6, 0.5]) {
      for (let i = 0; i < caixas.length; i++) {
        const q = caixas[i] ?? { minX: 10, minY: 10, maxX: 12, maxY: 12 };
        const esperado = caixas.map((b, j) => (b && boxesOverlap(q, b, pad) ? j : -1)).filter((j) => j >= 0);
        expect(grade.consulta(q, pad)).toEqual(esperado);
      }
    }
  });
});

describe('união por componentes', () => {
  it('só separa quando há mais de um grupo de caixas vizinhas; peças que se encostam ficam juntas', () => {
    const solto = Array.from({ length: 30 }, (_, i) => retangulo(i * 10, 0, 1, 1));
    const comps = componentesDaUniao(solto);
    expect(comps).toHaveLength(30);
    const encostadas = Array.from({ length: 30 }, (_, i) => retangulo(i, 0, 1, 1));
    expect(componentesDaUniao(encostadas)).toBeNull();
    expect(componentesDaUniao(solto.slice(0, 5))).toBeNull();
  });

  it('o resultado tem a mesma área e a mesma contagem de partes que a união global, com sobreposições e furos', () => {
    const r = rng(11);
    const partes: MultiPolygon[] = [];
    for (let i = 0; i < 120; i++) partes.push(retangulo(Math.floor(r() * 30) * 4 + r(), Math.floor(r() * 10) * 4 + r(), 1 + r() * 4, 1 + r() * 3));
    // Um anel (com furo) e uma peça solta dentro do furo.
    partes.push([[[{ x: 200, y: 200 }, { x: 210, y: 200 }, { x: 210, y: 210 }, { x: 200, y: 210 }], [{ x: 203, y: 203 }, { x: 203, y: 207 }, { x: 207, y: 207 }, { x: 207, y: 203 }]]]);
    partes.push(retangulo(204.5, 204.5, 1, 1));
    for (const f of [union, unionClipper]) {
      const porComponentes = f(...partes);
      // Referência: união dobrada aos poucos, sempre abaixo do limite de separação (menos de 12 operandos por chamada).
      let acc: MultiPolygon = [];
      for (let i = 0; i < partes.length; i += 8) acc = f(acc, ...partes.slice(i, i + 8));
      expect(multiArea(porComponentes)).toBeCloseTo(multiArea(acc), 6);
      expect(porComponentes.length).toBe(acc.length);
    }
  });

  it('o custo da união de muitas peças soltas cresce de forma subquadrática', () => {
    const t = (n: number): number => {
      const partes = Array.from({ length: n }, (_, i) => retangulo((i % 60) * 4, Math.floor(i / 60) * 3, 3, 0.2));
      let m = Infinity;
      for (let k = 0; k < 2; k++) {
        const t0 = performance.now();
        union(...partes);
        m = Math.min(m, performance.now() - t0);
      }
      return m;
    };
    t(200);
    const pequeno = t(600);
    const grande = t(2400);
    expect(grande / Math.max(pequeno, 1)).toBeLessThan(9);
  }, 120000);
});
