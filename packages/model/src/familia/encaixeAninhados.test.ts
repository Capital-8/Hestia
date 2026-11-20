import { describe, expect, it } from 'vitest';
import { transladar, type CaixaMm } from './alinharAninhados.ts';
import {
  LIMIAR_ENCAIXE_MM,
  encaixarNoVizinho,
  normalizarRotacao90,
  rotacionarCaixa90,
} from './encaixeAninhados.ts';

/* Valores literais calculados à mão (mm, sistema local da família). */

const N: CaixaMm = { id: 'N', min: [0, 0, 0], max: [400, 500, 700] };
const N2: CaixaMm = { id: 'N2', min: [1000, 0, 0], max: [1400, 500, 700] };
const N3: CaixaMm = { id: 'N3', min: [810, 0, 0], max: [1000, 500, 700] };

const mover = (id: string, min: [number, number, number], max: [number, number, number]): CaixaMm => ({ id, min, max });

/** Nenhum componente pode ser -0. */
function expectSemMenosZero(v: readonly number[]): void {
  for (const n of v) expect(Object.is(n, -0)).toBe(false);
}

describe('encaixarNoVizinho', () => {
  it('1. encosta em x a 15 mm e alinha y e z', () => {
    const r = encaixarNoVizinho(mover('M', [415, 0, 0], [815, 500, 700]), [N]);
    expect(r.delta).toEqual([-15, 0, 0]);
    expect(r.guias).toContainEqual({ eixo: 'x', tipo: 'encosta', posicao: 400, vizinhoId: 'N' });
  });

  it('2. folga de 25 mm (acima do limiar) não encosta', () => {
    const r = encaixarNoVizinho(mover('M', [425, 0, 0], [825, 500, 700]), [N]);
    expect(r.delta).toEqual([0, 0, 0]);
    expect(r.guias.some((g) => g.tipo === 'encosta')).toBe(false);
  });

  it('3. encosta em x e alinha y pelas duas arestas', () => {
    const r = encaixarNoVizinho(mover('M', [405, 7, 0], [805, 507, 700]), [N]);
    expect(r.delta).toEqual([-5, -7, 0]);
  });

  it('4. sem sobreposição em y não encosta nem alinha', () => {
    const r = encaixarNoVizinho(mover('M', [405, 600, 0], [805, 1100, 700]), [N]);
    expect(r.delta).toEqual([0, 0, 0]);
    expect(r.guias).toEqual([]);
  });

  it('5. encosta em y pela frente (+15) e alinha x e z', () => {
    const r = encaixarNoVizinho(mover('M', [0, -515, 0], [400, -15, 700]), [N]);
    expect(r.delta).toEqual([0, 15, 0]);
    expect(r.guias).toContainEqual({ eixo: 'y', tipo: 'encosta', posicao: 0, vizinhoId: 'N' });
  });

  it('6. encosta em z por cima (-12)', () => {
    const r = encaixarNoVizinho(mover('M', [0, 0, 712], [400, 500, 1412]), [N]);
    expect(r.delta).toEqual([0, 0, -12]);
  });

  it('7. com dois vizinhos, o que está fora do limiar é ignorado', () => {
    const r1 = encaixarNoVizinho(mover('M', [415, 0, 0], [815, 500, 700]), [N, N2]);
    expect(r1.delta).toEqual([-15, 0, 0]);
    expect(r1.guias.find((g) => g.eixo === 'x')).toEqual({ eixo: 'x', tipo: 'encosta', posicao: 400, vizinhoId: 'N' });

    const r2 = encaixarNoVizinho(mover('M', [590, 0, 0], [990, 500, 700]), [N, N2]);
    expect(r2.delta).toEqual([10, 0, 0]);
    expect(r2.guias).toContainEqual({ eixo: 'x', tipo: 'encosta', posicao: 1000, vizinhoId: 'N2' });
  });

  it('8. vence o menor |delta| entre vizinhos', () => {
    const r = encaixarNoVizinho(mover('M', [407, 0, 0], [807, 500, 700]), [N, N3]);
    expect(r.delta).toEqual([3, 0, 0]);
    expect(r.guias).toContainEqual({ eixo: 'x', tipo: 'encosta', posicao: 810, vizinhoId: 'N3' });
  });

  it('9. idempotente: aplicar o delta e rodar de novo dá zero', () => {
    const casos: CaixaMm[] = [
      mover('M', [415, 0, 0], [815, 500, 700]),
      mover('M', [405, 7, 0], [805, 507, 700]),
      mover('M', [0, -515, 0], [400, -15, 700]),
      mover('M', [0, 0, 712], [400, 500, 1412]),
    ];
    for (const m of casos) {
      const r1 = encaixarNoVizinho(m, [N]);
      const r2 = encaixarNoVizinho(transladar(m, r1.delta), [N]);
      expect(r2.delta).toEqual([0, 0, 0]);
    }
  });

  it('10. o vizinho com o mesmo id é ignorado; lista vazia dá zero', () => {
    const r1 = encaixarNoVizinho(N, [N]);
    expect(r1.delta).toEqual([0, 0, 0]);
    expect(r1.guias).toEqual([]);
    const r2 = encaixarNoVizinho(mover('M', [415, 0, 0], [815, 500, 700]), []);
    expect(r2).toEqual({ delta: [0, 0, 0], guias: [] });
  });

  it('11. limiar custom, limiar inválido e caixa inválida', () => {
    const m = mover('M', [425, 0, 0], [825, 500, 700]);
    expect(encaixarNoVizinho(m, [N], 30).delta).toEqual([-25, 0, 0]);
    expect(LIMIAR_ENCAIXE_MM).toBe(20);
    expect(() => encaixarNoVizinho(m, [N], -1)).toThrow('limiar inválido');
    expect(() => encaixarNoVizinho(m, [N], Number.NaN)).toThrow('limiar inválido');
    expect(() => encaixarNoVizinho(mover('M', [900, 0, 0], [800, 500, 700]), [N])).toThrow('caixa inválida');
    expect(() => encaixarNoVizinho(mover('M', [Number.NaN, 0, 0], [800, 500, 700]), [N])).toThrow('caixa inválida');
  });

  it('nunca devolve -0', () => {
    // Já encostado: a folga é 0 e o delta não pode sair como -0.
    const r = encaixarNoVizinho(mover('M', [400, 0, 0], [800, 500, 700]), [N]);
    expect(r.delta).toEqual([0, 0, 0]);
    expectSemMenosZero(r.delta);
  });
});

