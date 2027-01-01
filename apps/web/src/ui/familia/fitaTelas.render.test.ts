import { listaDePecas, resumirLista } from '@hestia/engine';
import { FAMILIA_ARMARIO } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { FamiliaFabricacao } from './FamiliaFabricacao.tsx';
import { FamiliaListaTabela } from './FamiliaListaTabela.tsx';
import { pecasEfetivas } from './familiaLista.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

beforeEach(() => {
  useFamilia.getState().novaFamilia(structuredClone(FAMILIA_ARMARIO));
  useFamilia.getState().set({ dialogo: null, cavilhas: false, nivel: 'basico' });
});

describe('nomes dos lados e padrões de fita nas telas (0.2.9)', () => {
  it('o painel da lateral (Básico) usa Frente, Fundo, Em cima e Embaixo e oferece os padrões prontos', () => {
    const familia = useFamilia.getState().historico.atual;
    const peca = familia.pecas.find((p) => p.id === 'latE')!;
    const html = renderToStaticMarkup(createElement(FamiliaFabricacao, { peca }));
    expect(html).toContain('Frente');
    expect(html).toContain('Fundo');
    expect(html).toContain('Em cima');
    expect(html).toContain('Embaixo');
    expect(html).not.toContain('Dir.');
    expect(html).not.toContain('Esq.');
    expect(html).toContain('Aplicar nos 4 lados');
    expect(html).toContain('Só frente');
    expect(html).toContain('Frente, em cima e embaixo');
    expect(html).not.toContain('Norte');
    expect(html).not.toContain('Leste');
  });

  it('a lista de peças usa os mesmos nomes e mostra a fita em metros por material', () => {
    const resolucao = resolucaoCorrente();
    const linhas = listaDePecas(pecasEfetivas(resolucao.pecas, false));
    const resumo = resumirLista(linhas);
    const html = renderToStaticMarkup(createElement(FamiliaListaTabela, {
      linhas, resumo, ferragens: resolucao.ferragens, catalogo: useFamilia.getState().catalogo,
    }));
    expect(html).toContain('Frente');
    expect(html).toContain('Fundo');
    expect(html).toContain('Esq.');
    expect(html).toContain('Dir.');
    expect(html).toContain('Em cima');
    expect(html).toContain('Embaixo');
    expect(html).toContain('Fita por material');
    expect(html).toContain('PVC');
    expect(html).not.toContain('Fita C1');
  });
});
