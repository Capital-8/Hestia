import { describe, expect, it } from 'vitest';
import {
  alinharCaixas,
  distribuirCaixas,
  transladar,
  type CaixaMm,
  type ModoAlinhar,
  type ReferenciaAlinhar,
} from './alinharAninhados.ts';

/* Valores literais calculados à mão (mm, sistema local da família). */

const A: CaixaMm = { id: 'A', min: [0, 0, 0], max: [400, 500, 700] };
const B: CaixaMm = { id: 'B', min: [450, 10, 0], max: [1050, 500, 600] };
const C: CaixaMm = { id: 'C', min: [1100, 0, 50], max: [1300, 400, 650] };
const CAIXAS = [A, B, C];

const P1: CaixaMm = { id: 'P1', min: [0, 0, 0], max: [200, 100, 100] };
const P2: CaixaMm = { id: 'P2', min: [300, 0, 0], max: [500, 100, 100] };
const P3: CaixaMm = { id: 'P3', min: [1000, 0, 0], max: [1200, 100, 100] };

const Q1: CaixaMm = { id: 'Q1', min: [0, 0, 0], max: [100, 100, 100] };
const Q2: CaixaMm = { id: 'Q2', min: [150, 0, 0], max: [250, 100, 100] };
const Q3: CaixaMm = { id: 'Q3', min: [200, 0, 0], max: [300, 100, 100] };
const Q4: CaixaMm = { id: 'Q4', min: [900, 0, 0], max: [1000, 100, 100] };

/** Nenhum componente pode ser -0. */
function expectSemMenosZero(r: Record<string, number[]>): void {
  for (const v of Object.values(r)) {
    for (const n of v) expect(Object.is(n, -0)).toBe(false);
  }
}

describe('alinharCaixas', () => {
  it('esquerda (conjunto): alvo x=0', () => {
    const r = alinharCaixas(CAIXAS, 'esquerda');
    expect(r).toEqual({ A: [0, 0, 0], B: [-450, 0, 0], C: [-1100, 0, 0] });
    expectSemMenosZero(r);
  });

  it('direita (conjunto): alvo x=1300', () => {
    const r = alinharCaixas(CAIXAS, 'direita');
    expect(r).toEqual({ A: [900, 0, 0], B: [250, 0, 0], C: [0, 0, 0] });
    expectSemMenosZero(r);
  });

  it('centro_x (conjunto): união 0..1300, centro 650', () => {
    const r = alinharCaixas(CAIXAS, 'centro_x');
    expect(r).toEqual({ A: [450, 0, 0], B: [-100, 0, 0], C: [-550, 0, 0] });
    expectSemMenosZero(r);
  });

  it('frente (conjunto): alvo y=0', () => {
    const r = alinharCaixas(CAIXAS, 'frente');
    expect(r).toEqual({ A: [0, 0, 0], B: [0, -10, 0], C: [0, 0, 0] });
    expectSemMenosZero(r);
  });

  it('fundo (conjunto): alvo y=500', () => {
    const r = alinharCaixas(CAIXAS, 'fundo');
    expect(r).toEqual({ A: [0, 0, 0], B: [0, 0, 0], C: [0, 100, 0] });
    expectSemMenosZero(r);
  });

  it('centro_y (conjunto): união 0..500, centro 250', () => {
    const r = alinharCaixas(CAIXAS, 'centro_y');
    expect(r).toEqual({ A: [0, 0, 0], B: [0, -5, 0], C: [0, 50, 0] });
    expectSemMenosZero(r);
  });

  it('base (conjunto): alvo z=0', () => {
    const r = alinharCaixas(CAIXAS, 'base');
    expect(r).toEqual({ A: [0, 0, 0], B: [0, 0, 0], C: [0, 0, -50] });
    expectSemMenosZero(r);
  });

  it('topo (conjunto): alvo z=700', () => {
    const r = alinharCaixas(CAIXAS, 'topo');
    expect(r).toEqual({ A: [0, 0, 0], B: [0, 0, 100], C: [0, 0, 50] });
    expectSemMenosZero(r);
  });

  it('centro_z (conjunto): união 0..700, centro 350', () => {
    const r = alinharCaixas(CAIXAS, 'centro_z');
    expect(r).toEqual({ A: [0, 0, 0], B: [0, 0, 50], C: [0, 0, 0] });
    expectSemMenosZero(r);
  });

  it("direita com referência 'primeiro' (alvo = A.max.x = 400) e 'ultimo' (alvo = 1300)", () => {
    const primeiro = alinharCaixas(CAIXAS, 'direita', 'primeiro');
    expect(primeiro).toEqual({ A: [0, 0, 0], B: [-650, 0, 0], C: [-900, 0, 0] });
    const ultimo = alinharCaixas(CAIXAS, 'direita', 'ultimo');
    expect(ultimo).toEqual({ A: [900, 0, 0], B: [250, 0, 0], C: [0, 0, 0] });
    expectSemMenosZero(primeiro);
    expectSemMenosZero(ultimo);
  });

  it('referência padrão é o conjunto', () => {
    expect(alinharCaixas(CAIXAS, 'esquerda')).toEqual(alinharCaixas(CAIXAS, 'esquerda', 'conjunto'));
  });

  it('idempotência: aplicar os deslocamentos e recalcular dá zero (todos os modos e referências)', () => {
    const modos: ModoAlinhar[] = ['esquerda', 'direita', 'centro_x', 'frente', 'fundo', 'centro_y', 'base', 'topo', 'centro_z'];
    const refs: ReferenciaAlinhar[] = ['conjunto', 'primeiro', 'ultimo'];
    for (const modo of modos) {
      for (const ref of refs) {
        const d = alinharCaixas(CAIXAS, modo, ref);
        const movidas = CAIXAS.map((c) => transladar(c, d[c.id] ?? [0, 0, 0]));
        const d2 = alinharCaixas(movidas, modo, ref);
        for (const v of Object.values(d2)) expect(v).toEqual([0, 0, 0]);
      }
    }
  });

  it('lista vazia e caixa única dão deslocamento zero', () => {
    expect(alinharCaixas([], 'esquerda')).toEqual({});
    expect(alinharCaixas([], 'base', 'primeiro')).toEqual({});
    expect(alinharCaixas([A], 'centro_x')).toEqual({ A: [0, 0, 0] });
  });
});

