import { FAMILIA_ARMARIO, type CategoriaFamilia, type Familia } from '@hestia/model';
import { beforeEach, describe, expect, it } from 'vitest';
import { FORMAS_FAIXA, TIPOS_FORMA, criarCorpoNoEditor, selecionarCorpo } from './familiaCorpo.ts';
import { useFamilia } from './familiaStore.ts';

const clone = (): Familia => structuredClone(FAMILIA_ARMARIO);
const criarNa = (categoria: CategoriaFamilia): void => {
  const f: Familia = { ...clone(), categoria };
  useFamilia.getState().novaFamilia(f);
  useFamilia.getState().ocultar();
  selecionarCorpo(null);
};

beforeEach(() => {
  criarNa('marcenaria');
});

describe('grupo "Formas" da faixa', () => {
  it('traz as cinco formas da ficha e deixa a varredura mesclada fora do grupo', () => {
    expect(FORMAS_FAIXA).toEqual(['extrusao', 'revolucao', 'varredura', 'transicao', 'malha']);
    expect(FORMAS_FAIXA).not.toContain('varreduraMesclada');
    for (const tipo of FORMAS_FAIXA) expect(TIPOS_FORMA).toContain(tipo);
  });

  it('criar pela faixa num móvel usa o padrão de móvel (varredura retangular de madeira)', () => {
    expect(criarCorpoNoEditor('varredura')).toBeNull();
    const corpo = useFamilia.getState().familia().corpos![0]!;
    expect(corpo.material).toBe('comp_carvalho');
    expect(corpo.papel).toBe('perfil');
    if (corpo.forma.tipo === 'varredura') expect(corpo.forma.perfil.tipo).toBe('retangulo');
  });

  it('criar na mesma faixa numa família de instalações continua o padrão de tubo', () => {
    criarNa('tubulacao');
    expect(criarCorpoNoEditor('varredura')).toBeNull();
    const corpo = useFamilia.getState().familia().corpos![0]!;
    expect(corpo.material).toBeUndefined();
    expect(corpo.papel).toBe('tubo');
    if (corpo.forma.tipo === 'varredura') expect(corpo.forma.perfil.tipo).toBe('circulo');
  });
});
