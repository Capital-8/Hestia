import { describe, expect, it } from 'vitest';
import { CATALOGO_PADRAO, validarCatalogo, type FerragemCatalogo } from './catalogo.ts';
import {
  CORREDICA_PADRAO,
  DOBRADICA_PADRAO,
  FERRAGENS_MOVEIS,
  PUXADOR_DISTANCIA_PADRAO,
  PUXADOR_PADRAO,
  ferragemEhDaFamilia,
  ferragemMovelPorId,
  geometriaPuxador,
  itemDobradicaEfetivo,
  itensDaFamiliaFerragem,
  miniaturaFerragem,
  nomeDaFerragem,
  puxadorEhNenhum,
  resumoFerragem,
  ferragensDaGaveta,
  ferragensDaPorta,
  motivoDistanciaPuxador,
  motivoIdFerragem,
  motivoSentidoPuxador,
} from './ferragensMoveis.ts';

/*
 * Catálogo de ferragens de móveis (E10). Valores LITERAIS escritos à mão: nada é derivado do próprio código.
 */

describe('catálogo FERRAGENS_MOVEIS', () => {
  it('tem 16 itens: 6 puxadores, 6 dobradiças e 4 corrediças', () => {
    expect(FERRAGENS_MOVEIS).toHaveLength(16);
    expect(FERRAGENS_MOVEIS.filter((f) => f.familia === 'puxador')).toHaveLength(6);
    expect(FERRAGENS_MOVEIS.filter((f) => f.familia === 'dobradica')).toHaveLength(6);
    expect(FERRAGENS_MOVEIS.filter((f) => f.familia === 'corredica')).toHaveLength(4);
  });

  it('os itens do catálogo padrão entram com medidas ilustrativas', () => {
    expect(ferragemMovelPorId('pux_barra_160')).toEqual({
      id: 'pux_barra_160', nome: 'Puxador barra 160 mm', unidade: 'un', custo: 12,
      familia: 'puxador', tipo: 'barra', comprimento: 160, secao: 10, furos: 128, saliencia: 32, ilustrativo: true,
    });
    expect(CATALOGO_PADRAO.ferragens.find((f) => f.id === 'pux_barra_160')).toEqual(ferragemMovelPorId('pux_barra_160'));
    for (const it of FERRAGENS_MOVEIS) expect(it.ilustrativo, it.id).toBe(true);
    expect(validarCatalogo(CATALOGO_PADRAO)).toEqual([]);
  });

  it('corrediças vêm em par e dobradiças em unidade', () => {
    expect(FERRAGENS_MOVEIS.filter((f) => f.familia === 'corredica').every((f) => f.unidade === 'par')).toBe(true);
    expect(FERRAGENS_MOVEIS.filter((f) => f.familia === 'dobradica').every((f) => f.unidade === 'un')).toBe(true);
  });

  it('itensDaFamiliaFerragem: filtra por família; sem o campo, pelo prefixo do id', () => {
    const c = structuredClone(CATALOGO_PADRAO);
    const puxadores = itensDaFamiliaFerragem(c, 'puxador');
    expect(puxadores.map((f) => f.id)).toEqual(['pux_barra_160', 'pux_barra_320', 'pux_cava_perfil', 'pux_botao_30', 'pux_embutido_120', 'pux_nenhum']);
    expect(itensDaFamiliaFerragem(c, 'dobradica').map((f) => f.id)).toContain('dob_supercurva_amort');
    expect(itensDaFamiliaFerragem(c, 'corredica')).toHaveLength(4);
    const semCampo: FerragemCatalogo = { id: 'pux_legado', nome: 'Puxador legado', unidade: 'un' };
    expect(ferragemEhDaFamilia(semCampo, 'puxador')).toBe(true);
    expect(ferragemEhDaFamilia(semCampo, 'corredica')).toBe(false);
    expect(ferragemEhDaFamilia({ id: 'puxador', nome: 'Puxador 128 mm', unidade: 'un' }, 'puxador')).toBe(false);
  });
});

