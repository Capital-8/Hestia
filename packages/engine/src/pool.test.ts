import { describe, expect, it } from 'vitest';
import { createEmptyProject, makePool, makeSlab, type Pool, type Project, type Slab } from '@hestia/model';
import { poolHolesForSlab, poolQuantity, sectionOfPool, sectionOfPools } from './index.ts';

/*
 * Piscina no motor: quantitativos, recorte do hospedeiro e corte (caixa, água e fundo inclinado). Valores de referência
 * LITERAIS, deduzidos à mão da geometria do tipo de alvenaria (4×8, profundidade 1,4 m, caixa 0,2 m, borda 0,3 m,
 * água 0,15 m abaixo da borda).
 */

let seq = 0;
const piscina = (over: Partial<Pool> = {}): Pool => ({
  ...makePool({ id: `p${++seq}`, levelId: 'lv_0', typeId: 'pool_alvenaria' }),
  order: 0,
  ...over,
});

const projetoCom = (...pools: Pool[]): Project => {
  const p = createEmptyProject('Teste');
  for (const pool of pools) p.elements[pool.id] = pool;
  return p;
};

const LAJE: Slab = {
  ...makeSlab({
    id: 'laje',
    typeId: 'st_conc',
    levelId: 'lv_0',
    boundary: [
      { x: 0, y: 0 },
      { x: 20, y: 0 },
      { x: 20, y: 20 },
      { x: 0, y: 20 },
    ],
  }),
  order: 0,
};

const bounds = (ring: ReadonlyArray<{ x: number; y: number }>) => ({
  minX: Math.min(...ring.map((q) => q.x)),
  maxX: Math.max(...ring.map((q) => q.x)),
  minY: Math.min(...ring.map((q) => q.y)),
  maxY: Math.max(...ring.map((q) => q.y)),
});

describe('quantitativos literais (retangular 4×8, alvenaria)', () => {
  const pool = piscina({ params: { center: { x: 0, y: 0 }, width: 4, length: 8 } });
  const q = poolQuantity(projetoCom(pool), pool);

  it('volume de água, área de revestimento e perímetro de borda', () => {
    expect(q.waterVolume).toBeCloseTo(31.45, 6); // 3,4 × 7,4 × 1,25
    expect(q.liningArea).toBeCloseTo(52.16, 6); // fundo 25,16 + paredes 21,6 × 1,25
    expect(q.edgePerimeter).toBeCloseTo(24, 6);
  });

  it('parcelas: áreas, profundidades, borda e volume da caixa', () => {
    expect(q.planArea).toBeCloseTo(32, 6);
    expect(q.waterArea).toBeCloseTo(25.16, 6);
    expect(q.waterPerimeter).toBeCloseTo(21.6, 6);
    expect(q.depth).toBe(1.4);
    expect(q.averageDepth).toBe(1.4);
    expect(q.waterDrop).toBe(0.15);
    expect(q.waterDepth).toBeCloseTo(1.25, 6);
    expect(q.floorLiningArea).toBeCloseTo(25.16, 6);
    expect(q.wallLiningArea).toBeCloseTo(27, 6);
    expect(q.edgeArea).toBeCloseTo(6.84, 6);
    expect(q.boxVolume).toBeCloseTo(15.976, 6);
    expect(q.internals).toEqual({ liningArea: 0, waterRemoved: 0 });
  });

  it('fundo inclinado: média entre raso e fundo e revestimento extra', () => {
    const inclinada = piscina({ internals: [{ id: 'slope', kind: 'slope', depth: 0.8, deepDepth: 1.4, length: 4 }] });
    const qi = poolQuantity(projetoCom(inclinada), inclinada);
    expect(qi.averageDepth).toBeCloseTo(1.1, 6);
    expect(qi.waterDepth).toBeCloseTo(0.95, 6);
    expect(qi.waterVolume).toBeCloseTo(23.902, 3);
    expect(qi.internalsLiningArea).toBeGreaterThan(0);
    expect(qi.internals.waterRemoved).toBe(0);
  });

  it('prainha tira volume e soma revestimento', () => {
    const prainha = piscina({ typeId: 'pool_prainha', params: { center: { x: 0, y: 0 }, width: 4, length: 8 } });
    const qp = poolQuantity(projetoCom(prainha), prainha);
    expect(qp.internals.waterRemoved).toBeCloseTo(3 * 1.2 * 1.25, 6);
    expect(qp.internals.liningArea).toBeCloseTo(3 * 1.2, 6);
    expect(qp.waterVolume).toBeCloseTo(31.45 - 4.5, 6);
  });
});

