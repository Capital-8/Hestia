import { describe, expect, it } from 'vitest';
import {
  EIXO_MUNDO,
  arredondarDeltaMm,
  eixoDaAlca,
  eixosDoModo,
  passoMm,
  projetarNoEixoM,
  rotuloDoArrasto,
  rotuloDoPlano,
  textoDoDeslocamento,
  vetorDoEixo,
} from './aninhadoArrasto.ts';

describe('passoMm', () => {
  it('10 mm sem Shift e 1 mm com Shift', () => {
    expect(passoMm(false)).toBe(10);
    expect(passoMm(true)).toBe(1);
  });
});

describe('arredondarDeltaMm', () => {
  it('arredonda ao múltiplo mais próximo do passo, em mm', () => {
    expect(arredondarDeltaMm(0.0123, 10)).toBe(10);
    expect(arredondarDeltaMm(0.0157, 10)).toBe(20);
    expect(arredondarDeltaMm(0.0123, 1)).toBe(12);
    expect(arredondarDeltaMm(-0.0156, 10)).toBe(-20);
  });

  it('zero negativo vira zero positivo (sem -0)', () => {
    const r = arredondarDeltaMm(-0.0004, 10);
    expect(r).toBe(0);
    expect(Object.is(r, -0)).toBe(false);
  });
});

describe('eixoDaAlca', () => {
  it('as setas de mover (mover_x e mover_y) devolvem o eixo X (0) e Y (1)', () => {
    expect(eixoDaAlca('mover_x')).toEqual({ tipo: 'eixo', eixo: 0 });
    expect(eixoDaAlca('mover_y')).toEqual({ tipo: 'eixo', eixo: 1 });
  });

  it('o pad central (mover_xy) é o plano XY', () => {
    expect(eixoDaAlca('mover_xy')).toEqual({ tipo: 'plano' });
  });

  it('anel de giro, medidas e alças desconhecidas ficam fora: null', () => {
    expect(eixoDaAlca('girar')).toBeNull();
    expect(eixoDaAlca('x')).toBeNull();
    expect(eixoDaAlca('dim_L')).toBeNull();
    expect(eixoDaAlca('xyz')).toBeNull();
  });
});

describe('eixosDoModo', () => {
  it('eixo move só o seu eixo; o plano XY move X e Y, nunca Z', () => {
    expect(eixosDoModo({ tipo: 'eixo', eixo: 0 })).toEqual([0]);
    expect(eixosDoModo({ tipo: 'eixo', eixo: 1 })).toEqual([1]);
    expect(eixosDoModo({ tipo: 'plano' })).toEqual([0, 1]);
  });
});

describe('rótulos do arrasto', () => {
  it('o rótulo de eixo mostra mm inteiros (Math.round), sem sinal em zero', () => {
    expect(rotuloDoArrasto(0, 19.6)).toBe('Mover X: +20 mm');
    expect(rotuloDoArrasto(1, -0.2)).toBe('Mover Y: 0 mm');
  });

  it('o texto dos eixos com deslocamento omite os eixos parados', () => {
    expect(textoDoDeslocamento([10, -20, 0])).toBe('X +10 mm, Y -20 mm');
    expect(textoDoDeslocamento([0, 0, 0])).toBe('0 mm');
    expect(textoDoDeslocamento([0, 0, -5])).toBe('Z -5 mm');
  });

  it('o rótulo do pad mostra os dois eixos', () => {
    expect(rotuloDoPlano([10, -20, 0])).toBe('Mover XY: X +10 mm, Y -20 mm');
    expect(rotuloDoPlano([0, 0, 0])).toBe('Mover XY: 0 mm');
  });
});

describe('projetarNoEixoM e eixos do mundo', () => {
  it('projeta o deslocamento no eixo X', () => {
    expect(projetarNoEixoM({ x: 0, y: 0, z: 0 }, { x: 0.0123, y: 0.5, z: 0 }, EIXO_MUNDO[0])).toBeCloseTo(0.0123, 6);
  });

  it('projeta em eixo oblíquo: (3 * 0,6) + (4 * 0,8) = 5', () => {
    expect(projetarNoEixoM({ x: 1, y: 2, z: 3 }, { x: 4, y: 6, z: 3 }, { x: 0.6, y: 0.8, z: 0 })).toBeCloseTo(5, 6);
  });
});

describe('vetorDoEixo e rotuloDoArrasto', () => {
  it('põe o valor no eixo pedido', () => {
    expect(vetorDoEixo(0, 10)).toEqual([10, 0, 0]);
    expect(vetorDoEixo(1, 10)).toEqual([0, 10, 0]);
    expect(vetorDoEixo(2, -5)).toEqual([0, 0, -5]);
  });

  it('rótulo com sinal explícito para positivo', () => {
    expect(rotuloDoArrasto(0, 10)).toBe('Mover X: +10 mm');
    expect(rotuloDoArrasto(2, -20)).toBe('Mover Z: -20 mm');
    expect(rotuloDoArrasto(1, 0)).toBe('Mover Y: 0 mm');
  });
});
