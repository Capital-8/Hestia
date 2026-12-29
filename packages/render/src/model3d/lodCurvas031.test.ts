import { familiaDaBiblioteca } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { familiaElegivelLod } from './lodComponentes3d.ts';

/* T1 da ficha hidro-restante: curva de eletroduto ou eletrocalha não vira caixa de longe. */

describe('T1: curvas ficam fora do LOD simples', () => {
  it.each(['fam_eletroduto_curva90', 'fam_eletrocalha_curva'])('%s', (id) => {
    expect(familiaElegivelLod(familiaDaBiblioteca(id), id)).toBe(false);
  });
  it('tomada continua com LOD simples', () => {
    expect(familiaElegivelLod(familiaDaBiblioteca('fam_tomada_2p_t'), 'fam_tomada_2p_t')).toBe(true);
  });
});
