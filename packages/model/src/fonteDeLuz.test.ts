import { describe, expect, it } from 'vitest';
import { resolverFonteDeLuz, validarFonteDeLuz, type FonteDeLuz } from './fonteDeLuz.ts';
import { FAMILIA_ARMARIO } from './familia/exemplos.ts';

/** Spot de catálogo: 800 lm, 3000 K, feixe 20°/40°. */
const spot = (): FonteDeLuz => ({
  tipo: 'spot',
  cor: { modo: 'kelvin', kelvin: 3000 },
  fluxoLm: 800,
  conesGraus: { interno: 20, externo: 40 },
  projetaSombra: true,
});

describe('família antiga sem luz', () => {
  it('round-trip JSON é idêntico e a fonte ausente não é erro', () => {
    const original = structuredClone(FAMILIA_ARMARIO);
    expect('luz' in original).toBe(false);
    const texto = JSON.stringify(original);
    const lida = JSON.parse(texto);
    expect(JSON.stringify(lida)).toBe(texto);
    expect(lida).toEqual(original);
    expect(validarFonteDeLuz(undefined)).toEqual([]);
  });
});

describe('validação da fonte de luz', () => {
  it('spot de 800 lm, 3000 K e cone 20°/40° é válido', () => {
    expect(validarFonteDeLuz(spot())).toEqual([]);
  });
  it('cone com interno 45° e externo 40° dá exatamente um erro que menciona o cone', () => {
    const erros = validarFonteDeLuz({ ...spot(), conesGraus: { interno: 45, externo: 40 } });
    expect(erros).toHaveLength(1);
    expect(erros[0]).toMatch(/cone/);
  });
  it('kelvin 500, rgb #12345, área sem tamanho e pontual com cone são erros', () => {
    const kelvin = validarFonteDeLuz({ ...spot(), cor: { modo: 'kelvin', kelvin: 500 } });
    expect(kelvin).toHaveLength(1);
    expect(kelvin[0]).toMatch(/Temperatura de cor/);
    const rgb = validarFonteDeLuz({ ...spot(), cor: { modo: 'rgb', rgb: '#12345' } });
    expect(rgb).toHaveLength(1);
    expect(rgb[0]).toMatch(/#rrggbb/);
    const area: FonteDeLuz = {
      tipo: 'area', forma: 'retangulo', cor: { modo: 'kelvin', kelvin: 4000 }, fluxoLm: 1200, projetaSombra: false,
    };
    const semTamanho = validarFonteDeLuz(area);
    expect(semTamanho).toHaveLength(1);
    expect(semTamanho[0]).toMatch(/tamanho em mm/);
    const pontual: FonteDeLuz = {
      tipo: 'pontual', cor: { modo: 'kelvin', kelvin: 2700 }, fluxoLm: 600, conesGraus: { interno: 20, externo: 40 }, projetaSombra: false,
    };
    const coneEmPontual = validarFonteDeLuz(pontual);
    expect(coneEmPontual).toHaveLength(1);
    expect(coneEmPontual[0]).toMatch(/cone/);
  });
  it('área esfera, disco sem altura, alcance zero, IES sem hash e fluxo fora da faixa', () => {
    expect(validarFonteDeLuz({
      tipo: 'area', forma: 'esfera', cor: { modo: 'rgb', rgb: '#a1b2c3' }, fluxoLm: 900,
      tamanhoMm: { largura: 300, raio: 150 }, projetaSombra: true,
    })).toEqual([]);
    expect(validarFonteDeLuz({
      tipo: 'area', forma: 'disco', cor: { modo: 'kelvin', kelvin: 4000 }, fluxoLm: 1200,
      tamanhoMm: { largura: 300 }, projetaSombra: false,
    })).toHaveLength(1);
    expect(validarFonteDeLuz({ ...spot(), alcanceM: 0 })[0]).toMatch(/alcance/);
    expect(validarFonteDeLuz({ ...spot(), ies: { caminho: 'x.ies', hash: '' } })[0]).toMatch(/IES/);
    expect(validarFonteDeLuz({ ...spot(), fluxoLm: 0 })).toHaveLength(1);
    expect(validarFonteDeLuz({ ...spot(), fluxoLm: 1_000_001 })).toHaveLength(1);
  });
});

describe('resolução com parâmetros da instância', () => {
  const familia = (): { luz?: FonteDeLuz } => ({ luz: spot() });

  it('a instância sobrescreve fluxo e kelvin; valor fora da faixa mantém o da família', () => {
    expect(resolverFonteDeLuz(familia(), { 'luz.fluxoLm': 1200 }).fluxoLm).toBe(1200);
    expect(resolverFonteDeLuz(familia(), { 'luz.fluxoLm': -5 }).fluxoLm).toBe(800);
    expect(resolverFonteDeLuz(familia(), { 'luz.kelvin': 4000 }).cor.kelvin).toBe(4000);
    expect(resolverFonteDeLuz(familia(), { 'luz.kelvin': 500 }).cor.kelvin).toBe(3000);
  });

  it('cone e tamanho só mudam com o par/medida válidos', () => {
    expect(resolverFonteDeLuz(familia(), { 'luz.coneExterno': 30 }).conesGraus).toEqual({ interno: 20, externo: 30 });
    expect(resolverFonteDeLuz(familia(), { 'luz.coneInterno': 45, 'luz.coneExterno': 40 }).conesGraus).toEqual({ interno: 20, externo: 40 });
    const area: { luz?: FonteDeLuz } = {
      luz: { tipo: 'area', forma: 'retangulo', cor: { modo: 'rgb', rgb: '#ffffff' }, fluxoLm: 1000, tamanhoMm: { largura: 600, altura: 600 }, projetaSombra: false },
    };
    expect(resolverFonteDeLuz(area, { 'luz.largura': 1200, 'luz.altura': 300 }).tamanhoMm).toEqual({ largura: 1200, altura: 300 });
    expect(resolverFonteDeLuz(area, { 'luz.largura': 0 }).tamanhoMm).toEqual({ largura: 600, altura: 600 });
  });

  it('não muta a família nem os valores da instância; devolve cópia independente', () => {
    const f = familia();
    const valores = { 'luz.fluxoLm': 1200 };
    const antesFamilia = JSON.stringify(f);
    const antesValores = JSON.stringify(valores);
    const luz = resolverFonteDeLuz(f, valores);
    luz.cor.kelvin = 9999;
    expect(JSON.stringify(f)).toBe(antesFamilia);
    expect(JSON.stringify(valores)).toBe(antesValores);
    expect(f.luz?.cor.kelvin).toBe(3000);
  });

  it('família sem luz não resolve', () => {
    expect(() => resolverFonteDeLuz({})).toThrow(/não tem fonte de luz/);
  });
});
