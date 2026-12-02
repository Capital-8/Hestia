import { afterEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyProject } from '@hestia/model';
import { definirAlinhamentoExcentrica } from '@hestia/engine';
import { useUi } from '../editor/state.ts';
import { TuboProperties } from './TuboProperties.tsx';

/*
 * Ficha B6b: o painel do Tubo ganha o seletor 'Alinhamento da excêntrica' (fundo ou topo) do TIPO usado. Aparece só no tipo com redução
 * excêntrica (esgoto da Krona), nunca no soldável (luva concêntrica) nem no Eletroduto.
 */

vi.mock('../editor/state.ts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../editor/state.ts')>();
  const useUi = Object.assign((sel: (s: unknown) => unknown) => sel(real.useUi.getState()), real.useUi);
  return { ...real, useUi };
});
vi.mock('../editor/controller.ts', () => {
  const projeto = createEmptyProject();
  return { useProject: () => projeto, editor: { project: projeto, store: { subscribe: () => () => {} } } };
});

const Painel = TuboProperties as ComponentType<{ eletrico?: boolean }>;
const html = (eletrico = false): string => renderToStaticMarkup(createElement(Painel, { eletrico }));
const escolher = (familiaId: string): void => useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: familiaId } }));

afterEach(() => { definirAlinhamentoExcentrica('fam_krona_esgoto_tubo_corte', 'fundo'); useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: undefined } })); });

describe('seletor de alinhamento da excêntrica no painel do Tubo', () => {
  it('esgoto da Krona: mostra o seletor com Fundo selecionado por padrão', () => {
    escolher('fam_krona_esgoto_tubo_corte');
    const h = html();
    expect(h).toContain('Alinhamento da excêntrica');
    expect(h).toContain('id="place-tubo-alinhamento"');
    expect(h).toMatch(/<option value="fundo" selected="">Fundo<\/option>/);
    expect(h).toContain('<option value="topo">Topo</option>');
  });

  it('com o tipo em topo, o seletor mostra Topo', () => {
    escolher('fam_krona_esgoto_tubo_corte');
    definirAlinhamentoExcentrica('fam_krona_esgoto_tubo_corte', 'topo');
    expect(html()).toMatch(/<option value="topo" selected="">Topo<\/option>/);
  });

  it('soldável da Krona (luva de redução concêntrica): sem o seletor', () => {
    escolher('fam_krona_soldavel_tubo_corte');
    expect(html()).not.toContain('Alinhamento da excêntrica');
  });

  it('painel do Eletroduto: sem o seletor', () => {
    expect(html(true)).not.toContain('Alinhamento da excêntrica');
  });
});
