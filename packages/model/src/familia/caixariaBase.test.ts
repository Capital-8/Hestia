import { describe, expect, it } from 'vitest';
import { alturaPermitidaDoPe, cargaTotalKg } from './caixariaBase.ts';

/* Limite de altura e carga do pé de catálogo (ficha M-C2b). Valores LITERAIS. */

describe('alturaPermitidaDoPe', () => {
  it('limita a altura ao intervalo do item', () => {
    expect(alturaPermitidaDoPe({ alturaMin: 100, alturaMax: 150 }, 90)).toBe(100);
    expect(alturaPermitidaDoPe({ alturaMin: 100, alturaMax: 150 }, 160)).toBe(150);
    expect(alturaPermitidaDoPe({ alturaMin: 100, alturaMax: 150 }, 120)).toBe(120);
  });

  it('item sem limites devolve a altura desejada', () => {
    expect(alturaPermitidaDoPe({}, 90)).toBe(90);
  });

  it('item com mínimo igual ao máximo (roldana de 75 mm) fixa a altura', () => {
    expect(alturaPermitidaDoPe({ alturaMin: 75, alturaMax: 75 }, 200)).toBe(75);
  });
});

describe('cargaTotalKg', () => {
  it('carga por pé vezes a quantidade', () => {
    expect(cargaTotalKg({ cargaKg: 50 }, 4)).toBe(200);
  });

  it('sem cargaKg devolve null', () => {
    expect(cargaTotalKg({}, 4)).toBeNull();
  });
});
