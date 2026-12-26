import { describe, expect, it } from 'vitest';
import { barrasDoElemento, createEmptyProject, isSlab, makeLevel, makeSlab, ProjectStore, type Project, type Slab, type SlabType } from './index.ts';
import { afastarDasBordas, bordasDaLaje } from './lajeBordasCobrimento.ts';

const ret = (x0: number, y0: number, x1: number, y1: number) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];

/** Laje de 4 x 4 com um vão de 1 m de largura que começa em `x`; malha em cima e embaixo nas duas direções. */
function cenario(x: number): { p: Project; laje: Slab } {
  const p = createEmptyProject('borda');
  p.levels = [makeLevel({ id: 'lv_0', name: 'T', elevation: 0 })];
  const tipo = p.slabTypes.ls_mac12!;
  p.slabTypes.ls_t = {
    ...tipo,
    id: 'ls_t',
    estrutural: true,
    layers: [{ ...tipo.layers[0]!, thickness: 0.12, function: 'structure' }],
    armadura: (['x', 'y'] as const).map((direcao) => ({ papel: 'malha', face: 'ambas', bitolaMm: 8, espacamentoCm: 20, direcao })),
  } as SlabType;
  const s = new ProjectStore(p);
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_t', levelId: 'lv_0', boundary: ret(0, 0, 4, 4), holes: [ret(x, 1, x + 1, 3)] }) });
  return { p: s.project, laje: Object.values(s.project.elements).find(isSlab)! };
}

/** Menor cobrimento lateral (face da barra até a borda paralela) entre as barras que correm ao lado de uma borda. */
function menorCobrimento(p: Project, laje: Slab): number {
  let menor = Infinity;
  for (const barra of barrasDoElemento(p, laje.id)) {
    for (let i = 1; i < barra.pontos.length; i++) {
      const [x0, y0] = barra.pontos[i - 1]!;
      const [x1, y1] = barra.pontos[i]!;
      for (const { a, b } of bordasDaLaje(p, laje)) {
        for (const [u, v] of [[0, 1], [1, 0]] as const) {
          const ea = u === 0 ? a.x : a.y;
          if (Math.abs(ea - (u === 0 ? b.x : b.y)) > 1e-9) continue;
          const q0 = [x0!, y0!];
          const q1 = [x1!, y1!];
          if (Math.abs(q0[u]! - q1[u]!) > 1e-6 || Math.abs(q0[v]! - q1[v]!) < 1e-6) continue;
          const ta = v === 0 ? a.x : a.y;
          const tb = v === 0 ? b.x : b.y;
          if (Math.max(q0[v]!, q1[v]!) <= Math.min(ta, tb) || Math.min(q0[v]!, q1[v]!) >= Math.max(ta, tb)) continue;
          menor = Math.min(menor, Math.abs(q0[u]! - ea) - barra.bitolaMm / 2000);
        }
      }
    }
  }
  return menor;
}

describe('cobrimento das barras de laje ao lado de vão e de borda livre', () => {
  // 1,229: a malha de 20 cm (partindo de 0,029) cai a 1 cm da borda do vão; 1,2 e 1,5: vãos em outras posições.
  for (const x of [1.229, 1.2, 1.5, 1.0, 2.011]) {
    it(`vão começando em x=${x}: 25 mm em todas as bordas e espaçamento dentro do projetado`, () => {
      const { p, laje } = cenario(x);
      expect(menorCobrimento(p, laje)).toBeGreaterThanOrEqual(0.025 - 1e-6);
      const emY = barrasDoElemento(p, laje.id).filter((b) => b.face === 'inferior' && Math.abs(b.pontos[0]![0] - b.pontos.at(-1)![0]) < 1e-6);
      const estacoes = [...new Set(emY.map((b) => +b.pontos[0]![0].toFixed(5)))].sort((a, b) => a - b);
      for (let i = 1; i < estacoes.length; i++) {
        const [de, ate] = [estacoes[i - 1]!, estacoes[i]!];
        // Entre as duas faces do vão não há concreto em toda a altura: o passo vale dos dois lados dele.
        if (de >= x - 0.03 && ate <= x + 1.03) continue;
        expect(ate - de).toBeLessThanOrEqual(0.2 + 1e-4);
      }
    });
  }

  it('estação perto da borda passa para cobrimento + raio; sem borda perto a lista é a mesma', () => {
    const est = [0, 0.2, 0.4, 0.6];
    expect(afastarDasBordas(est, [{ e: 1, lado: -1 }], 0.029, 0.2)).toBe(est);
    const novas = afastarDasBordas(est, [{ e: 0.41, lado: -1 }], 0.029, 0.2);
    expect(novas[2]).toBeCloseTo(0.381, 9);
    expect(novas.length).toBeGreaterThanOrEqual(est.length);
    for (let i = 1; i < novas.length; i++) expect(novas[i]! - novas[i - 1]!).toBeLessThanOrEqual(0.2 + 1e-9);
  });
});
