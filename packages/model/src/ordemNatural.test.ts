import { describe, expect, it } from 'vitest';
import { compararNomeEmOrdemNumerica } from './ordemNatural.ts';

describe('ordem numérica dos nomes (comparador único do model)', () => {
  it('ordena C1, C2, C10 e nomes com texto e números', () => {
    expect(['C10', 'C2', 'C1', 'C20'].sort(compararNomeEmOrdemNumerica)).toEqual(['C1', 'C2', 'C10', 'C20']);
    expect(['QD 2', 'QD 10', 'QD 1'].sort(compararNomeEmOrdemNumerica)).toEqual(['QD 1', 'QD 2', 'QD 10']);
  });
});
