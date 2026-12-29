import { describe, expect, it } from 'vitest';
import type { Vec2 } from '@hestia/geom';
import { createEmptyProject, makeBeam, makeSlab, ProjectStore } from '@hestia/model';
import { detalharArmacaoDoNivel } from './lajeNivel.ts';
import type { DesenhoDetalhe } from './tipos.ts';

const dentro = (q: Vec2, anel: readonly Vec2[]): boolean =>
  anel.reduce((d, a, i) => {
    const b = anel[(i + 1) % anel.length]!;
    return (a.y > q.y) !== (b.y > q.y) && q.x < a.x + ((b.x - a.x) * (q.y - a.y)) / (b.y - a.y) ? !d : d;
  }, false);

const pts = (xs: readonly (readonly [number, number])[]): Vec2[] => xs.map(([x, y]) => ({ x, y }));
// Um pano central e uma faixa estreita em L em volta de dois lados dele (beiral): o centro do L cai no pano central.
const central = pts([[0, 0], [8, 0], [8, 6], [0, 6]]);
const faixaEmL = pts([[8, 0], [8.35, 0], [8.35, 6.35], [0, 6.35], [0, 6], [8, 6]]);

function projeto(): ProjectStore {
  const p = createEmptyProject('beiral');
  p.slabTypes.ls_mac12 = {
    ...p.slabTypes.ls_mac12!,
    estrutural: true,
    armadura: [
      { papel: 'malha', face: 'inferior', direcao: 'x', bitolaMm: 8, espacamentoCm: 15 },
      { papel: 'malha', face: 'inferior', direcao: 'y', bitolaMm: 6.3, espacamentoCm: 20 },
    ],
  };
  const s = new ProjectStore(p);
  central.forEach((a, i) => s.exec({ type: 'addBeam', beam: makeBeam({ id: `v${i}`, typeId: 'bt_conc_20x50', levelId: 'lv_0', a, b: central[(i + 1) % 4]! }) }));
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'L1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: central, marca: 'L1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'L2', typeId: 'ls_mac12', levelId: 'lv_0', boundary: faixaEmL, marca: 'L2' }) });
  return s;
}

const plantas = (): DesenhoDetalhe[] =>
  detalharArmacaoDoNivel(projeto().project, 'lv_0', { lang: 'pt' }).desenhos.filter((d) => /^nivel-(positiva|negativa)/.test(d.id));

describe('rótulo de faixa estreita fora da planta', () => {
  it('a ponta da linha de chamada fica dentro da laje indicada e a linha não passa por outra laje', () => {
    const planta = plantas().find((d) => d.id === 'nivel-positiva')!;
    const nome = planta.lista.labels.find((l) => l.text === 'L2')!;
    // O rótulo saiu da planta (o desenho começa no canto inferior esquerdo das lajes).
    expect(dentro(nome.at, faixaEmL) || dentro(nome.at, central)).toBe(false);
    const lider = planta.lista.strokes
      .filter((s) => s.pts.length === 2)
      .map((s) => s.pts as [Vec2, Vec2])
      .find(([, b]) => Math.hypot(b.x - nome.at.x, b.y - nome.at.y) < 0.55)!;
    const [ponta, noCirculo] = lider;
    expect(dentro(ponta, faixaEmL)).toBe(true);
    for (let i = 0; i <= 50; i++) {
      const q = { x: ponta.x + ((noCirculo.x - ponta.x) * i) / 50, y: ponta.y + ((noCirculo.y - ponta.y) * i) / 50 };
      expect(dentro(q, central)).toBe(false);
    }
  });

  it('título, rótulo externo e linha de chamada ficam inteiros dentro da janela do desenho', () => {
    const lista = plantas();
    expect(lista.length).toBeGreaterThan(0);
    for (const d of lista) {
      const c = d.caixa;
      const nela = (q: Vec2): boolean => q.x >= c.minX - 1e-6 && q.x <= c.maxX + 1e-6 && q.y >= c.minY - 1e-6 && q.y <= c.maxY + 1e-6;
      const todos = [...d.lista.strokes.flatMap((s) => s.pts), ...d.lista.fills.flatMap((f) => f.polygons.flat(2)), ...d.lista.labels.map((l) => l.at)];
      expect(todos.filter((q) => !nela(q))).toEqual([]);
      expect(d.lista.labels.some((l) => l.text === d.titulo)).toBe(true);
    }
  });
});
