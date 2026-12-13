import { FAMILIA_ARMARIO, type CategoriaFamilia } from '@hestia/model';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import { FamiliaFaixa } from './FamiliaFaixa.tsx';
import { useFamilia } from './familiaStore.ts';

/* 0.2.9: grupo "Formas" na faixa do editor; Caixa/Interior/Fachada só em marcenaria. */

const montar = (categoria: CategoriaFamilia): string => {
  useFamilia.getState().novaFamilia({ ...structuredClone(FAMILIA_ARMARIO), categoria });
  useFamilia.getState().ocultar();
  return renderToStaticMarkup(createElement(FamiliaFaixa));
};

beforeEach(() => useFamilia.getState().ocultar());

describe('faixa do editor de móveis', () => {
  it('mostra o grupo Formas com os cinco botões, fora do botão Sistemas', () => {
    const html = montar('marcenaria');
    expect(html).toContain('fam-ferrs-grupo');
    expect(html).toContain('Formas');
    for (const rotulo of ['Extrusão', 'Revolução', 'Varredura', 'Transição', 'Malha importada']) expect(html).toContain(`aria-label="${rotulo}"`);
  });

  it('marcenaria mantém as cinco abas de caixaria na faixa', () => {
    const html = montar('marcenaria');
    for (const aba of ['Caixa', 'Interior', 'Fachada', 'Acabamento', 'Montagem']) expect(html).toContain(`<span>${aba}</span>`);
  });
});
