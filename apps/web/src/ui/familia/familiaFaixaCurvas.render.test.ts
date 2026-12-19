import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FAMILIA_ARMARIO, type CategoriaFamilia } from '@hestia/model';
import { FamiliaFaixa } from './FamiliaFaixa.tsx';
import { useFamilia } from './familiaStore.ts';

/* 0.2.9: grupo "Formas" na faixa do editor; Caixa/Interior/Fachada só em marcenaria. */

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});
const reactReal = createRequire(import.meta.url)('react') as typeof React;
const original = reactReal.useSyncExternalStore;
beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => original(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});
afterAll(() => { reactReal.useSyncExternalStore = original; });

const montar = (categoria: CategoriaFamilia, nivel: 'basico' | 'avancado' = 'basico'): string => {
  useFamilia.getState().novaFamilia({ ...structuredClone(FAMILIA_ARMARIO), categoria });
  useFamilia.getState().set({ nivel });
  useFamilia.getState().ocultar();
  return renderToStaticMarkup(createElement(FamiliaFaixa));
};

beforeEach(() => useFamilia.getState().ocultar());

describe('faixa do editor de móveis', () => {
  it('no Avançado mostra o grupo Formas com os cinco botões, fora do botão Sistemas (no Básico fica oculto)', () => {
    expect(montar('marcenaria')).not.toContain('fam-ferrs-grupo');
    const html = montar('marcenaria', 'avancado');
    expect(html).toContain('fam-ferrs-grupo');
    expect(html).toContain('Formas');
    for (const rotulo of ['Extrusão', 'Revolução', 'Varredura', 'Transição', 'Malha importada']) expect(html).toContain(`aria-label="${rotulo}"`);
  });

  it('marcenaria mantém as cinco abas de caixaria na faixa', () => {
    const html = montar('marcenaria');
    for (const aba of ['Caixa', 'Interior', 'Fachada', 'Acabamento', 'Montagem']) expect(html).toContain(`<span>${aba}</span>`);
  });
});