describe('normalizarRotacao90', () => {
  it('arredonda para o múltiplo de 90 mais próximo, empate para cima', () => {
    expect(normalizarRotacao90(0)).toBe(0);
    expect(normalizarRotacao90(44)).toBe(0);
    expect(normalizarRotacao90(45)).toBe(90);
    expect(normalizarRotacao90(89)).toBe(90);
    expect(normalizarRotacao90(90)).toBe(90);
    expect(normalizarRotacao90(135)).toBe(180);
    expect(normalizarRotacao90(225)).toBe(270);
    expect(normalizarRotacao90(315)).toBe(0);
    expect(normalizarRotacao90(360)).toBe(0);
    expect(normalizarRotacao90(450)).toBe(90);
    expect(normalizarRotacao90(-10)).toBe(0);
    expect(normalizarRotacao90(-50)).toBe(270);
    expect(normalizarRotacao90(-45)).toBe(0);
  });

  it('rotação não finita lança erro', () => {
    expect(() => normalizarRotacao90(Number.NaN)).toThrow('rotação inválida');
    expect(() => normalizarRotacao90(Number.POSITIVE_INFINITY)).toThrow('rotação inválida');
  });

  it('-0 não sai como -0', () => {
    expect(Object.is(normalizarRotacao90(-0), -0)).toBe(false);
  });
});

describe('rotacionarCaixa90', () => {
  const R: CaixaMm = { id: 'R', min: [0, 0, 0], max: [400, 500, 700] };
  const girada: CaixaMm = { id: 'R', min: [-50, 50, 0], max: [450, 450, 700] };

  it('1 e 3 quartos trocam as meias-extensões de x e y em torno do centro', () => {
    expect(rotacionarCaixa90(R, 1)).toEqual(girada);
    expect(rotacionarCaixa90(R, 3)).toEqual(girada);
  });

  it('-1 equivale a 3 quartos', () => {
    expect(rotacionarCaixa90(R, -1)).toEqual(girada);
  });

  it('0, 2 e 4 quartos mantêm a caixa', () => {
    expect(rotacionarCaixa90(R, 0)).toEqual(R);
    expect(rotacionarCaixa90(R, 2)).toEqual(R);
    expect(rotacionarCaixa90(R, 4)).toEqual(R);
  });

  it('quartos não inteiros lançam erro', () => {
    expect(() => rotacionarCaixa90(R, 1.5)).toThrow('quartos inválidos');
    expect(() => rotacionarCaixa90(R, Number.NaN)).toThrow('quartos inválidos');
  });

  it('não produz -0', () => {
    const c: CaixaMm = { id: 'C', min: [-200, -250, 0], max: [200, 250, 0] };
    const r = rotacionarCaixa90(c, 1);
    expect(r).toEqual({ id: 'C', min: [-250, -200, 0], max: [250, 200, 0] });
    expectSemMenosZero([...r.min, ...r.max]);
    expectSemMenosZero([...rotacionarCaixa90(c, 2).min, ...rotacionarCaixa90(c, 2).max]);
  });
});
