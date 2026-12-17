import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyProject } from '@hestia/model';
import { useUi } from '../editor/state.ts';
import { TuboProperties } from './TuboProperties.tsx';

/*
 * Ficha M31: no painel do Tubo a família, a mudança de cota e o alinhamento da excêntrica ficam recolhidos em "Mais opções",
 * com o aberto/fechado lembrado no navegador. O Eletroduto não tem "Mais opções": a família e a mudança de cota seguem à vista.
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

const CHAVE = 'hestia.secao.tubo.maisOpcoes';
const Painel = TuboProperties as ComponentType<{ eletrico?: boolean }>;
const html = (eletrico = false): string => renderToStaticMarkup(createElement(Painel, { eletrico }));
const escolher = (familiaId: string): void => useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: familiaId } }));

const memoria = new Map<string, string>();

beforeEach(() => {
  memoria.clear();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => memoria.get(k) ?? null,
    setItem: (k: string, v: string) => void memoria.set(k, v),
    removeItem: (k: string) => void memoria.delete(k),
  });
  escolher('fam_pvc_esgoto_tubo_corte');
});

afterEach(() => {
  vi.unstubAllGlobals();
  useUi.setState((s) => ({ options: { ...s.options, componentFamilyId: undefined } }));
});

describe('painel do Tubo: "Mais opções" recolhido', () => {
  it('começa recolhido: título com aria-expanded=false e nenhuma das três opções', () => {
    const h = html();
    expect(h).toContain('Mais opções');
    expect(h).toContain('aria-expanded="false"');
    expect(h).toContain('id="place-tubo-sistema"');
    expect(h).toContain('id="place-tubo-dn"');
    expect(h).not.toContain('id="place-tubo-familia"');
    expect(h).not.toContain('id="place-tubo-modocota"');
    expect(h).not.toContain('id="place-tubo-alinhamento"');
  });

  it('abre pelo estado lembrado e guarda Família, Mudança de cota e Alinhamento dentro', () => {
    memoria.set(CHAVE, '1');
    const h = html();
    expect(h).toContain('aria-expanded="true"');
    expect(h).toContain('id="place-tubo-familia"');
    expect(h).toContain('id="place-tubo-modocota"');
    expect(h).toContain('id="place-tubo-alinhamento"');
  });

  it('lembrado fechado continua recolhido', () => {
    memoria.set(CHAVE, '0');
    const h = html();
    expect(h).toContain('aria-expanded="false"');
    expect(h).not.toContain('id="place-tubo-familia"');
    expect(h).not.toContain('id="place-tubo-modocota"');
  });

  it('no Eletroduto não há "Mais opções": Família e Mudança de cota ficam à vista', () => {
    const h = html(true);
    expect(h).not.toContain('Mais opções');
    expect(h).toContain('id="place-tubo-familia"');
    expect(h).toContain('id="place-tubo-modocota"');
  });
});
