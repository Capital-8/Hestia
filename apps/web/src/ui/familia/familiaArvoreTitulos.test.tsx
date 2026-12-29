import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import type React from 'react';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { GERADORES_MOVEIS, type Familia } from '@hestia/model';
import { useI18n } from '../../editor/i18n.ts';
import { NavegadorFamilia, tituloDaPeca } from './FamiliaPaineis.tsx';
import { ICONE_FORMA } from './familiaCorpo.ts';
import { useFamilia } from './familiaStore.ts';

/*
 * Árvore do editor de móveis: nomes longos têm o texto completo no title, o ícone de alerta explica o motivo no title
 * (e os pés palito de revolução não usam mais o ícone de telhado, que parecia um triângulo de alerta).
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

const sofa = (): Familia => structuredClone(GERADORES_MOVEIS.find((f) => f.id === 'fam_gerador_sofa')!);

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useFamilia.getState().novaFamilia(sofa());
});

describe('títulos da árvore do editor de móveis', () => {
  it('o título da peça junta o nome completo, a dica e o motivo do erro', () => {
    expect(tituloDaPeca('Peça muito comprida', 'Clique para selecionar', [])).toBe('Peça muito comprida\nClique para selecionar');
    expect(tituloDaPeca('Peça muito comprida', 'Clique para selecionar', ['dimensão ≤ 0'])).toBe('Peça muito comprida\nClique para selecionar\n— dimensão ≤ 0');
  });

  it('nome longo aparece no title e o alerta mostra o motivo no title', () => {
    const f = sofa();
    f.pecas = f.pecas.map((p) => (p.id === 'pe1Estr' ? { ...p, nome: 'Pé frontal esquerdo com um nome muito comprido para caber na coluna', espessura: '-1' } : p));
    useFamilia.getState().novaFamilia(f);
    const html = renderToStaticMarkup(createElement(NavegadorFamilia));
    expect(html).toContain('title="Pé frontal esquerdo com um nome muito comprido para caber na coluna"');
    expect(html).toContain('aria-label="dimensão ≤ 0');
    expect(html).toContain('title="dimensão ≤ 0');
    expect(html).toContain('class="fam-peca-nome"');
  });

  it('os pés palito (revolução) usam ícone de revolução, não o telhado que parecia alerta, e têm título completo', () => {
    expect(ICONE_FORMA.revolucao).toBe('rotate');
    // O termo técnico da forma (Revolução) fica no Avançado; o Básico esconde esse rótulo (D10).
    useFamilia.getState().set({ nivel: 'avancado' });
    const html = renderToStaticMarkup(createElement(NavegadorFamilia));
    expect(html).toContain('title="Pé palito 1 · Revolução"');
    expect(html).toContain('class="fam-corpo-nome" title="Pé palito 1"');
  });

  it('o css da árvore corta nomes longos com reticências mantendo o olho e o contador sem encolher', () => {
    const css = readFileSync(join(__dirname, 'familia.css'), 'utf8');
    expect(css).toMatch(/\.fam-peca-nome\s*\{[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis/);
    expect(css).toMatch(/\.fam-mut\s*\{[^}]*flex:\s*none/);
    expect(css).toMatch(/\.fam-err\s*\{[^}]*flex:\s*none/);
    const corpo = readFileSync(join(__dirname, 'familiaCorpo.css'), 'utf8');
    expect(corpo).toMatch(/\.fam-corpo-li \.fam-corpo-nome\s*\{[^}]*overflow:\s*hidden[^}]*text-overflow:\s*ellipsis/);
  });
});
