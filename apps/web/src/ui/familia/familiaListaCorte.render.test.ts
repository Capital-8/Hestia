import { listaDePecas } from '@hestia/engine';
import { FAMILIA_ARMARIO } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { FamiliaListaCorte } from './FamiliaListaCorte.tsx';
import { FamiliaListaCortePainel } from './FamiliaListaCortePainel.tsx';
import { pecasEfetivas } from './familiaLista.ts';
import { resolucaoCorrente, useFamilia } from './familiaStore.ts';

beforeEach(() => {
  useFamilia.getState().novaFamilia(structuredClone(FAMILIA_ARMARIO));
  useFamilia.getState().set({ dialogo: null, cavilhas: false });
});

function dados() {
  const linhas = listaDePecas(pecasEfetivas(resolucaoCorrente().pecas, false));
  return { linhas, catalogo: useFamilia.getState().catalogo };
}

describe('Lista de corte (painel)', () => {
  it('mostra a tabela agrupada por chapa, com quantidade, medidas e os botões de CSV e plano', () => {
    const { linhas, catalogo } = dados();
    const html = renderToStaticMarkup(createElement(FamiliaListaCortePainel, { linhas, catalogo, nomeBase: 'armario', aoVerPlano: () => undefined }));
    expect(html).toContain('Lateral esquerda');
    expect(html).toContain('fam-plano-grupo');
    expect(html).toContain('Copiar CSV');
    expect(html).toContain('Baixar CSV');
    expect(html).toContain('Plano de chapa');
    expect(html).toContain('11 peça(s)');
  });

  it('sem o gancho do plano o botão não aparece; sem peças mostra o aviso', () => {
    const { catalogo } = dados();
    const html = renderToStaticMarkup(createElement(FamiliaListaCortePainel, { linhas: [], catalogo, nomeBase: 'x' }));
    expect(html).not.toContain('Plano de chapa');
    expect(html).toContain('Nenhuma peça para cortar.');
  });
});

describe('Plano de chapa (aba)', () => {
  it('mostra totais, medidas editáveis da chapa, atalhos de tamanho, exportação e o desenho de cada chapa', () => {
    const { linhas, catalogo } = dados();
    const html = renderToStaticMarkup(createElement(FamiliaListaCorte, { linhas, catalogo, nomeBase: 'armario' }));
    expect(html).toContain('Aproveitamento');
    expect(html).toContain('<svg');
    expect(html).toContain('Largura (mm)');
    expect(html).toContain('Refilo (mm)');
    expect(html).toContain('Serra (mm)');
    expect(html).toContain('Respeitar o veio');
    expect(html).toContain('MDF 2750 × 1850');
    expect(html).toContain('Compensado 2440 × 1220');
    expect(html).toContain('Baixar plano (SVG)');
    expect(html).toContain('Baixar plano (CSV)');
    expect(html).toContain('Baixar SVG');
  });

  it('a serra começa em 4 mm', () => {
    const { linhas, catalogo } = dados();
    const html = renderToStaticMarkup(createElement(FamiliaListaCorte, { linhas, catalogo }));
    expect(html).toMatch(/aria-label="[^"]*Serra \(mm\)"[^>]*value="4"|value="4"[^>]*aria-label="[^"]*Serra \(mm\)"/);
  });
});