describe('resumo e geometria', () => {
  it('resumoFerragem: só os campos que o item tem, na ordem', () => {
    expect(resumoFerragem(ferragemMovelPorId('pux_barra_160')!)).toBe('160 mm · seção 10 mm · furos 128 mm · saliência 32 mm');
    expect(resumoFerragem(ferragemMovelPorId('cor_oculta_amort_450')!)).toBe('450 mm · seção 13 mm · saliência 20 mm · com amortecedor');
    expect(resumoFerragem(ferragemMovelPorId('pux_nenhum')!)).toBe(null);
    expect(resumoFerragem({})).toBe(null);
  });

  it('geometriaPuxador: item do catálogo; id desconhecido cai no padrão do tipo pelo nome', () => {
    expect(geometriaPuxador('pux_barra_320')).toEqual({ tipo: 'barra', comprimento: 320, secao: 10, saliencia: 32 });
    expect(geometriaPuxador('pux_nenhum')).toEqual({ tipo: 'nenhum', comprimento: 0, secao: 0, saliencia: 0 });
    expect(geometriaPuxador('pux_botao_personalizado')).toEqual({ tipo: 'botao', comprimento: 30, secao: 30, saliencia: 28 });
    expect(geometriaPuxador('fabricante_qualquer')).toEqual({ tipo: 'barra', comprimento: 160, secao: 10, saliencia: 32 });
  });

  it('puxadorEhNenhum só para o item sem puxador', () => {
    expect(puxadorEhNenhum('pux_nenhum')).toBe(true);
    expect(puxadorEhNenhum('pux_barra_160')).toBe(false);
    expect(puxadorEhNenhum('outro_nenhum_marcado')).toBe(false);
  });
});

describe('escolha efetiva (porta, gaveta, dobradiça)', () => {
  it('sem nenhuma escolha: os padrões embutidos', () => {
    expect(ferragensDaPorta(undefined, undefined)).toEqual({
      puxador: PUXADOR_PADRAO, dobradica: DOBRADICA_PADRAO, sentido: 'vertical', distancia: PUXADOR_DISTANCIA_PADRAO,
    });
    expect(ferragensDaGaveta(undefined, undefined)).toEqual({
      puxador: PUXADOR_PADRAO, corredica: CORREDICA_PADRAO, sentido: 'horizontal', distancia: PUXADOR_DISTANCIA_PADRAO,
    });
  });

  it('padrão do móvel vale quando a frente não escolhe', () => {
    const padrao = { puxadorPorta: 'pux_botao_30', puxadorGaveta: 'pux_embutido_120', dobradica: 'dob_curva_amort', corredica: 'cor_oculta_450', puxadorSentidoGaveta: 'vertical' as const, puxadorDistancia: 40 };
    expect(ferragensDaPorta(undefined, padrao)).toEqual({ puxador: 'pux_botao_30', dobradica: 'dob_curva_amort', sentido: 'vertical', distancia: 40 });
    expect(ferragensDaGaveta(undefined, padrao)).toEqual({ puxador: 'pux_embutido_120', corredica: 'cor_oculta_450', sentido: 'vertical', distancia: 40 });
  });

  it('a escolha da frente vence o padrão do móvel', () => {
    const ef = ferragensDaPorta({ puxador: 'pux_cava_perfil', puxadorSentido: 'horizontal', puxadorDistancia: 90 }, { puxadorPorta: 'pux_botao_30', puxadorDistancia: 40 });
    expect(ef).toEqual({ puxador: 'pux_cava_perfil', dobradica: 'dob_reta', sentido: 'horizontal', distancia: 90 });
  });

  it('distância inválida (negativa, NaN, fora de 0 a 400) cai no padrão', () => {
    expect(ferragensDaPorta({ puxadorDistancia: -5 }, undefined).distancia).toBe(60);
    expect(ferragensDaPorta({ puxadorDistancia: Number.NaN }, undefined).distancia).toBe(60);
    expect(ferragensDaPorta({ puxadorDistancia: 500 }, undefined).distancia).toBe(60);
    expect(ferragensDaPorta({ puxadorDistancia: 0 }, undefined).distancia).toBe(0);
  });

  it('itemDobradicaEfetivo troca o tipo pela vizinhança e mantém o amortecedor', () => {
    expect(itemDobradicaEfetivo('reta', 'dob_reta')).toBe('dob_reta');
    expect(itemDobradicaEfetivo('curva', 'dob_reta')).toBe('dob_curva');
    expect(itemDobradicaEfetivo('supercurva', 'dob_curva_amort')).toBe('dob_supercurva_amort');
    expect(itemDobradicaEfetivo('curva', 'dob_reta_amort')).toBe('dob_curva_amort');
    expect(itemDobradicaEfetivo('reta', 'fabricante_x')).toBe('fabricante_x');
  });

  it('nomeDaFerragem: nome do item; id desconhecido devolve o próprio id', () => {
    expect(nomeDaFerragem('pux_botao_30')).toBe('Puxador botão 30 mm');
    expect(nomeDaFerragem('puxestranho')).toBe('puxestranho');
  });
});