describe('distribuirCaixas', () => {
  it('espaços iguais em x: gap 300, P2 desloca 200, P1 e P3 ficam', () => {
    const r = distribuirCaixas([P1, P2, P3], 'x', 'espacos_iguais');
    expect(r).toEqual({ P1: [0, 0, 0], P2: [200, 0, 0], P3: [0, 0, 0] });
    expectSemMenosZero(r);
  });

  it('mesma distribuição com a entrada fora de ordem (P3, P1, P2)', () => {
    const r = distribuirCaixas([P3, P1, P2], 'x', 'espacos_iguais');
    expect(r).toEqual({ P1: [0, 0, 0], P2: [200, 0, 0], P3: [0, 0, 0] });
  });

  it('espaços iguais com 4 caixas: gap 200 (Q2 +150, Q3 +400)', () => {
    const r = distribuirCaixas([Q1, Q2, Q3, Q4], 'x', 'espacos_iguais');
    expect(r).toEqual({ Q1: [0, 0, 0], Q2: [150, 0, 0], Q3: [400, 0, 0], Q4: [0, 0, 0] });
    expectSemMenosZero(r);
  });

  it('gap_fixo 20: P2 começa em 220 (-80), P3 em 440 (-560)', () => {
    const r = distribuirCaixas([P1, P2, P3], 'x', 'gap_fixo', 20);
    expect(r).toEqual({ P1: [0, 0, 0], P2: [-80, 0, 0], P3: [-560, 0, 0] });
    expectSemMenosZero(r);
  });

  it('com 2 caixas, espaços iguais dá tudo zero; listas vazias dão {}', () => {
    expect(distribuirCaixas([P1, P2], 'x', 'espacos_iguais')).toEqual({ P1: [0, 0, 0], P2: [0, 0, 0] });
    expect(distribuirCaixas([], 'x', 'espacos_iguais')).toEqual({});
    expect(distribuirCaixas([], 'y', 'gap_fixo', 0)).toEqual({});
  });
});

describe('transladar', () => {
  it('soma o deslocamento às duas pontas e mantém o id', () => {
    expect(transladar(A, [1, 2, 3])).toEqual({ id: 'A', min: [1, 2, 3], max: [401, 502, 703] });
  });
});

describe('erros', () => {
  it('ids repetidos', () => {
    expect(() => alinharCaixas([A, { ...A }], 'esquerda')).toThrow('ids repetidos');
    expect(() => distribuirCaixas([A, { ...A }], 'x', 'espacos_iguais')).toThrow('ids repetidos');
  });

  it('min > max em um eixo', () => {
    const ruim: CaixaMm = { id: 'X', min: [500, 0, 0], max: [400, 10, 10] };
    expect(() => alinharCaixas([A, ruim], 'esquerda')).toThrow('caixa inválida');
  });

  it('número não finito', () => {
    const ruim: CaixaMm = { id: 'X', min: [0, Number.NaN, 0], max: [10, 10, 10] };
    expect(() => alinharCaixas([ruim], 'base')).toThrow('caixa inválida');
  });

  it('gap_fixo sem gap finito', () => {
    expect(() => distribuirCaixas([P1, P2, P3], 'x', 'gap_fixo')).toThrow('gap inválido');
    expect(() => distribuirCaixas([P1, P2, P3], 'x', 'gap_fixo', Number.NaN)).toThrow('gap inválido');
  });
});