describe('recorte do hospedeiro (laje)', () => {
  it('a piscina inteira dentro da laje do mesmo nível vira furo', () => {
    const dentro = piscina({ id: 'dentro', params: { center: { x: 10, y: 10 }, width: 4, length: 8 } });
    const furos = poolHolesForSlab(projetoCom(dentro), LAJE);
    expect(furos).toHaveLength(1);
    expect(bounds(furos[0]!)).toEqual({ minX: 8, maxX: 12, minY: 6, maxY: 14 });
  });

  it('cutHost = false não recorta; nível diferente também não', () => {
    const semCorte = piscina({ id: 'sem_corte', cutHost: false, params: { center: { x: 10, y: 10 }, width: 4, length: 8 } });
    expect(poolHolesForSlab(projetoCom(semCorte), LAJE)).toHaveLength(0);
    const outroNivel = piscina({ id: 'outro', levelId: 'lv_1', params: { center: { x: 10, y: 10 }, width: 4, length: 8 } });
    expect(poolHolesForSlab(projetoCom(outroNivel), LAJE)).toHaveLength(0);
  });

  it('piscina que não cabe inteira na laje fica fora do recorte', () => {
    const fora = piscina({ id: 'fora', params: { center: { x: 18, y: 10 }, width: 8, length: 8 } });
    expect(poolHolesForSlab(projetoCom(fora), LAJE)).toHaveLength(0);
  });
});

describe('corte da piscina (caixa, água e fundo inclinado)', () => {
  const pool = piscina({ params: { center: { x: 10, y: 5 }, width: 4, length: 8 } });
  const linha = { a: { x: 0, y: 5 }, b: { x: 20, y: 5 }, depth: 5 };

  it('corta duas paredes, o fundo com espessura e a água; cota de -1,6 a 0', () => {
    const s = sectionOfPool(projetoCom(pool), pool, linha);
    expect(s.cut.map((c) => c.kind)).toEqual(['wall', 'wall', 'water', 'floor']);
    expect(s.cut.map((c) => c.materialId)).toEqual(['mat_ceramica', 'mat_ceramica', 'mat_agua', 'mat_ceramica']);
    expect(s.zMin).toBeCloseTo(-1.6, 6);
    expect(s.zMax).toBeCloseTo(0, 6);
    expect(s.beyond).toEqual([]);
  });

  it('paredes ficam entre o contorno externo e a água recuada pela borda', () => {
    const s = sectionOfPool(projetoCom(pool), pool, linha);
    const paredes = s.cut.filter((c) => c.kind === 'wall').map((c) => bounds(c.polygons[0]![0]!));
    expect(paredes).toEqual([
      { minX: 8, maxX: 8.3, minY: -1.4, maxY: 0 },
      { minX: 11.7, maxX: 12, minY: -1.4, maxY: 0 },
    ]);
  });

  it('o fundo ocupa todo o contorno externo, abaixo da cota da água', () => {
    const s = sectionOfPool(projetoCom(pool), pool, linha);
    const fundo = s.cut.find((c) => c.kind === 'floor')!;
    const b = bounds(fundo.polygons[0]![0]!);
    expect(b.minX).toBeCloseTo(8, 6);
    expect(b.maxX).toBeCloseTo(12, 6);
    expect(b.minY).toBeCloseTo(-1.6, 6);
    expect(b.maxY).toBeCloseTo(-1.4, 6);
  });

  it('a água vai da cota do fundo até 0,15 m abaixo da borda', () => {
    const s = sectionOfPool(projetoCom(pool), pool, linha);
    const agua = s.cut.find((c) => c.kind === 'water')!;
    expect(bounds(agua.polygons[0]![0]!)).toEqual({ minX: 8.3, maxX: 11.7, minY: -1.4, maxY: -0.15 });
  });

  it('fundo inclinado desenha a lâmina d’água de raso a fundo', () => {
    const inclinada = piscina({
      params: { center: { x: 10, y: 5 }, width: 4, length: 8 },
      internals: [{ id: 'slope', kind: 'slope', depth: 0.8, deepDepth: 1.4, length: 4 }],
    });
    const s = sectionOfPool(projetoCom(inclinada), inclinada, linha);
    const agua = s.cut.find((c) => c.kind === 'water')!;
    const ys = agua.polygons[0]![0]!.map((q) => q.y);
    expect(Math.min(...ys)).toBeCloseTo(-0.6, 6);
    expect(Math.max(...ys)).toBeCloseTo(0, 6);
    expect(agua.polygons[0]![0]).toHaveLength(4);
  });

  it('sem interseção o corte é vazio', () => {
    const longe = piscina({ params: { center: { x: 10, y: 50 }, width: 4, length: 8 } });
    expect(sectionOfPool(projetoCom(longe), longe, linha)).toEqual({ cut: [], beyond: [], zMin: 0, zMax: 0 });
  });

  it('sectionOfPools junta as piscinas do nível e ignora os outros níveis', () => {
    const outra = piscina({ params: { center: { x: 10, y: 5 }, width: 4, length: 4 } });
    const outroNivel = piscina({ levelId: 'lv_1', params: { center: { x: 10, y: 5 }, width: 4, length: 8 } });
    const s = sectionOfPools(projetoCom(pool, outra, outroNivel), 'lv_0', linha);
    expect(s.cut.filter((c) => c.kind === 'floor')).toHaveLength(2);
    expect(s.zMin).toBeCloseTo(-1.6, 6);
    expect(s.zMax).toBeCloseTo(0, 6);
  });

  it('nível sem piscina devolve zMin e zMax zero', () => {
    expect(sectionOfPools(projetoCom(pool), 'lv_1', linha)).toEqual({ cut: [], beyond: [], zMin: 0, zMax: 0 });
  });
});