describe('validação dos campos de escolha', () => {
  it('motivoIdFerragem: ausente passa; id minúsculo com _ passa; resto recusa', () => {
    expect(motivoIdFerragem(undefined, 'puxador')).toBe(null);
    expect(motivoIdFerragem('pux_barra_160', 'puxador')).toBe(null);
    expect(motivoIdFerragem('Pux_Barra', 'puxador')).toBe('puxador inválido');
    expect(motivoIdFerragem('', 'puxador')).toBe('puxador inválido');
    expect(motivoIdFerragem(7, 'puxador')).toBe('puxador inválido');
  });

  it('motivoSentidoPuxador e motivoDistanciaPuxador', () => {
    expect(motivoSentidoPuxador(undefined)).toBe(null);
    expect(motivoSentidoPuxador('horizontal')).toBe(null);
    expect(motivoSentidoPuxador('diagonal')).toBe('sentido do puxador inválido');
    expect(motivoDistanciaPuxador(undefined)).toBe(null);
    expect(motivoDistanciaPuxador(60)).toBe(null);
    expect(motivoDistanciaPuxador(401)).toBe('distância do puxador de 0 a 400 mm');
    expect(motivoDistanciaPuxador(Number.NaN)).toBe('distância do puxador de 0 a 400 mm');
  });
});

describe('miniatura SVG', () => {
  const svg = (id: string): string => miniaturaFerragem(ferragemMovelPorId(id)!);

  it('todo item tem SVG fechado, com família e tipo marcados, e é determinístico', () => {
    for (const it of FERRAGENS_MOVEIS) {
      const s = miniaturaFerragem(it);
      expect(s.startsWith('<svg'), it.id).toBe(true);
      expect(s.endsWith('</svg>'), it.id).toBe(true);
      expect(s, it.id).toContain(`data-tipo="${it.tipo}"`);
      expect(s, it.id).toContain(`data-familia="${it.familia}"`);
      expect(miniaturaFerragem(it), it.id).toBe(s);
    }
  });

  it('cada tipo tem o traço próprio', () => {
    expect(svg('pux_barra_160')).toContain('<rect x="10" y="16" width="44" height="8" rx="4"/>');
    expect(svg('pux_botao_30')).toContain('<circle cx="32" cy="20" r="10"/>');
    expect(svg('pux_cava_perfil')).toContain('<rect x="16" y="8" width="32" height="8" rx="3"/>');
    expect(svg('pux_embutido_120')).toContain('<rect x="18" y="20" width="28" height="10" rx="5"/>');
    expect(svg('pux_nenhum')).toContain('stroke-dasharray="5 4"');
    expect(svg('cor_telescopica_450')).toContain('<rect x="20" y="23" width="24" height="2"/>');
    expect(svg('cor_oculta_450')).toContain('<circle cx="16" cy="20" r="4"/>');
  });

  it('amortecedor aparece só nos itens com amortecedor', () => {
    expect(svg('dob_reta_amort')).toContain('data-familia="dobradica"');
    expect(svg('dob_reta_amort')).toContain('<circle cx="54" cy="10" r="5"/>');
    expect(svg('dob_reta')).not.toContain('cx="54"');
    expect(svg('cor_telescopica_amort_450')).toContain('cx="54"');
  });

  it('tipos de dobradiça se desenham diferentes (a dobra sobe com a curvatura)', () => {
    expect(svg('dob_reta')).not.toBe(svg('dob_curva'));
    expect(svg('dob_curva')).not.toBe(svg('dob_supercurva'));
  });

  it('item sem família nem tipo: desenho por prefixo do id; nada: traço genérico', () => {
    expect(miniaturaFerragem({ id: 'dob_legada', nome: 'Dobradiça', unidade: 'un' })).toContain('data-tipo="reta"');
    expect(miniaturaFerragem({ id: 'cor_legada', nome: 'Corrediça', unidade: 'par' })).toContain('data-tipo="telescopica"');
    expect(miniaturaFerragem({ id: 'pux_botao_legado', nome: 'Botão', unidade: 'un' })).toContain('data-tipo="botao"');
    expect(miniaturaFerragem({ id: 'pe', nome: 'Pé', unidade: 'un' })).toContain('data-tipo="barra"');
    expect(miniaturaFerragem({ id: 'x', nome: 'X', unidade: 'un' })).toContain('data-tipo=""');
  });
});
