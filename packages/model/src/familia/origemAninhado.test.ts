import { describe, expect, it } from 'vitest';
import { tentar } from './expressao.ts';
import { deslocarOrigem, deslocarOrigemAninhado } from './origemAninhado.ts';

/* Valores literais calculados à mão (mm). */

describe('deslocarOrigemAninhado: sem parâmetros (número gravado como texto)', () => {
  it('soma o deslocamento ao número', () => {
    expect(deslocarOrigemAninhado(['100', '0', '0'], 0, 25)).toBe('125');
    expect(deslocarOrigemAninhado(['100', '0', '0'], 0, -30)).toBe('70');
    expect(deslocarOrigemAninhado(['100.5', '0', '0'], 0, 0.25)).toBe('100.75');
    expect(deslocarOrigemAninhado(['0', '0', '0'], 1, -12)).toBe('-12');
    expect(deslocarOrigemAninhado(['10 + 5', '0', '0'], 0, 5)).toBe('20');
  });

  it('arredonda o deslocamento a 0,001 mm', () => {
    expect(deslocarOrigemAninhado(['0', '0', '0'], 2, 0.0004)).toBe('0');
    expect(deslocarOrigemAninhado(['0', '0', '0'], 2, 0.0006)).toBe('0.001');
  });
});

describe('deslocarOrigemAninhado: com parâmetros (fórmula mantida)', () => {
  it('soma e subtrai entre parênteses', () => {
    expect(deslocarOrigemAninhado(['L - esp', '0', '0'], 0, 15)).toBe('(L - esp) + 15');
    expect(deslocarOrigemAninhado(['L - esp', '0', '0'], 0, -15)).toBe('(L - esp) - 15');
    expect(deslocarOrigemAninhado(['(L - esp) + 15', '0', '0'], 0, 5)).toBe('((L - esp) + 15) + 5');
  });

  it('o deslocamento zero devolve exatamente a mesma string', () => {
    expect(deslocarOrigemAninhado(['L - esp', '0', '0'], 0, 0)).toBe('L - esp');
  });

  it('a forma com parâmetros avalia como esperado', () => {
    const env = { L: 800, esp: 18 };
    const mais = tentar(deslocarOrigemAninhado(['L - esp', '0', '0'], 0, 15), env);
    const menos = tentar(deslocarOrigemAninhado(['L - esp', '0', '0'], 0, -15), env);
    expect(mais).toEqual({ ok: true, valor: 797 });
    expect(menos).toEqual({ ok: true, valor: 767 });
  });
});

describe('deslocarOrigemAninhado: erros', () => {
  it('deslocamento não finito', () => {
    expect(() => deslocarOrigemAninhado(['0', '0', '0'], 0, NaN)).toThrow('deslocamento inválido');
    expect(() => deslocarOrigemAninhado(['0', '0', '0'], 0, Infinity)).toThrow('deslocamento inválido');
  });

  it('eixo fora de 0, 1, 2', () => {
    expect(() => deslocarOrigemAninhado(['0', '0', '0'], 3 as 0, 5)).toThrow('eixo inválido');
  });

  it('origem que não faz parse', () => {
    expect(() => deslocarOrigemAninhado(['(', '0', '0'], 0, 5)).toThrow('origem inválida');
  });

  it('origem sem parâmetros que não avalia a número', () => {
    expect(() => deslocarOrigemAninhado(['1 / 0', '0', '0'], 0, 5)).toThrow('origem inválida');
    expect(() => deslocarOrigemAninhado(['"texto"', '0', '0'], 0, 5)).toThrow('origem inválida');
  });
});

describe('deslocarOrigem', () => {
  it('aplica os três eixos, pulando o de delta 0', () => {
    const origem: [string, string, string] = ['100', 'L - esp', '0'];
    expect(deslocarOrigem(origem, [25, 0, -10])).toEqual(['125', 'L - esp', '-10']);
  });

  it('devolve nova tupla e não altera a original', () => {
    const origem: [string, string, string] = ['100', '0', '0'];
    const r = deslocarOrigem(origem, [0, 0, 0]);
    expect(r).toEqual(['100', '0', '0']);
    expect(r).not.toBe(origem);
    expect(origem).toEqual(['100', '0', '0']);
  });
});
