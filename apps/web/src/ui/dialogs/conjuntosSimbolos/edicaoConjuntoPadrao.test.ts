import { describe, expect, it } from 'vitest';
import {
  CONJUNTO_PADRAO_ID,
  comPrimitivo,
  conjuntoPadraoDoPrograma,
  exportarConjuntoSimbolos,
  importarConjuntoSimbolos,
} from '@hestia/model';
import {
  chavesDeDesenhoDaFamilia,
  comAncoraDoDesenho,
  comPontoDoPreenchimento,
  copiarConjunto,
  varianteDaChave,
} from './edicaoConjunto.ts';

describe('conjunto padrão do programa no painel: duplicar, editar, exportar e importar', () => {
  it('duplicar o padrão traz todos os desenhos do programa para edição, sem compartilhar objetos', () => {
    const padrao = conjuntoPadraoDoPrograma();
    const copia = copiarConjunto(padrao, 'minha_copia', 'Minha cópia');
    expect(copia.origem).toBe('escritorio');
    expect(copia.id).toBe('minha_copia');
    expect(copia.escala).toBe('papel');
    // 71 símbolos elétricos (58 + 13 das placas, tomadas e interruptores reais, incluindo duplo e triplo) + 6 do
    // preventivo (extintores, hidrantes, avisador, bloco de emergência) em tamanho de papel.
    expect(Object.keys(copia.desenhos)).toHaveLength(77);
    for (const chave of Object.keys(padrao.desenhos)) expect(copia.desenhos[chave], chave).toEqual(padrao.desenhos[chave]);
    expect(copia.desenhos.fam_refletor).not.toBe(padrao.desenhos.fam_refletor);
    expect(copia.desenhos['fam_tomada_2p_t#media']).toEqual(padrao.desenhos['fam_tomada_2p_t#media']);
  });

  it('mostra a base e as variantes da família, inclusive quando só há variantes', () => {
    const padrao = conjuntoPadraoDoPrograma();
    expect(chavesDeDesenhoDaFamilia(padrao, 'fam_tomada_2p_t')).toEqual([
      'fam_tomada_2p_t#baixa', 'fam_tomada_2p_t#media', 'fam_tomada_2p_t#alta',
    ]);
    expect(varianteDaChave('fam_tomada_2p_t#media')).toBe('media');
    expect(varianteDaChave('fam_interruptor_simples')).toBeUndefined();
    const comBase = copiarConjunto(padrao, 'c', 'C');
    comBase.desenhos.fam_interruptor_simples = comBase.desenhos.fam_interruptor_simples!;
    comBase.desenhos['fam_interruptor_simples#a'] = { ...comBase.desenhos.fam_interruptor_simples!, id: 'desenvolvido' };
    expect(chavesDeDesenhoDaFamilia(comBase, 'fam_interruptor_simples')).toEqual([
      'fam_interruptor_simples', 'fam_interruptor_simples#a', 'fam_interruptor_simples#duplo', 'fam_interruptor_simples#triplo',
    ]);
  });

  it('preserva âncora e preenchimento ao editar, removendo a âncora sem tocar nos primitivos', () => {
    const copia = copiarConjunto(conjuntoPadraoDoPrograma(), 'c', 'C');
    const quadro = copia.desenhos.fam_quadro_distribuicao_eletrico!;
    expect(quadro.ancora).toBe('fundo-centro');
    const preenchimentos = quadro.primitivos.filter((p) => p.tipo === 'preenchimento');
    expect(preenchimentos.length).toBeGreaterThan(0);
    const semAncora = comAncoraDoDesenho(quadro, undefined);
    expect('ancora' in semAncora).toBe(false);
    expect(semAncora.primitivos).toEqual(quadro.primitivos);
    const comCentro = comAncoraDoDesenho(semAncora, 'centro');
    expect(comCentro.ancora).toBe('centro');
    expect(comCentro.primitivos).toEqual(quadro.primitivos);

    const refletor = copia.desenhos.fam_refletor!;
    const anel = refletor.primitivos.find((p) => p.tipo === 'preenchimento')!;
    if (anel.tipo !== 'preenchimento') throw new Error('esperava preenchimento');
    const movido = comPontoDoPreenchimento(anel, 0, [3, 1]);
    expect(movido).toMatchObject({ tipo: 'preenchimento' });
    if (movido.tipo === 'preenchimento') {
      expect(movido.pontos[0]).toEqual([3, 1]);
      expect(anel.pontos[0]).toEqual([2.5, 0]);
      expect(movido.pontos).toHaveLength(anel.pontos.length);
    }
    // Trocar outro primitivo mantém a âncora e o restante do desenho.
    const alterado = comPrimitivo(refletor, 0, { tipo: 'linha', de: [0, 0], ate: [1, 0] });
    expect(alterado.ancora).toBe(refletor.ancora);
    expect(alterado.primitivos.slice(1)).toEqual(refletor.primitivos.slice(1));
  });

  it('exporta o padrão do programa e importa de volta preservando variantes, âncoras e preenchimentos', () => {
    const padrao = conjuntoPadraoDoPrograma();
    const texto = exportarConjuntoSimbolos(padrao);
    const lido = importarConjuntoSimbolos(texto);
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.conjunto.origem).toBe('escritorio');
    expect(lido.conjunto.id).not.toBe(CONJUNTO_PADRAO_ID);
    expect(lido.conjunto.escala).toBe('papel');
    expect(Object.keys(lido.conjunto.desenhos)).toHaveLength(77);
    for (const chave of Object.keys(padrao.desenhos)) expect(lido.conjunto.desenhos[chave], chave).toEqual(padrao.desenhos[chave]);
    expect(lido.conjunto.desenhos['fam_tomada_2p_t#baixa']).toEqual(padrao.desenhos['fam_tomada_2p_t#baixa']);
    expect(lido.conjunto.desenhos.fam_refletor!.ancora).toBe('centro');
    const anel = lido.conjunto.desenhos.fam_refletor!.primitivos.find((p) => p.tipo === 'preenchimento');
    expect(anel?.tipo).toBe('preenchimento');
    if (anel?.tipo === 'preenchimento') expect(anel.pontos).toHaveLength(58);
  });
});
