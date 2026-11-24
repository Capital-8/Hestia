import { describe, expect, it } from 'vitest';
import { CHAVES_LUZ, resolverFonteDeLuz, type FonteDeLuz } from './fonteDeLuz.ts';

/** Spot de catálogo: 800 lm, 3000 K, feixe 25°/45° e sombra ligada. */
const spot = (): FonteDeLuz => ({
  tipo: 'spot',
  cor: { modo: 'kelvin', kelvin: 3000 },
  fluxoLm: 800,
  conesGraus: { interno: 25, externo: 45 },
  projetaSombra: true,
});

/** Painel de área que NÃO projeta sombra (padrão da fita LED). */
const areaSemSombra = (): FonteDeLuz => ({
  tipo: 'area',
  forma: 'retangulo',
  cor: { modo: 'kelvin', kelvin: 4000 },
  fluxoLm: 3200,
  tamanhoMm: { largura: 600, altura: 600 },
  projetaSombra: false,
});

describe('sombra por instância (L4, painel Fotometria)', () => {
  it('a chave reservada é luz.sombra', () => {
    expect(CHAVES_LUZ.sombra).toBe('luz.sombra');
  });

  it('booleano da instância sobrescreve o da família nos dois sentidos', () => {
    expect(resolverFonteDeLuz({ luz: spot() }, { 'luz.sombra': false }).projetaSombra).toBe(false);
    expect(resolverFonteDeLuz({ luz: areaSemSombra() }, { 'luz.sombra': true }).projetaSombra).toBe(true);
  });

  it('valor que não é booleano é ignorado (vale o da família)', () => {
    expect(resolverFonteDeLuz({ luz: spot() }, { 'luz.sombra': 'nao' }).projetaSombra).toBe(true);
    expect(resolverFonteDeLuz({ luz: areaSemSombra() }, { 'luz.sombra': 0 }).projetaSombra).toBe(false);
    expect(resolverFonteDeLuz({ luz: spot() }, { 'luz.sombra': true }).projetaSombra).toBe(true);
  });

  it('sem a chave, a fonte da família fica igual (nada muda para quem já existia)', () => {
    expect(resolverFonteDeLuz({ luz: spot() }).projetaSombra).toBe(true);
    expect(resolverFonteDeLuz({ luz: spot() }, { 'luz.fluxoLm': 1200 }).projetaSombra).toBe(true);
  });
});
