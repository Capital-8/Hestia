import { describe, expect, it } from 'vitest';
import { alcasDoAlvo, centroDaAlca, idDaAlca, lerIdDaAlca } from './alcasPeca.ts';

const alvo = { min: [0.018, 0, 0.3] as const, max: [0.782, 0.54, 0.318] as const };

describe('alças da peça (funções puras)', () => {
  it('seis alças de face, uma por face da caixa', () => {
    expect(alcasDoAlvo(alvo)).toEqual(['0:min', '0:max', '1:min', '1:max', '2:min', '2:max']);
  });

  it('prateleira ou divisória troca as setas da espessura por uma seta de mover', () => {
    expect(alcasDoAlvo({ ...alvo, moverEixo: 2 })).toEqual(['0:min', '0:max', '1:min', '1:max', 'mover']);
  });

  it('ids: monta e lê; mover e ids inválidos não são face', () => {
    expect(idDaAlca(1, 'max')).toBe('1:max');
    expect(lerIdDaAlca('2:min')).toEqual({ eixo: 2, face: 'min' });
    expect(lerIdDaAlca('mover')).toBeNull();
    expect(lerIdDaAlca('3:min')).toBeNull();
  });

  it('o centro da alça é o centro da face; mover fica no centro da peça', () => {
    expect(centroDaAlca(alvo, '0:max')[0]).toBeCloseTo(0.782, 9);
    expect(centroDaAlca(alvo, '0:max')[1]).toBeCloseTo(0.27, 9);
    expect(centroDaAlca(alvo, '2:min')[2]).toBeCloseTo(0.3, 9);
    expect(centroDaAlca(alvo, 'mover')).toEqual([0.4, 0.27, 0.309]);
  });
});
