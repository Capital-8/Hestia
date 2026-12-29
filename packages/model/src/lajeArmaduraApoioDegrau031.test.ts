/**
 * Viga com o topo abaixo do topo da laje e emendas de painéis sobre a viga do outro lado.
 */
import { describe, expect, it } from 'vitest';
import { createEmptyProject, makeBeam, makeSlab, ProjectStore, type Beam, type Slab } from './index.ts';
import { gerarBarrasDeApoioLaje } from './lajeArmaduraApoio.ts';

const reto = (id: string, ax: number, ay: number, bx: number, by: number, topo = 0): Omit<Beam, 'order'> => {
  const v = makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: ax, y: ay }, b: { x: bx, y: by } });
  return { ...v, zOffset: v.zOffset + topo };
};
const rect = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

function loja(): ProjectStore {
  const p = createEmptyProject('degrau');
  p.slabTypes.ls_mac12 = { ...p.slabTypes.ls_mac12!, estrutural: true, recobrimentoMm: 20 };
  return new ProjectStore(p);
}

const apoio = (vigaId: string) => ({ borda: 0, vigaId, bitolaMm: 8, espacamentoCm: 15, esquerdaM: 0.5, direitaM: 0.5, pernaM: 0.1 });
const negativas = (s: ProjectStore, id: string) => gerarBarrasDeApoioLaje(s.project, s.project.elements[id] as Slab);

/** Um painel só, com a viga interna de um lado (sem laje do outro lado). */
function semVizinho(topoDaViga: number): ProjectStore {
  const s = loja();
  s.exec({ type: 'addBeam', beam: reto('v', 0, 0, 3, 0, topoDaViga) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'L1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(0, 0, 3, 3), apoiosBorda: [{ borda: 0, tipo: 'eixo', vigaId: 'v' }] }) });
  s.exec({ type: 'updateElements', ids: ['L1'], patch: { armadurasApoio: [apoio('v')] } });
  return s;
}

describe('negativa sobre viga sem laje do outro lado', () => {
  it('com a viga 5 cm abaixo do topo: uma dobra só, dentro da laje e da viga', () => {
    const s = semVizinho(-0.05);
    const barras = negativas(s, 'L1');
    expect(barras.length).toBeGreaterThan(0);
    for (const b of barras) {
      expect(b.pontos).toHaveLength(3);
      const [fim, dobra, pe] = b.pontos.map((q) => [...q]) as [number[], number[], number[]];
      expect(fim[2]).toBeCloseTo(dobra[2]!, 6);
      expect(dobra[2]! - pe[2]!).toBeCloseTo(0.1, 6);
      for (const q of b.pontos) expect(q[1]).toBeGreaterThanOrEqual(0.02 - 1e-9);
    }
  });

  it('sem desnível a barra continua entrando na viga até a face oposta', () => {
    const barras = negativas(semVizinho(0), 'L1');
    expect(barras.length).toBeGreaterThan(0);
    for (const b of barras) expect(Math.min(...b.pontos.map((q) => q[1]!))).toBeLessThan(-0.05);
  });
});

describe('estação na emenda de dois painéis do outro lado da viga', () => {
  it('não sobra barra isolada terminando na viga onde há laje dos dois lados', () => {
    const s = loja();
    for (const v of [reto('meio', 0, 0, 6, 0, -0.05), reto('div', 2.8, 0, 2.8, 3)]) s.exec({ type: 'addBeam', beam: v });
    const painel = (id: string, x0: number, y0: number, x1: number, y1: number, borda: number): void => {
      s.exec({ type: 'addSlab', slab: makeSlab({ id, typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(x0, y0, x1, y1), apoiosBorda: [{ borda, tipo: 'eixo', vigaId: 'meio' }] }) });
      s.exec({ type: 'updateElements', ids: [id], patch: { armadurasApoio: [{ ...apoio('meio'), borda }] } });
    };
    // Os dois de cima têm prioridade; a emenda deles (x = 2,8) cai no meio do painel de baixo.
    painel('A', 0, 0, 2.8, 3, 0);
    painel('B', 2.8, 0, 6, 3, 0);
    painel('C', 0, -3, 6, 0, 2);
    for (const id of ['A', 'B', 'C']) {
      for (const b of negativas(s, id)) {
        const ys = b.pontos.map((q) => q[1]!);
        expect(Math.min(...ys), id).toBeLessThan(-0.4);
        expect(Math.max(...ys), id).toBeGreaterThan(0.4);
      }
    }
  });
});
