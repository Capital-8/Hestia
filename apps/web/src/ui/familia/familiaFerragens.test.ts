import { CATALOGO_PADRAO } from '@hestia/model';
import { describe, expect, it } from 'vitest';
import { itensDaGrade, resumoDaGrade, tituloDoBotao } from './familiaFerragens.ts';

/*
 * Grade de ferragens por imagem (E10) — Helpers puros, valores literais.
 */

describe('itensDaGrade', () => {
  it('puxadores do catálogo padrão, na ordem, sem os itens de outras famílias', () => {
    expect(itensDaGrade(CATALOGO_PADRAO, 'puxador').map((f) => f.id)).toEqual([
      'pux_barra_160', 'pux_barra_320', 'pux_cava_perfil', 'pux_botao_30', 'pux_embutido_120', 'pux_nenhum',
    ]);
    expect(itensDaGrade(CATALOGO_PADRAO, 'dobradica').map((f) => f.id)).toHaveLength(6);
    expect(itensDaGrade(CATALOGO_PADRAO, 'corredica')).toHaveLength(4);
  });

  it('valor escolhido fora do catálogo entra no fim da lista (a seleção não some)', () => {
    const ids = itensDaGrade(CATALOGO_PADRAO, 'puxador', 'pux_fabricante').map((f) => f.id);
    expect(ids.at(-1)).toBe('pux_fabricante');
    expect(ids).toHaveLength(7);
  });

  it('valor que já está na lista não duplica; vazio não entra', () => {
    expect(itensDaGrade(CATALOGO_PADRAO, 'puxador', 'pux_botao_30')).toHaveLength(6);
    expect(itensDaGrade(CATALOGO_PADRAO, 'puxador', '')).toHaveLength(6);
    expect(itensDaGrade({ chapas: [], fitas: [], ferragens: [] }, 'puxador')).toEqual([]);
  });
});

describe('rótulos da grade', () => {
  it('resumoDaGrade: a linha de medidas do item', () => {
    const barra = itensDaGrade(CATALOGO_PADRAO, 'puxador')[0]!;
    expect(resumoDaGrade(barra)).toBe('160 mm · seção 10 mm · furos 128 mm · saliência 32 mm');
    expect(resumoDaGrade(itensDaGrade(CATALOGO_PADRAO, 'puxador').at(-1)!)).toBe(null);
  });

  it('tituloDoBotao: nome + medidas (dados do catálogo)', () => {
    const barra = itensDaGrade(CATALOGO_PADRAO, 'puxador')[0]!;
    expect(tituloDoBotao(barra)).toBe('Puxador barra 160 mm — 160 mm · seção 10 mm · furos 128 mm · saliência 32 mm');
    expect(tituloDoBotao({ id: 'pe', nome: 'Pé regulável', unidade: 'un' })).toBe('Pé regulável');
  });
});
