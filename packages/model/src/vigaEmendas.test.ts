import { describe, expect, it } from 'vitest';
import type { ArmaduraBarra } from './armadura.ts';
import { barrasDoElemento } from './tabelaFerros.ts';
import type { ArmaduraDef } from './armadura.ts';
import { makeBeam } from './beam.ts';
import { makeColumn } from './column.ts';
import { createEmptyProject } from './defaults.ts';
import type { Project } from './types.ts';

const armadura: ArmaduraDef[] = [
  { papel: 'longitudinal', face: 'superior', bitolaMm: 10, quantidade: 2 },
  { papel: 'longitudinal', face: 'inferior', bitolaMm: 12.5, quantidade: 2 },
  { papel: 'estribo', bitolaMm: 5, espacamentoCm: 15 },
];

function viga(comprimento: number, pilares: number[]): Project {
  const p = createEmptyProject();
  const id = Object.keys(p.beamTypes!)[0]!;
  p.beamTypes![id] = { ...p.beamTypes![id]!, armadura };
  p.elements.v = { ...makeBeam({ id: 'v', typeId: id, levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: comprimento, y: 0 } }), order: 1 };
  pilares.forEach((x, i) => {
    p.elements[`c${i}`] = { ...makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y: 0 }, height: 3 }), order: 2 + i };
  });
  return p;
}

/** Meio do trecho sobreposto entre as duas primeiras peças de uma face, ao longo do eixo. */
function meioDaEmenda(barras: readonly ArmaduraBarra[], face: 'superior' | 'inferior'): number {
  const marca = barras.find((b) => b.face === face && b.emenda)!.emenda;
  const [a, b] = barras.filter((x) => x.emenda === marca).map((x) => [Math.min(...x.pontos.map((q) => q[0])), Math.max(...x.pontos.map((q) => q[0]))] as const);
  return (a![1] + b![0]) / 2;
}

const barrasDe = (p: Project): ArmaduraBarra[] => [...barrasDoElemento(p, 'v')];

describe('emenda de barra longa de viga', () => {
  it('a de cima emenda no terço central de um vão, a de baixo sobre o apoio', () => {
    const barras = barrasDe(viga(16, [0, 8, 16]));
    const topo = meioDaEmenda(barras, 'superior');
    expect([topo > 8 / 3 - 0.2 && topo < 16 / 3 + 0.2, topo > 8 + 8 / 3 - 0.2 && topo < 16 - 8 / 3 + 0.2]).toContain(true);
    expect(meioDaEmenda(barras, 'inferior')).toBeCloseTo(8, 1);
    for (const b of barras) expect(b.comprimentoM).toBeLessThanOrEqual(12 + 1e-6);
  });

  it('sem apoio intermediário, a de baixo emenda perto de uma ponta e a de cima no meio', () => {
    const barras = barrasDe(viga(14, [0, 14]));
    const baixo = meioDaEmenda(barras, 'inferior');
    expect(baixo <= 14 / 4 + 0.1 || baixo >= (3 * 14) / 4 - 0.1).toBe(true);
    const topo = meioDaEmenda(barras, 'superior');
    expect(topo).toBeGreaterThan(14 / 3 - 0.2);
    expect(topo).toBeLessThan((2 * 14) / 3 + 0.2);
  });

  it('mover o apoio leva a emenda de baixo junto', () => {
    const p = viga(16, [0, 8, 16]);
    expect(meioDaEmenda(barrasDe(p), 'inferior')).toBeCloseTo(8, 1);
    const c1 = p.elements.c1!;
    const q: Project = { ...p, elements: { ...p.elements, c1: { ...c1, at: { x: 7, y: 0 } } as typeof c1 } };
    expect(meioDaEmenda(barrasDe(q), 'inferior')).toBeCloseTo(7, 1);
  });
});
