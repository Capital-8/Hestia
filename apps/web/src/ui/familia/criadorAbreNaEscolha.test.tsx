import { createRequire } from 'node:module';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { FamilyEditor } from './FamilyEditor.tsx';
import { criarFamiliaCaixaria } from '@hestia/model';
import { useFamilia } from './familiaStore.ts';

/*
 * Ao abrir o criador a tela é SEMPRE a escolha do tipo ("O que você quer criar?"): nenhum móvel carregado atrás dela e
 * nenhum "último móvel" aberto sozinho. Só depois de escolher um tipo (ou abrir/continuar de propósito) o editor aparece.
 */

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
afterEach(() => { useFamilia.getState().ocultar(); });

describe('o criador abre na escolha do tipo', () => {
  it('abrir() liga a escolha do tipo e o diálogo "novo"', () => {
    useFamilia.getState().abrir();
    const s = useFamilia.getState();
    expect([s.aberta, s.escolhendoTipo, s.dialogo]).toEqual([true, true, 'novo']);
  });

  it('só a escolha aparece: sem faixa, sem 3D e sem painel do móvel carregado antes', () => {
    useFamilia.getState().abrir();
    const html = renderToStaticMarkup(createElement(FamilyEditor));
    expect(html).toContain('data-testid="fam-escolha-tipo"');
    expect(html).toContain('Começar por tipo');
    for (const grupo of ['Marcenaria', 'Estofados', 'Cama e quarto', 'Assentos', 'Mesas']) expect(html).toContain(grupo);
    expect(html).not.toContain('fam-camadas');
    expect(html).not.toContain('fam-canvas');
    expect(html).not.toContain('fam-dock');
  });

  it('mesmo com um móvel anterior na memória, reabrir volta à escolha', () => {
    const s = useFamilia.getState();
    s.novaFamilia(criarFamiliaCaixaria({ nome: 'Anterior', id: 'fam_anterior' }));
    expect(useFamilia.getState().escolhendoTipo).toBe(false);
    s.ocultar();
    s.abrir();
    expect(useFamilia.getState().escolhendoTipo).toBe(true);
    expect(renderToStaticMarkup(createElement(FamilyEditor))).not.toContain('fam-canvas');
  });

  it('abrir um móvel (novaFamilia) sai da escolha e mostra o editor', () => {
    useFamilia.getState().abrir();
    useFamilia.getState().novaFamilia(criarFamiliaCaixaria({ nome: 'Novo', id: 'fam_novo_x' }));
    const s = useFamilia.getState();
    expect(s.escolhendoTipo).toBe(false);
    s.set({ dialogo: null });
    expect(renderToStaticMarkup(createElement(FamilyEditor))).toContain('fam-camadas');
  });

  it('o ✕ da escolha volta ao projeto (ocultar) em vez de cair num móvel qualquer', () => {
    useFamilia.getState().abrir();
    useFamilia.getState().ocultar();
    const s = useFamilia.getState();
    expect([s.aberta, s.escolhendoTipo, s.dialogo]).toEqual([false, false, null]);
  });
});
