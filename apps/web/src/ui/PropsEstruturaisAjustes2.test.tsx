import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ProjectStore,
  createEmptyProject,
  makeColumn,
  makeSlab,
  type Column,
  type Slab,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { marcaDoElementoDetalhavel } from '../editor/detalhamentoEstrutural.ts';
import { editarMarcaEstrutural } from '../editor/marcasEstruturais.ts';
import { SlabProperties } from './SlabProperties.tsx';
import { aplicarMarcaEstrutural } from './MarcaEstruturalIdentity.tsx';
import { Properties } from './Properties.tsx';

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

vi.mock('../editor/controller.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../editor/controller.ts')>();
  return { ...actual, useProject: () => actual.editor.store.project, useProjectVersion: () => 0 };
});

vi.mock('../editor/state.ts', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../editor/state.ts')>();
  const useUi = Object.assign(
    (selector?: (s: ReturnType<typeof actual.useUi.getState>) => unknown) => (selector ? selector(actual.useUi.getState()) : actual.useUi.getState()),
    actual.useUi,
  ) as unknown as typeof actual.useUi;
  return { ...actual, useUi };
});

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const useSesOriginal = reactReal.useSyncExternalStore;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => useSesOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});

afterAll(() => {
  reactReal.useSyncExternalStore = useSesOriginal;
  useI18n.setState({ lang: 'pt' });
});

const RET = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];

function selecionar(ids: string[]): void {
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, selection: ids, dialog: null, dialogArg: null, direcaoPick: null });
}

const html = (): string => renderToStaticMarkup(createElement(Properties));

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, selection: [], dialog: null, dialogArg: null, direcaoPick: null });
  editor.load(createEmptyProject('teste.hestia.json'), 'teste.hestia.json');
});

describe('ajustes 2 do painel estrutural: material de cada camada da laje', () => {
  it('grupo Construção mostra o nome do material de todas as camadas, inclusive a que não é principal', () => {
    const s = new ProjectStore(createEmptyProject('camadas-laje'));
    s.project.materials.mat_argamassa!.name = 'ARGAMASSA-CAMADA';
    s.project.materials.mat_concreto!.name = 'CONCRETO-CAMADA';
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_mac15', levelId: 'lv_0', boundary: RET }) });
    editor.load(s.project, 'camadas-laje.hestia.json');
    const slab = editor.project.elements.l1 as Slab;
    const out = renderToStaticMarkup(createElement(SlabProperties, { slabs: [slab] }));
    const inicio = out.indexOf(I18N.pt.prd_pgrp_construction);
    expect(inicio).toBeGreaterThanOrEqual(0);
    const construcao = out.slice(inicio);
    expect(construcao).toContain('title="ARGAMASSA-CAMADA"');
    expect(construcao).toContain('title="CONCRETO-CAMADA"');
    expect(construcao).toContain('ARGAMASSA-CAMADA');
    expect(construcao).toContain('CONCRETO-CAMADA');
  });
});

describe('ajustes 2 do painel estrutural: apagar a marca estrutural', () => {
  function comColunas(): ProjectStore {
    const s = new ProjectStore(createEmptyProject('apagar-marca'));
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1', mark: 'ANTIGO-P1' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, marca: 'P2', mark: 'ANTIGO-P2' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 0 }, marca: 'P3', mark: 'ANTIGO-P3' }) });
    return s;
  }

  it('abrir o projeto não altera a marca nem o mark antigo', () => {
    const s = comColunas();
    editor.load(s.project, 'marca-abrir.hestia.json');
    const antes = editor.project;
    selecionar(['c1']);
    html();
    expect(editor.project).toBe(antes);
    expect((editor.project.elements.c1 as Column).marca).toBe('P1');
    expect((editor.project.elements.c1 as Column).mark).toBe('ANTIGO-P1');
  });

  it('seleção simples: apagar deixa o campo vazio, tira o mark antigo da folha e desfaz num único passo', () => {
    const s = comColunas();
    editor.load(s.project, 'marca-simples.hestia.json');
    selecionar(['c1']);
    expect(html()).toContain('value="P1"');

    expect(editarMarcaEstrutural('c1', '').ok).toBe(true);
    const c1 = editor.project.elements.c1 as Column;
    expect(c1.marca).toBe('');
    expect(c1.mark).toBe('');
    expect(c1.marcaFixa).not.toBe(true);
    expect((editor.project.elements.c2 as Column).marca).toBe('P2');
    expect((editor.project.elements.c2 as Column).mark).toBe('ANTIGO-P2');
    const campo = html();
    expect(campo).toContain('id="col-mark"');
    expect(campo).not.toContain('value="ANTIGO-P1"');
    expect(campo).not.toContain('value="P1"');
    expect(marcaDoElementoDetalhavel(c1, editor.project)).not.toBe('ANTIGO-P1');

    editor.store.undo();
    const depois = editor.project.elements.c1 as Column;
    expect(depois.marca).toBe('P1');
    expect(depois.mark).toBe('ANTIGO-P1');
    expect(depois.marcaFixa).not.toBe(true);
    expect(html()).toContain('value="P1"');
  });

  it('seleção múltipla: apagar limpa só as peças editadas e desfaz tudo num único passo', () => {
    const s = comColunas();
    editor.load(s.project, 'marca-multipla.hestia.json');
    selecionar(['c1', 'c2']);
    expect(/<input[^>]*id="col-mark"[^>]*class="input wide mixed"[^>]*value=""/.test(html())).toBe(true);

    aplicarMarcaEstrutural(editor.store, ['c1', 'c2'], '');
    for (const id of ['c1', 'c2'] as const) {
      const e = editor.project.elements[id] as Column;
      expect(e.marca, id).toBe('');
      expect(e.mark, id).toBe('');
      expect(e.marcaFixa, id).not.toBe(true);
    }
    const c3 = editor.project.elements.c3 as Column;
    expect(c3.marca).toBe('P3');
    expect(c3.mark).toBe('ANTIGO-P3');
    const campo = html();
    expect(/<input[^>]*id="col-mark"[^>]*class="input wide"[^>]*value=""/.test(campo)).toBe(true);
    expect(campo).not.toContain('ANTIGO-P1');
    expect(campo).not.toContain('ANTIGO-P2');
    expect(marcaDoElementoDetalhavel(editor.project.elements.c1 as Column, editor.project)).not.toBe('ANTIGO-P1');
    expect(marcaDoElementoDetalhavel(editor.project.elements.c2 as Column, editor.project)).not.toBe('ANTIGO-P2');

    editor.store.undo();
    expect((editor.project.elements.c1 as Column).marca).toBe('P1');
    expect((editor.project.elements.c1 as Column).mark).toBe('ANTIGO-P1');
    expect((editor.project.elements.c2 as Column).marca).toBe('P2');
    expect((editor.project.elements.c2 as Column).mark).toBe('ANTIGO-P2');
    expect((editor.project.elements.c3 as Column).marca).toBe('P3');
    expect(/<input[^>]*id="col-mark"[^>]*class="input wide mixed"[^>]*value=""/.test(html())).toBe(true);
  });
});
