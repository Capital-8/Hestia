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

function cenario(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, marca: 'V1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v2', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 6, y: 0 }, b: { x: 6, y: 4 }, marca: 'V2' }) });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'p',
      typeId: 'ls_mac12',
      levelId: 'lv_0',
      boundary: RET,
      marca: 'L1',
      apoiosBorda: [
        { borda: 0, tipo: 'face', vigaId: 'v1' },
        { borda: 1, tipo: 'eixo', vigaId: 'v2' },
        { borda: 2, tipo: 'livre' },
        { borda: 3, tipo: 'livre' },
      ],
      balanco: true,
    }),
  });
  editor.load(s.project, 'laje-armadura-ui.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: ['p'], dialog: null, dialogArg: null });
  return s;
}

const html = (): string => renderToStaticMarkup(createElement(SlabTypeDialog, { typeId: 'ls_mac12', elementoId: 'p' }));

describe('diálogo Editar tipo da laje: armadura sobre viga e do balanço (valores da laje)', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); });

  it('6: mostra valores iniciais editáveis, rotulados como ponto de partida, sem quantidade calculada', () => {
    cenario();
    const s = html();
    expect(s).toContain('Armadura sobre vigas e balanço');
    expect(s).toContain('Armadura do balanço');
    expect(s).toContain('ponto de partida');
    expect(s).toContain('não calcula nem recomenda quantidade');
    expect(s).toContain('id="p-slab-ap-0-bitola"');
    expect(s).toContain('id="p-slab-ap-0-esq"');
    expect(s).not.toContain('id="p-slab-ap-0-dir"');
    expect(s).toContain('id="p-slab-ap-1-bitola"');
    expect(s).toContain('id="p-slab-ap-1-dir"');
    expect(s).toContain('id="p-slab-bal-bitola"');
    expect(s).toContain('id="p-slab-bal-dentro"');
    expect(s).toContain('id="p-slab-bal-dobra"');
    expect(s).toContain('id="p-slab-bal-dist-bitola"');
    expect(s).toMatch(/id="p-slab-ap-1-bitola"[^>]*value="8,0"/);
    expect(s).toMatch(/id="p-slab-ap-1-esp"[^>]*value="15,0"/);
    expect(s).toMatch(/id="p-slab-bal-bitola"[^>]*value="8,0"/);
    for (const id of ['p-slab-ap-1-bitola', 'p-slab-ap-1-esq', 'p-slab-bal-dobra']) {
      const tag = new RegExp(`<input[^>]*id="${id}"[^>]*>`).exec(s)![0];
      expect(tag).not.toContain('disabled');
      expect(tag).not.toContain('readonly');
    }
  });

  it('6: editar um valor grava o campo da laje, é um passo de desfazer e não grava quantidade', () => {
    const s = cenario();
    expect(editarArmaduraApoioLaje(s, 'p', { borda: 1, tipo: 'eixo', vigaId: 'v2' }, { bitolaMm: 12.5, espacamentoCm: 18, esquerdaM: 0.9, direitaM: 0.6 })).toBe(true);
    const slab = s.project.elements.p as Slab;
    expect(slab.armadurasApoio?.find((a) => a.vigaId === 'v2')).toMatchObject({ bitolaMm: 12.5, espacamentoCm: 18, esquerdaM: 0.9, direitaM: 0.6 });
    expect(JSON.stringify(slab.armadurasApoio)).not.toContain('quantidade');
    s.undo();
    expect((s.project.elements.p as Slab).armadurasApoio).toBeUndefined();
    expect(editarArmaduraBalancoLaje(s, 'p', { bitolaMm: 10, dobraPontaM: 0.04 })).toBe(true);
    expect((s.project.elements.p as Slab).armaduraBalanco).toMatchObject({ bitolaMm: 10, dobraPontaM: 0.04 });
  });

  it('todos os textos novos existem nos sete idiomas', () => {
    const chaves = [
      'prd_pgrp_slab_support_rebar', 'prd_pgrp_slab_cantilever_rebar', 'prd_fld_slab_rebar_diameter',
      'prd_fld_slab_rebar_spacing', 'prd_fld_slab_rebar_len_panel', 'prd_fld_slab_rebar_len_other',
      'prd_fld_slab_balanco_inside', 'prd_fld_slab_balanco_bend', 'prd_fld_slab_balanco_dist_diameter',
      'prd_fld_slab_balanco_dist_spacing', 'prd_msg_slab_rebar_starting_point', 'prd_msg_slab_rebar_select_one',
      'prd_undo_slab_support_rebar', 'prd_undo_slab_cantilever_rebar',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dict = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) expect(dict[k], `${lang} ${k}`).toBeTruthy();
    }
  });
});
