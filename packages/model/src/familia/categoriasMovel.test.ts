import { describe, expect, it } from 'vitest';
import { CATEGORIAS_DE_MOVEL, ehCategoriaDeMovel, temCaixariaDeMarcenaria } from './categorias.ts';

/* 0.2.9: móvel (marcenaria/mobiliário) usa materiais/formas de móvel; só marcenaria tem as camadas de caixaria. */

describe('categorias de móvel', () => {
  it('marcenaria e mobiliário são móvel; instalações e o resto não são', () => {
    expect(CATEGORIAS_DE_MOVEL).toEqual(['marcenaria', 'mobiliario']);
    expect(ehCategoriaDeMovel('marcenaria')).toBe(true);
    expect(ehCategoriaDeMovel('mobiliario')).toBe(true);
    for (const c of ['decoracao', 'loucas', 'equipamento', 'tubulacao', 'conexao_tubo', 'eletroduto', 'duto', 'perfil_estrutural', 'generico'] as const) {
      expect(ehCategoriaDeMovel(c), c).toBe(false);
    }
  });

  it('só marcenaria tem Caixa/Interior/Fachada (cadeira, sofá e cama são mobiliário)', () => {
    expect(temCaixariaDeMarcenaria('marcenaria')).toBe(true);
    for (const c of ['mobiliario', 'decoracao', 'tubulacao', 'generico'] as const) expect(temCaixariaDeMarcenaria(c), c).toBe(false);
  });
});
