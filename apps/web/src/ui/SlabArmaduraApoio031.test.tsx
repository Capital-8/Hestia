import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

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

import { ProjectStore, createEmptyProject, makeBeam, makeSlab, type Slab } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { editarArmaduraApoioLaje, editarArmaduraBalancoLaje } from '../editor/lajeArmaduras.ts';
import { SlabTypeDialog } from './dialogs/SlabTypeDialog.tsx';

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const useSesOriginal = reactReal.useSyncExternalStore;
beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => useSesOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});
afterAll(() => {
  reactReal.useSyncExternalStore = useSesOriginal;
  useI18n.setState({ lang: 'pt' });
});

const RET = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];
const RET2 = [{ x: 6, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 4 }, { x: 6, y: 4 }];

function cenario(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, marca: 'V1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v2', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 6, y: 0 }, b: { x: 6, y: 4 }, marca: 'V2' }) });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'a',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: RET,
      marca: 'LJ1',
      apoiosBorda: [
        { borda: 0, tipo: 'face', vigaId: 'v1' },
        { borda: 1, tipo: 'eixo', vigaId: 'v2' },
        { borda: 2, tipo: 'livre' },
        { borda: 3, tipo: 'livre' },
      ],
      balanco: true,
    }),
  });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'b',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: RET2,
      marca: 'LJ2',
      apoiosBorda: [
        { borda: 0, tipo: 'livre' },
        { borda: 1, tipo: 'livre' },
        { borda: 2, tipo: 'livre' },
        { borda: 3, tipo: 'eixo', vigaId: 'v2' },
      ],
    }),
  });
  editor.load(s.project, 'laje-armadura-031-ui.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: ['a'], dialog: null, dialogArg: null });
  return s;
}

const html = (): string => renderToStaticMarkup(createElement(SlabTypeDialog, { typeId: 'ls_mac12', elementoId: 'a' }));

describe('diálogo Editar tipo 031: lados nomeados, perna na viga e textos nos sete idiomas', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); });

  it('mostra os dois lados com o nome da laje de cada lado (LJ1 e LJ2), não esquerda/direita sem referência', () => {
    cenario();
    const s = html();
    expect(s).toContain('Comprimento em LJ1');
    expect(s).toContain('Comprimento em LJ2');
    expect(s).not.toMatch(/esquerda|direita/i);
  });

  it('campo opcional de perna editável no apoio e no balanço, sem quantidade, com desfazer', () => {
    const s = cenario();
    const texto = html();
    expect(texto).toContain('id="p-slab-ap-1-perna"');
    expect(texto).toContain('id="p-slab-bal-perna"');
    expect(editarArmaduraApoioLaje(s, 'a', { borda: 1, tipo: 'eixo', vigaId: 'v2' }, { pernaM: 0.25, esquerdaM: 0.5, direitaM: 0.5 })).toBe(true);
    expect((s.project.elements.a as Slab).armadurasApoio?.find((x) => x.vigaId === 'v2')).toMatchObject({ pernaM: 0.25, esquerdaM: 0.5, direitaM: 0.5 });
    expect(JSON.stringify((s.project.elements.a as Slab).armadurasApoio)).not.toContain('quantidade');
    s.undo();
    expect((s.project.elements.a as Slab).armadurasApoio).toBeUndefined();
    expect(editarArmaduraBalancoLaje(s, 'a', { pernaM: 0.3 })).toBe(true);
    expect((s.project.elements.a as Slab).armaduraBalanco).toMatchObject({ pernaM: 0.3 });
    expect(JSON.stringify((s.project.elements.a as Slab).armaduraBalanco)).not.toContain('quantidade');
    s.undo();
    expect((s.project.elements.a as Slab).armaduraBalanco).toBeUndefined();
    expect(editarArmaduraApoioLaje(s, 'a', { borda: 1, tipo: 'eixo', vigaId: 'v2' }, { pernaM: -1 })).toBe(false);
  });

  it('novos textos existem nos sete idiomas com os mesmos marcadores', () => {
    const chaves = [
      'prd_fld_slab_rebar_leg',
      'prd_fld_slab_rebar_len_side',
      'prd_fld_slab_rebar_len_no_panel',
      'prd_fld_slab_balanco_inside_named',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dict = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) {
        expect(dict[k], `${lang} ${k}`).toBeTruthy();
        if (k !== 'prd_fld_slab_rebar_leg' && k !== 'prd_fld_slab_rebar_len_no_panel') {
          expect(dict[k], `${lang} ${k}`).toContain('{name}');
        }
      }
    }
  });
});
