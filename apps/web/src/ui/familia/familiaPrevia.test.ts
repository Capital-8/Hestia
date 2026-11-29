import { criarFamiliaCaixaria } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { parametrosDaPrevia } from './familiaPrevia.ts';

// Caixaria: L 800, A 720, P 560 (padrões de criarFamiliaCaixaria); esp é calculado por fórmula (corpo.esp).
describe('parametrosDaPrevia', () => {
  it('a caixaria oferece na prévia só os parâmetros livres, sem L/A/P nem a fórmula esp', () => {
    const f = criarFamiliaCaixaria();
    const ids = parametrosDaPrevia(f);
    expect(ids).toEqual(['corpo', 'mat_porta', 'mat_tampo', 'mat_fundo']);
    expect(ids).not.toContain('L');
    expect(ids).not.toContain('A');
    expect(ids).not.toContain('P');
    expect(ids).not.toContain('esp');
  });
});
