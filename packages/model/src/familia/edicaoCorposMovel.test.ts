import { describe, expect, it } from 'vitest';
import { FAMILIA_ARMARIO } from './exemplos.ts';
import type { Familia } from './tipos.ts';
import { adicionarCorpo, criarCorpoPadrao } from './edicaoCorpos.ts';

const clone = <T>(x: T): T => structuredClone(x);

/* 0.2.9: corpo criado num móvel nasce com perfil e material de móvel; fora do móvel, continua o padrão de instalação. */

describe('criarCorpoPadrao em móvel', () => {
  it('varredura de móvel: perfil retangular, papel perfil e material de madeira (não tubo cinza)', () => {
    const corpo = criarCorpoPadrao('varredura', 'v', { movel: true });
    const forma = corpo.forma;
    expect(forma.tipo).toBe('varredura');
    expect(corpo.papel).toBe('perfil');
    expect(corpo.material).toBe('comp_carvalho');
    if (forma.tipo === 'varredura') expect(forma.perfil).toEqual({ tipo: 'retangulo', largura: '40', altura: '40' });
  });

  it('varredura fora de móvel continua Ø50, papel tubo e sem material', () => {
    const corpo = criarCorpoPadrao('varredura', 'v');
    const forma = corpo.forma;
    expect(corpo.papel).toBe('tubo');
    expect(corpo.material).toBeUndefined();
    if (forma.tipo === 'varredura') expect(forma.perfil).toEqual({ tipo: 'circulo', diametro: '50' });
  });

  it('varredura mesclada de móvel usa dois perfis retangulares e papel corpo', () => {
    const corpo = criarCorpoPadrao('varreduraMesclada', 'vm', { movel: true });
    expect(corpo.papel).toBe('corpo');
    expect(corpo.material).toBe('comp_carvalho');
    if (corpo.forma.tipo === 'varreduraMesclada') {
      expect(corpo.forma.perfilA).toEqual({ tipo: 'retangulo', largura: '80', altura: '40' });
      expect(corpo.forma.perfilB).toEqual({ tipo: 'retangulo', largura: '40', altura: '40' });
    }
  });

  it('todas as formas de móvel entram numa família de marcenaria com material', () => {
    const f: Familia = clone(FAMILIA_ARMARIO);
    for (const tipo of ['extrusao', 'revolucao', 'varredura', 'varreduraMesclada', 'transicao', 'malha'] as const) {
      const corpo = criarCorpoPadrao(tipo, `c_${tipo}`, { movel: true });
      expect(corpo.material, tipo).toBe('comp_carvalho');
      expect(adicionarCorpo(f, corpo), tipo).toBeNull();
    }
  });
});
