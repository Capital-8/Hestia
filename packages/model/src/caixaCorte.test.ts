import { describe, expect, it } from 'vitest';
import { caixaCorteValida, caixaQueEnvolve, dentroDosPlanos, moverFace, planosDaCaixaCorte, posicaoDaFace, posicionarFace, trechoDoRaio, type CaixaCorte } from './caixaCorte.ts';

const caixa: CaixaCorte = { ativa: true, giro: 0, centro: { x: 2, y: 3, z: 1 }, tam: { x: 4, y: 6, z: 2 } };

describe('caixa de corte', () => {
  it('mover uma face não mexe na oposta, com qualquer giro', () => {
    const girada = { ...caixa, giro: 30 };
    const m = moverFace(girada, 'xMax', 0.5);
    expect(posicaoDaFace(m, 'xMax')).toBeCloseTo(posicaoDaFace(girada, 'xMax') + 0.5, 9);
    expect(posicaoDaFace(m, 'xMin')).toBeCloseTo(posicaoDaFace(girada, 'xMin'), 9);
  });

  it('posição digitada vale para a face pedida e a medida nunca some', () => {
    expect(posicaoDaFace(posicionarFace(caixa, 'zMax', 1.2), 'zMax')).toBeCloseTo(1.2, 9);
    expect(moverFace(caixa, 'xMax', -100).tam.x).toBeCloseTo(0.1, 9);
  });

  it('planos separam dentro de fora e o raio entra e sai pela caixa', () => {
    const planos = planosDaCaixaCorte(caixa);
    expect(dentroDosPlanos(planos, caixa.centro)).toBe(true);
    expect(dentroDosPlanos(planos, { x: 4.5, y: 3, z: 1 })).toBe(false);
    expect(trechoDoRaio(planos, { x: -3, y: 3, z: 1 }, { x: 1, y: 0, z: 0 })).toEqual([3, 7]);
    expect(trechoDoRaio(planos, { x: -3, y: 30, z: 1 }, { x: 1, y: 0, z: 0 })).toBeNull();
  });

  it('envolve os pontos com folga, nos eixos do giro', () => {
    const c = caixaQueEnvolve([{ x: 0, y: 0, z: 0 }, { x: 2, y: 4, z: 3 }], 0, 0.5)!;
    expect(c.centro).toEqual({ x: 1, y: 2, z: 1.5 });
    expect(c.tam).toEqual({ x: 3, y: 5, z: 4 });
    expect(caixaQueEnvolve([], 0, 1)).toBeNull();
  });

  it('valor gravado estranho não vale', () => {
    expect(caixaCorteValida(caixa)).toBe(true);
    expect(caixaCorteValida({ ...caixa, tam: { x: 0, y: 1, z: 1 } })).toBe(false);
    expect(caixaCorteValida(undefined)).toBe(false);
  });
});
