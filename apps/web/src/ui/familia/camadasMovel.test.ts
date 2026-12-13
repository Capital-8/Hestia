import type { CategoriaFamilia } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { CAMADAS, camadasDaFamilia } from './camadas.ts';

/* 0.2.9: Caixa/Interior/Fachada só em marcenaria; cadeira, sofá e cama (mobiliário) ficam com Acabamento e Montagem. */

describe('camadas por categoria da família', () => {
  it('marcenaria mantém as cinco camadas, na ordem da faixa', () => {
    expect(camadasDaFamilia('marcenaria')).toEqual(['caixa', 'interior', 'fachada', 'acabamento', 'montagem']);
  });

  it('mobiliário (cadeira, sofá, cama) e instalações só têm Acabamento e Montagem', () => {
    for (const c of ['mobiliario', 'decoracao', 'loucas', 'tubulacao', 'eletroduto', 'duto', 'generico'] as CategoriaFamilia[]) {
      expect(camadasDaFamilia(c), c).toEqual(['acabamento', 'montagem']);
    }
  });

  it('toda camada devolvida existe na lista completa e nenhuma some da marcenaria', () => {
    for (const c of ['marcenaria', 'mobiliario', 'tubulacao'] as const) {
      const visiveis = camadasDaFamilia(c);
      for (const camada of visiveis) expect(CAMADAS).toContain(camada);
      expect(new Set(visiveis).size).toBe(visiveis.length);
    }
    expect(new Set(camadasDaFamilia('marcenaria'))).toEqual(new Set(CAMADAS));
  });
});
