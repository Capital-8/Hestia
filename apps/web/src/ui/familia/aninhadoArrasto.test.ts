import { describe, expect, it } from 'vitest';
import {
  EIXO_MUNDO,
  arredondarDeltaMm,
  eixoDaAlca,
  passoMm,
  projetarNoEixoM,
  rotuloDoArrasto,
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
  it('as alças de mover do gizmo (mover_x e mover_y) devolvem o eixo X e Y', () => {
    expect(eixoDaAlca('mover_x')).toBe(0);
    expect(eixoDaAlca('mover_y')).toBe(1);
  });

  it('pad central, anel de giro, medidas e alça desconhecida ficam fora: null', () => {
    expect(eixoDaAlca('mover_xy')).toBeNull();
    expect(eixoDaAlca('girar')).toBeNull();
    expect(eixoDaAlca('dim_L')).toBeNull();
    expect(eixoDaAlca('xyz')).toBeNull();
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
