import { describe, expect, it } from 'vitest';
import type { ArmaduraDef } from './armadura.ts';
import { createEmptyProject } from './defaults.ts';
import { barrasDoElemento, tabelaFerrosDoProjeto } from './tabelaFerros.ts';
import type { Floor, Layer, Project, Slab, SlabType } from './types.ts';
import { faixaEstrutural } from './wallType.ts';

const camada = (fn: Layer['function'], thickness: number): Layer => ({ function: fn, thickness, materialId: 'm' }) as Layer;
const malhas: ArmaduraDef[] = [
  { papel: 'malha', face: 'inferior', bitolaMm: 10, espacamentoCm: 20, recobrimentoMm: 25, direcao: 'x' },
  { papel: 'malha', face: 'superior', bitolaMm: 10, espacamentoCm: 20, recobrimentoMm: 25, direcao: 'x' },
];
const contorno = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];

function projeto(kind: 'slab' | 'floor', layers: Layer[], slope?: Slab['slope']): Project {
  const p = createEmptyProject();
  const tipo = { id: 't', name: 't', layers, cost: 0, estrutural: true, armadura: malhas } as unknown as SlabType;
  if (kind === 'slab') p.slabTypes.t = tipo;
  else p.floorTypes.t = tipo;
  p.elements.e = { id: 'e', kind, typeId: 't', levelId: 'lv_0', boundary: contorno, holes: [], heightOffset: 0, slope: slope ?? null, order: 1, mark: 'L1', marca: 'L1' } as unknown as Slab | Floor;
  return p;
}

/** Cotas do eixo das barras de cima e de baixo, sem a subida da inclinação. */
function cotas(p: Project, subida: (x: number) => number = () => 0): { topo: number; base: number } {
  const barras = barrasDoElemento(p, 'e');
  const de = (face: string): number[] => barras.filter((b) => b.face === face).flatMap((b) => b.pontos.map((q) => q[2] - subida(q[0])));
  return { topo: Math.max(...de('superior')), base: Math.min(...de('inferior')) };
}

const DUAS = [camada('finish1', 0.05), camada('structure', 0.12)];
const TRES = [camada('finish1', 0.03), camada('structure', 0.12), camada('finish2', 0.02)];
const cota0 = createEmptyProject().levels.find((l) => l.id === 'lv_0')!.elevation;

describe('armadura só na estrutura da laje e do piso', () => {
  it('faixa estrutural: recuo das camadas de cima e espessura da estrutura; sem estrutura, o tipo inteiro', () => {
    expect(faixaEstrutural({ layers: DUAS })).toEqual({ recuo: 0.05, espessura: expect.closeTo(0.12, 9) });
    expect(faixaEstrutural({ layers: TRES })).toEqual({ recuo: 0.03, espessura: expect.closeTo(0.12, 9) });
    expect(faixaEstrutural({ layers: [camada('finish1', 0.02), camada('substrate', 0.03)] })).toEqual({ recuo: 0, espessura: expect.closeTo(0.05, 9) });
  });

  for (const kind of ['slab', 'floor'] as const) {
    it.each([
      ['duas camadas', DUAS, 0.05],
      ['três camadas', TRES, 0.03],
    ])(`${kind} com %s: cobrimento medido das faces da estrutura`, (_n, layers, recuo) => {
      const c = cotas(projeto(kind, layers));
      expect(c.topo).toBeCloseTo(cota0 - recuo - 0.025 - 0.005, 6);
      expect(c.base).toBeCloseTo(cota0 - recuo - 0.12 + 0.025 + 0.005, 6);
    });
  }

  it('laje inclinada: as barras sobem junto, dentro da estrutura', () => {
    const slope = { dir: { x: 1, y: 0 }, percent: 5, origin: { x: 0, y: 0 } } as unknown as Slab['slope'];
    const p = projeto('slab', TRES, slope);
    // tirada a subida da rampa, as cotas são as da laje plana
    const c = cotas(p, (x) => 0.05 * x);
    expect(c.topo).toBeCloseTo(cota0 - 0.03 - 0.025 - 0.005, 6);
    expect(c.base).toBeCloseTo(cota0 - 0.03 - 0.12 + 0.025 + 0.005, 6);
  });

  it('volume de concreto conta só a estrutura', () => {
    const r = tabelaFerrosDoProjeto(projeto('slab', TRES));
    expect(r.grupos.reduce((v, g) => v + g.volumeConcretoM3, 0)).toBeCloseTo(4 * 3 * 0.12, 6);
  });
});
