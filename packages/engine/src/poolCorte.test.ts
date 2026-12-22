import { describe, expect, it } from 'vitest';
import { createEmptyProject, makePool, poolTypes, type Pool, type Project } from '@hestia/model';
import { sectionOfPool } from './index.ts';

/* Corte da piscina: peças sólidas, água só dentro da caixa, recorte pelas pontas da linha. Valores literais (pool 4x8, nível 0, prof. 1,4, água 0,15 abaixo). */
const pool = (over: Partial<Pool> = {}): Pool => ({ ...makePool({ id: 'a', levelId: 'lv_0', typeId: 'pool_alvenaria', params: { center: { x: 0, y: 0 }, width: 4, length: 8 }, ...over }), order: 0 });
const proj = (p: Pool): Project => {
  const pr = createEmptyProject('T');
  pr.poolTypes = Object.fromEntries(poolTypes('pt').map((t) => [t.id, t]));
  pr.elements.a = p;
  return pr;
};
const bb = (polys: ReadonlyArray<ReadonlyArray<ReadonlyArray<{ x: number; y: number }>>>) => {
  const pts = polys.flatMap((pg) => pg[0]!);
  return { x0: Math.min(...pts.map((q) => q.x)), x1: Math.max(...pts.map((q) => q.x)), y0: Math.min(...pts.map((q) => q.y)), y1: Math.max(...pts.map((q) => q.y)) };
};

describe('corte da piscina: sólidos e água', () => {
  it('a caixa corta com hachura de concreto armado e a água com hachura própria', () => {
    const s = sectionOfPool(proj(pool()), pool(), { a: { x: -5, y: 0 }, b: { x: 5, y: 0 }, depth: 4 });
    expect(s.cut.filter((c) => c.kind === 'wall' || c.kind === 'floor').every((c) => c.hatch === 'rcConcrete')).toBe(true);
    expect(s.cut.find((c) => c.kind === 'water')!.hatch).toBe('water');
  });
  it('a água fica só dentro da caixa, até o nível d’água (-0,15) e sem o banco', () => {
    const p = pool({ internals: [{ id: 'b', kind: 'bench', side: 'left', width: 3, length: 0.5, depth: 0.4 }] });
    const s = sectionOfPool(proj(p), p, { a: { x: -5, y: 0 }, b: { x: 5, y: 0 }, depth: 4 });
    const agua = bb(s.cut.find((c) => c.kind === 'water')!.polygons);
    expect(agua.y1).toBeCloseTo(-0.15, 9);
    expect(agua.x0).toBeGreaterThanOrEqual(3.3 - 1e-9);
    expect(agua.x1).toBeLessThanOrEqual(6.7 + 1e-9);
    const banco = s.cut.find((c) => c.kind === 'internal')!;
    expect(bb(banco.polygons)).toMatchObject({ y1: expect.closeTo(-0.55, 9) });
  });
  it('o corte não passa das pontas da linha', () => {
    const p = pool();
    const s = sectionOfPool(proj(p), p, { a: { x: -1, y: 0 }, b: { x: 1, y: 0 }, depth: 4 });
    const b = bb(s.cut.flatMap((c) => c.polygons));
    expect(b.x0).toBeGreaterThanOrEqual(0);
    expect(b.x1).toBeLessThanOrEqual(2 + 1e-9);
  });
});
