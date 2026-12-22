import { describe, expect, it } from 'vitest';
import { createEmptyProject, makePool, poolInternalGeoms, poolResolved, poolSpasOf, poolTypes, type Pool, type Project } from '@hestia/model';
import { poolParts, sectionOfPool } from './index.ts';

/* Piscina completa: partes 3D, internos posicionáveis, spa encostado, borda infinita com calha e corte. Valores literais. */

let seq = 0;
const piscina = (over: Partial<Pool> = {}): Pool => ({ ...makePool({ id: `q${++seq}`, levelId: 'lv_0', typeId: 'pool_alvenaria' }), order: 0, ...over });
const projeto = (...pools: Pool[]): Project => {
  const p = createEmptyProject('T');
  p.poolTypes = Object.fromEntries(poolTypes('pt').map((t) => [t.id, t]));
  for (const x of pools) p.elements[x.id] = x;
  return p;
};
const zr = (ps: ReturnType<typeof poolParts>, k: string) => ps.filter((x) => x.kind === k);
const bb = (r: ReadonlyArray<{ x: number; y: number }>) => ({ x0: Math.min(...r.map((q) => q.x)), x1: Math.max(...r.map((q) => q.x)), y0: Math.min(...r.map((q) => q.y)), y1: Math.max(...r.map((q) => q.y)) });

describe('geometria 3D da caixa', () => {
  const pool = piscina({ params: { center: { x: 0, y: 0 }, width: 4, length: 8 } });
  const ps = poolParts(projeto(pool), pool);
  it('fundo, paredes, borda e água nas cotas do tipo (nível 0, 1,4 m, caixa 0,2 m, água 0,15 abaixo)', () => {
    const f = zr(ps, 'floor')[0]!;
    expect(f.z0).toBeCloseTo(-1.6, 9);
    expect(f.z1).toBeCloseTo(-1.4, 9);
    const w = zr(ps, 'wall')[0]!;
    expect(w.z0).toBe(-1.4);
    expect(w.z1).toBeCloseTo(-0.04, 9);
    const e = zr(ps, 'edge')[0]!;
    expect([e.z0, e.z1]).toEqual([-0.04, 0]);
    const a = zr(ps, 'water')[0]!;
    expect(a.materialId).toBe('mat_agua');
    expect(a.z1).toBeCloseTo(-0.15, 9);
    expect(a.z0).toBe(-1.4);
  });
  it('material do revestimento e da borda vêm do tipo', () => {
    expect(zr(ps, 'floor')[0]!.materialId).toBe('mat_ceramica');
    expect(zr(ps, 'edge')[0]!.materialId).toBe('mat_pedra');
  });
  it('a piscina não gera muro de arrimo nem enchimento, mesmo elevada: o terreno é que se ajusta', () => {
    const alta = piscina({ topOffset: 2, params: { center: { x: 0, y: 0 }, width: 4, length: 8 } });
    const ps2 = poolParts(projeto(alta), alta);
    expect(new Set(ps2.map((x) => x.kind))).toEqual(new Set(['floor', 'wall', 'edge', 'water']));
    expect(Math.min(...ps2.map((x) => x.z0))).toBeCloseTo(0.4, 9);
  });
});

describe('internos em planta e 3D, com posição editável', () => {
  const base = { params: { center: { x: 0, y: 0 }, width: 4, length: 10.5 } };
  it('escada tem degraus contínuos, cada um mais alto que o anterior', () => {
    const pool = piscina({ ...base, internals: [{ id: 's', kind: 'steps', side: 'near', width: 1.5, length: 0.3, depth: 0.2, steps: 3 }] });
    const d = zr(poolParts(projeto(pool), pool), 'internal');
    expect(d).toHaveLength(3);
    expect(d.map((x) => +x.z1.toFixed(3))).toEqual([-0.35, -0.55, -0.75]);
  });
  it('lado e deslocamento mudam a posição', () => {
    const pool = piscina({ ...base, internals: [{ id: 'b', kind: 'beach', side: 'far', width: 1, length: 1, depth: 0.3, offset: 0.5 }] });
    const r = bb(poolParts(projeto(pool), pool).find((x) => x.kind === 'internal')!.poly[0]![0]!);
    expect(r.y1).toBeCloseTo(5.25 - 0.3, 6);
    expect(r.x0).toBeCloseTo(0.5 - 0.5 + 0, 6);
    const esq = piscina({ ...base, internals: [{ id: 'b', kind: 'beach', side: 'left', width: 1, length: 1, depth: 0.3 }] });
    const g = poolInternalGeoms(esq, projeto(esq).poolTypes!.pool_alvenaria!)[0]!;
    expect(bb(g.rect).x0).toBeCloseTo(-1.7, 6);
  });
  it('fundo inclinado tem topo variável', () => {
    const pool = piscina({ ...base, internals: [{ id: 'f', kind: 'slope', side: 'near', length: 4, depth: 0.5, deepDepth: 1.2 }] });
    const sl = zr(poolParts(projeto(pool), pool), 'internal')[0]!;
    expect(sl.top).toBeDefined();
    expect(sl.top!({ x: 0, y: -4.95 })).toBeGreaterThan(sl.top!({ x: 0, y: -1 }));
  });
  it('banco e prainha ficam abaixo da água na profundidade pedida', () => {
    const pool = piscina({ ...base, internals: [{ id: 'k', kind: 'bench', side: 'left', width: 2, length: 0.4, depth: 0.35 }] });
    expect(zr(poolParts(projeto(pool), pool), 'internal')[0]!.z1).toBeCloseTo(-0.15 - 0.35, 9);
  });
});

