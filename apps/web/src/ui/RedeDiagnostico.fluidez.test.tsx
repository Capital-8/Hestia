import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createEmptyProject, FAMILIA_ARMARIO, type Component, type Familia, type Project } from '@hestia/model';

vi.mock('../editor/controller.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../editor/controller.ts')>();
  return { ...actual, useProject: () => actual.editor.store.project, useProjectVersion: () => 0 };
});
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

import { editor } from '../editor/controller.ts';
import { RedeDiagnostico } from './RedeDiagnostico.tsx';

const TOTAL = 4000;

function familia(id: string): Familia {
  return {
    ...structuredClone(FAMILIA_ARMARIO),
    id,
    nome: id,
    pecas: [],
    ferragens: [],
    conectores: [],
    planos: [],
    escolhas: [],
    tipos: [],
    tipoPadrao: undefined,
    corpos: [],
    parametros: [],
    ligacoes: [
      { id: 'ini', nome: 'ini', dominio: 'esgoto', secao: 'redonda', diametro: '50', posicao: ['0', '0', '0'], direcao: ['-1', '0', '0'], fluxo: 'entrada' },
      { id: 'fim', nome: 'fim', dominio: 'esgoto', secao: 'redonda', diametro: '50', posicao: ['1000', '0', '0'], direcao: ['1', '0', '0'], fluxo: 'saida' },
    ],
  };
}

function projetoGrande(): Project {
  const elements: Record<string, Component> = {};
  for (let i = 0; i < TOTAL; i++) {
    const id = `c${i}`;
    elements[id] = { id, kind: 'component', familyId: 't', typeId: null, levelId: 'lv_0', order: i, x: i * 2, y: 0, z: 0, rotation: 0, mirrored: false, mark: '' };
  }
  return { ...createEmptyProject('Rede grande'), componentFamilies: { t: familia('t') }, elements };
}

describe('fluidez do painel Verificar rede em projeto grande (4.000 componentes)', () => {
  it('virtualiza a lista longa de avisos e reaproveita o cache do diagnóstico', () => {
    editor.store.load(projetoGrande());

    const t0 = performance.now();
    const html = renderToStaticMarkup(createElement(RedeDiagnostico));
    const msPrimeira = performance.now() - t0;

    const itens = (html.match(/class="issues-item"/g) ?? []).length;
    expect(itens).toBeGreaterThan(0);
    expect(itens).toBeLessThan(60);
    expect(html).toContain('rede-lista');
    expect(html).toContain('rede-corrigir-tudo');

    const t1 = performance.now();
    const html2 = renderToStaticMarkup(createElement(RedeDiagnostico));
    const msDepois = performance.now() - t1;
    expect((html2.match(/class="issues-item"/g) ?? []).length).toBe(itens);

    // units-ok: medida de diagnóstico do teste de fluidez (ms)
    console.log(`[fluidez] painel Verificar rede 4.000 componentes: primeira abertura ${msPrimeira.toFixed(1)} ms (itens no DOM ${itens}), reabertura ${msDepois.toFixed(1)} ms`);
    expect(msPrimeira).toBeLessThan(8000);
    expect(msDepois).toBeLessThan(3000);
  }, 30000);
});
