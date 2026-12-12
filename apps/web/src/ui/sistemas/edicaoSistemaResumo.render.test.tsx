import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import type { ResumoSistema } from '@hestia/engine';
import { useI18n } from '../../editor/i18n.ts';
import { ResumoDoSistemaView } from './EdicaoSistemaPainel.tsx';

/* Resumo do "Concluir": contagens por tipo, pontas abertas e problemas, cada um com o botão "Ir para". */

const resumo: ResumoSistema = {
  sistemaId: 'sis_1',
  nome: 'Esgoto primário',
  dominio: 'esgoto',
  pecas: 3,
  conexoes: 2,
  porTipo: [
    { nome: 'Tubo de teste', classe: 'tubo', quantidade: 2 },
    { nome: 'Joelho 90', classe: 'peca', quantidade: 1 },
  ],
  pontasAbertas: 1,
  pontas: [{ codigo: 'ligacao_aberta', elementId: 't1', ligacaoId: 'a' }],
  problemas: [{ codigo: 'dn_incoerente', elementId: 't2', ligacaoId: 'b', valor: 50, limite: 75 }],
};

const html = (): string =>
  renderToStaticMarkup(createElement(ResumoDoSistemaView, { resumo, onIrPara: () => {}, onFechar: () => {} }));

beforeEach(() => useI18n.setState({ lang: 'pt' }));

describe('resumo do sistema em edição', () => {
  it('mostra o nome, as contagens e as peças por tipo', () => {
    const h = html();
    expect(h).toContain('Resumo do sistema: Esgoto primário');
    expect(h).toContain('3 peça(s)');
    expect(h).toContain('2 conexão(ões)');
    expect(h).toContain('Tubos: Tubo de teste');
    expect(h).toContain('Conexões: Joelho 90');
  });

  it('lista as pontas abertas e os problemas com "Ir para"', () => {
    const h = html();
    expect(h).toContain('Pontas abertas');
    expect(h).toContain('Problemas');
    expect((h.match(/>Ir para</g) ?? []).length).toBe(2);
  });

  it('sem problemas, avisa que a rede está limpa', () => {
    const h = renderToStaticMarkup(
      createElement(ResumoDoSistemaView, {
        resumo: { ...resumo, pontas: [], pontasAbertas: 0, problemas: [] },
        onIrPara: () => {},
        onFechar: () => {},
      }),
    );
    expect(h).toContain('Nenhum problema na rede.');
    expect(h).not.toContain('>Ir para<');
  });
});