describe('spa encostado com transbordo', () => {
  const host = piscina({ id: 'host', params: { center: { x: 0, y: 0 }, width: 3.2, length: 10.5 } });
  const spa = piscina({ id: 'spa', typeId: 'pool_spa', spaLink: { hostId: 'host', side: 'far', raise: 0.3 }, params: { width: 2.2, length: 2.2 } });
  const p = projeto(host, spa);
  it('encosta rente ao lado e fica elevado', () => {
    const r = poolResolved(p, spa);
    expect(r.params!.center!.y).toBeCloseTo(5.25 - 0.3 + 1.1 - 0.15 + 0.15 - 0.15 + 0.3 - 0.15 + 0.15 - 0.0 - 0.0 + 0 - 0, 0);
    expect(r.topOffset!).toBeCloseTo(-0.15 + 0.3 + 0.1, 9);
    expect(poolSpasOf(p, 'host')).toHaveLength(1);
  });
  it('mureta do lado comum mais baixa que o resto', () => {
    const ps = poolParts(p, spa);
    const paredes = zr(ps, 'wall');
    const topos = paredes.map((x) => x.z1);
    expect(Math.min(...topos)).toBeLessThan(Math.max(...topos));
  });
});

describe('borda infinita por lado com calha', () => {
  const pool = piscina({ infiniteSides: ['far'], trough: { width: 0.4, drop: 0.35 }, params: { center: { x: 0, y: 0 }, width: 3.2, length: 10.5 } });
  const ps = poolParts(projeto(pool), pool);
  it('a água vai até o contorno no lado infinito (sem borda ali)', () => {
    const a = bb(zr(ps, 'water')[0]!.poly[0]![0]!);
    expect(a.y1).toBeCloseTo(5.25, 6);
    expect(a.y0).toBeCloseTo(-5.25 + 0.3, 6);
  });
  it('calha mais baixa que a água, fora do contorno, com mureta externa', () => {
    const c = zr(ps, 'trough')[0]!;
    expect(c.z1).toBeCloseTo(-0.15 - 0.35, 9);
    expect(bb(c.poly[0]![0]!).y1).toBeCloseTo(5.25 + 0.4 + 0.2, 6);
    expect(zr(ps, 'lip').length).toBe(3);
  });
  it('só o lado escolhido é infinito', () => {
    const near = piscina({ infiniteSides: ['near'], params: { center: { x: 0, y: 0 }, width: 3.2, length: 10.5 } });
    expect(bb(zr(poolParts(projeto(near), near), 'trough')[0]!.poly[0]![0]!).y0).toBeLessThan(-5.25);
  });
});

describe('corte', () => {
  it('água com hachura e degraus no corte; elevada aparece na elevação', () => {
    const pool = piscina({ topOffset: 2, params: { center: { x: 0, y: 0 }, width: 4, length: 8 }, internals: [{ id: 'k', kind: 'bench', side: 'left', width: 3, length: 0.5, depth: 0.4 }] });
    const s = sectionOfPool(projeto(pool), pool, { a: { x: -5, y: 0 }, b: { x: 5, y: 0 }, depth: 5 });
    expect(s.cut.find((c) => c.kind === 'water')!.hatch).toBe('water');
    expect(s.cut.some((c) => c.kind === 'internal')).toBe(true);
    const e = sectionOfPool(projeto(pool), pool, { a: { x: -5, y: -9 }, b: { x: 5, y: -9 }, depth: 20 });
    expect(e.beyond.length).toBeGreaterThan(0);
  });
});
