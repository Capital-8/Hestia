import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import {
  ProjectStore,
  createEmptyProject,
  gerarArmaduraEstrutural,
  isSlab,
  makeBeam,
  makeLevel,
  makeSlab,
  type Beam,
  type Slab,
} from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];

const reto = (id: string, ax: number, ay: number, bx: number, by: number): Omit<Beam, 'order'> =>
  makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });

function caso(): { store: ProjectStore; slabs: Record<'bal' | 'reb' | 'lj2' | 'lj4' | 'lj5', Slab> } {
  const base = createEmptyProject('laje negativa 031 - acertos');
  base.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  base.slabTypes.ls_mac12 = {
    ...base.slabTypes.ls_mac12!,
    estrutural: true,
    recobrimentoMm: 20,
    armadura: [
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'x', material: 'CA-50' },
      { papel: 'malha', face: 'inferior', bitolaMm: 8, espacamentoCm: 20, direcao: 'y', material: 'CA-50' },
    ],
  };
  const s = new ProjectStore(base);
  for (const v of [
    reto('v_borda_baixo', 0, 0, 7.8, 0),
    reto('v_borda_cima', 0, 6, 7.8, 6),
    reto('v_borda_esq', 0, 0, 0, 6),
    reto('v_borda_dir', 7.8, 0, 7.8, 6),
    reto('v_interna_x', 4.5, 0, 4.5, 6),
    reto('v_interna_y', 0, 3, 7.8, 3),
  ]) s.exec({ type: 'addBeam', beam: v });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 9, 6), holes: [rect(4.6, 0.6, 6.6, 2.2)] }),
  });
  s.exec({ type: 'splitSlabByBeams', id: 'laje' });
  const paineis = Object.values(s.project.elements).filter(isSlab);
  const centro = (sl: Slab): Vec2 => ({
    x: sl.boundary.reduce((a, q) => a + q.x, 0) / sl.boundary.length,
    y: sl.boundary.reduce((a, q) => a + q.y, 0) / sl.boundary.length,
  });
  const ids: Record<string, string> = {};
  for (const sl of paineis) {
    const c = centro(sl);
    if (sl.balanco === true) ids.bal = sl.id;
    else if (c.x < 4.5 && c.y > 3) ids.reb = sl.id;
    else if (c.x > 4.5 && c.y > 3) ids.lj2 = sl.id;
    else if (c.x < 4.5) ids.lj4 = sl.id;
    else ids.lj5 = sl.id;
  }
  for (const sl of paineis) {
    const bal = sl.balanco === true;
    const armadurasApoio = (sl.apoiosBorda ?? [])
      .filter((a) => a.tipo !== 'livre')
      .map((a) => ({
        borda: a.borda,
        ...(a.vigaId !== undefined ? { vigaId: a.vigaId } : {}),
        bitolaMm: 10,
        espacamentoCm: 20,
        esquerdaM: bal ? 0 : 0.75,
        direitaM: a.tipo === 'face' ? 0 : 0.5,
        pernaM: 0.12,
      }));
    const patch: Record<string, unknown> = { armadurasApoio };
    if (sl.id === ids.reb) patch.heightOffset = -0.03;
    if (bal) {
      patch.armaduraBalanco = {
        bitolaMm: 10,
        espacamentoCm: 20,
        dentroPainelM: 0.5,
        dobraPontaM: 0.05,
        distBitolaMm: 6.3,
        distEspacamentoCm: 20,
        pernaM: 0.12,
      };
    }
    s.exec({ type: 'updateElements', ids: [sl.id], patch: patch as never }, `Props ${sl.id}`);
  }
  const at = (id: string): Slab => s.project.elements[id] as Slab;
  return { store: s, slabs: { bal: at(ids.bal!), reb: at(ids.reb!), lj2: at(ids.lj2!), lj4: at(ids.lj4!), lj5: at(ids.lj5!) } };
}

const sup10 = (r: ReturnType<typeof gerarArmaduraEstrutural>) =>
  r.barras.filter((b) => b.face === 'superior' && b.bitolaMm === 10);

