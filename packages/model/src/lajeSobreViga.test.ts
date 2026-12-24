import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  gerarArmaduraEstrutural,
  makeBeam,
  makeSlab,
  isSlab,
  type ArmaduraDef,
  type Slab,
} from './index.ts';

const rect = (x0: number, y0: number, x1: number, y1: number) => [
  { x: x0, y: y0 },
  { x: x1, y: y0 },
  { x: x1, y: y1 },
  { x: x0, y: y1 },
];

const malha = (direcao: 'x' | 'y', face: 'inferior' | 'superior'): ArmaduraDef => ({ papel: 'malha', direcao, face, bitolaMm: 8, espacamentoCm: 15 });

/** Duas lajes separadas por uma viga de 20 cm; a da direita tem um vão que começa `beirada` além da face. */
function casa(inicioDoVao: number) {
  const base = createEmptyProject('Beirada do vão');
  base.slabTypes['ls_mac12'] = {
    ...base.slabTypes['ls_mac12']!,
    estrutural: true,
    armadura: [malha('x', 'inferior'), malha('y', 'inferior'), malha('x', 'superior'), malha('y', 'superior')],
  };
  const s = new ProjectStore(base);
  const vigas: Array<[string, number, number, number, number]> = [
    ['o', 0, 0, 0, 6], ['m', 4, 0, 4, 6], ['l', 8, 0, 8, 6], ['s', 0, 0, 8, 0], ['n', 0, 6, 8, 6],
  ];
  for (const [id, x0, y0, x1, y1] of vigas) {
    s.exec({ type: 'addBeam', beam: makeBeam({ id, typeId: 'bt_conc_20x50', levelId: 'lv_0', a: { x: x0, y: y0 }, b: { x: x1, y: y1 } }) });
  }
  s.exec({ type: 'splitSlabByBeams', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: rect(-0.1, -0.1, 8.1, 6.1), holes: [rect(inicioDoVao, 1, 5.4, 5)] }) });
  const lajes = Object.values(s.project.elements).filter((e): e is Slab => isSlab(e));
  return { project: s.project, lajes };
}

/** Barras (em planta) de todas as lajes que caem na tira x0..x1, ao lado do vão. */
function naTira(inicio: number, x1: number): { dentro: number; alem: number } {
  const { project, lajes } = casa(inicio);
  let dentro = 0;
  let alem = 0;
  for (const laje of lajes) {
    for (const b of gerarArmaduraEstrutural(project, laje).barras) {
      const pts = b.pontos.filter((q) => q[1] > 1.2 && q[1] < 4.8);
      const xs = b.pontos.map((q) => q[0]);
      const ys = b.pontos.map((q) => q[1]);
      if (Math.max(...ys) <= 1.2 || Math.min(...ys) >= 4.8) continue;
      // Barra que vive só sobre a viga e a tira.
      if (Math.min(...xs) > 3.9 && Math.max(...xs) < x1 && (pts.length > 0 || Math.max(...ys) - Math.min(...ys) > 1)) dentro++;
      // Barra que passa da face da viga para dentro da tira.
      if (Math.min(...xs) < 3.9 && Math.max(...xs) > 4.1 + 1e-6 && Math.max(...ys) - Math.min(...ys) < 0.01) alem++;
    }
  }
  return { dentro, alem };
}

describe('tira de laje em cima da viga, ao lado de um vão', () => {
  for (const inicio of [4.075, 4.15, 4.19]) {
    it(`vão a ${Math.round((inicio - 4) * 100)} cm do eixo: sem barra nem gancho na tira`, () => {
      expect(naTira(inicio, inicio)).toEqual({ dentro: 0, alem: 0 });
    });
  }

  it('faixa de concreto larga de verdade continua armada', () => {
    const { project, lajes } = casa(4.6);
    const entre = lajes.flatMap((l) => gerarArmaduraEstrutural(project, l).barras).filter((b) => b.pontos.every((q) => q[0] > 4.1 && q[0] < 4.6));
    expect(entre.length).toBeGreaterThan(0);
  });
});