describe('lajeArmaduraApoio 031: acertos da armadura sobre a viga e do balanço', () => {
  it('ponta do balanço fica na borda menos cobrimento e meia barra, com a dobra para baixo e sem barra avulsa na divisa', () => {
    const { store, slabs } = caso();
    const r = gerarArmaduraEstrutural(store.project, slabs.bal);
    const principais = sup10(r).filter((b) => Math.max(...b.pontos.map((q) => q[0])) - Math.min(...b.pontos.map((q) => q[0])) > 1);
    expect(principais).toHaveLength(31);
    expect(new Set(principais.map((b) => b.pontos.length))).toEqual(new Set([3]));
    for (const b of principais) {
      expect(Math.max(...b.pontos.map((q) => q[0]))).toBeCloseTo(8.975, 6);
      expect(Math.min(...b.pontos.map((q) => q[0]))).toBeCloseTo(7.3, 6);
      expect(b.pontos[0]![0]).toBeCloseTo(8.975, 6);
      expect(b.pontos[0]![2]).toBeCloseTo(b.pontos[1]![2] - 0.05, 6);
      expect(b.pontos[2]![2]).toBeCloseTo(b.pontos[1]![2], 6);
    }
    // O balanço também não deve gerar barra U de 1 unidade em cima da divisa entre os painéis vizinhos.
    expect(sup10(r).some((b) => b.pontos.length === 5)).toBe(false);
  });

  it('LJ4 dobra dentro da viga V5 as barras junto ao vão (8 barras iguais, sem reta de 82 cm)', () => {
    const { store, slabs } = caso();
    const r = gerarArmaduraEstrutural(store.project, slabs.lj4);
    const barras = sup10(r);
    const dobradas = barras.filter((b) => {
      const xs = b.pontos.map((q) => q[0]);
      const ys = b.pontos.map((q) => q[1]);
      return Math.min(...xs) > 3.7 && Math.max(...xs) < 4.6 && Math.max(...xs) - Math.min(...xs) > 0.7 && Math.max(...ys) < 2.3;
    });
    expect(dobradas).toHaveLength(8);
    for (const b of dobradas) {
      expect(Math.min(...b.pontos.map((q) => q[0]))).toBeCloseTo(3.75, 6);
      expect(Math.max(...b.pontos.map((q) => q[0]))).toBeCloseTo(4.575, 6);
      expect(b.comprimentoM).toBeCloseTo(0.945, 9);
      const zMin = Math.min(...b.pontos.map((q) => q[2]));
      const zTop = Math.max(...b.pontos.map((q) => q[2]));
      expect(zTop - zMin).toBeCloseTo(0.12, 9);
      // A perna fica do lado oposto da viga (x = 4,575), não sobre a face do dono.
      expect(b.pontos.some((q) => Math.abs(q[2] - zMin) < 1e-9 && Math.abs(q[0] - 4.575) < 1e-6)).toBe(true);
    }
    expect(barras.some((b) => Math.abs(b.comprimentoM - 0.825) < 1e-6)).toBe(false);
  });

  it('LJ5 não gera o pedaço inferior de 5 cm dentro da viga e nem estação de apoio dentro de viga paralela', () => {
    const { store, slabs } = caso();
    const r = gerarArmaduraEstrutural(store.project, slabs.lj5);
    const inferiores = r.barras.filter((b) => b.face === 'inferior');
    expect(inferiores.some((b) => b.comprimentoM < 0.1)).toBe(false);
    // Nenhum trecho inferior fica inteiro dentro da largura da viga V5.
    for (const b of inferiores) {
      const xs = b.pontos.map((q) => q[0]);
      const ys = b.pontos.map((q) => q[1]);
      const dentroDeV5 = Math.min(...xs) >= 4.4 && Math.max(...xs) <= 4.6 && Math.min(...ys) >= 0 && Math.max(...ys) <= 6;
      expect(dentroDeV5, `barra ${b.id} dentro da V5`).toBe(false);
    }
    const apoio = sup10(r);
    expect(apoio).toHaveLength(17);
    const xs = [...new Set(apoio.map((b) => Math.round(b.pontos[0]![0] * 1e6) / 1e6))].sort((a, b) => a - b);
    // Primeira barra junto à face da V5 (x = 4,6), ao lado do vão.
    expect(xs[0]).toBeCloseTo(4.625, 3);
    expect(xs[xs.length - 1]).toBeCloseTo(7.675, 3);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeLessThanOrEqual(0.2 + 1e-6);
    expect(xs[0]!).toBeLessThanOrEqual(4.6 + 0.2);
    expect(xs[xs.length - 1]!).toBeGreaterThanOrEqual(7.7 - 0.2);
  });
});
