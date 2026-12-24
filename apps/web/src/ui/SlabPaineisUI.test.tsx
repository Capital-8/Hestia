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

import { ProjectStore, createEmptyProject, makeBeam, makeSlab } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Properties } from './Properties.tsx';
import { PerimeterOptionsBar } from './perimeter/PerimeterOptionsBar.tsx';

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

function cenarioSlab(apoios?: boolean, balanco = true): void {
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
      ...(apoios
        ? {
            apoiosBorda: [
              { borda: 0, tipo: 'face' as const, vigaId: 'v1' },
              { borda: 1, tipo: 'eixo' as const, vigaId: 'v2' },
              { borda: 2, tipo: 'livre' as const },
              { borda: 3, tipo: 'livre' as const },
            ],
            balanco,
          }
        : {}),
    }),
  });
  editor.load(s.project, 'laje-paineis-ui.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: ['p'], dialog: null, dialogArg: null });
}

const html = (): string => renderToStaticMarkup(createElement(Properties));

describe('painel de propriedades da laje dividida', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); });

  it('4 e 5: botão "Dividir pelas vigas" no grupo Armadura da laje, apoio de cada borda (grupo recolhido) e indicação de balanço', () => {
    cenarioSlab(true, true);
    const s = html();
    expect(s).toContain('Dividir pelas vigas');
    expect(s).toContain('id="p-split-slab-beams"');
    expect(s).toContain('<summary>Armadura da laje</summary>');
    expect(s).not.toContain('<summary>Vigas</summary>');
    expect(s).toMatch(/<summary>Apoios das bordas<\/summary>/);
    expect(s).toMatch(/<details class="pgroup">(?:(?!<\/details>).)*<summary>Apoios das bordas<\/summary>/s);
    expect(s).toContain('Apoios das bordas');
    expect(s).toContain('Borda 1');
    expect(s).toContain('Face da viga V1');
    expect(s).toContain('Borda 2');
    expect(s).toContain('Eixo da viga V2');
    expect(s).toContain('Borda 3');
    expect(s).toContain('Livre');
    expect(s).toContain('Em balanço');
    expect(s).toMatch(/Em balanço<\/label>[\s\S]*?Sim/);
  });

  it('5: laje ainda não dividida não mostra grupo vazio de apoios; o botão de dividir continua no grupo da armadura', () => {
    cenarioSlab(false, false);
    const s = html();
    expect(s).not.toContain('Apoios das bordas');
    expect(s).not.toContain('Laje sem vigas de apoio');
    expect(s).not.toContain('Borda 4');
    expect(s).toContain('Dividir pelas vigas');
  });

  it('3 e 2: contorno editado à mão aparece como fora do acompanhamento e painel unido avisa que manteve os dados do maior', () => {
    const construir = (): ProjectStore => {
      const s2 = new ProjectStore(createEmptyProject());
      s2.exec({ type: 'addBeam', beam: makeBeam({ id: 'v', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 4, y: 0 }, b: { x: 4, y: 4 }, marca: 'V1' }) });
      s2.exec({ type: 'addSlab', slab: makeSlab({ id: 'laje', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET }) });
      s2.exec({ type: 'addBeam', beam: makeBeam({ id: 'borda', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 0, y: 4 } }) });
      s2.exec({ type: 'splitSlabByBeams', id: 'laje' });
      return s2;
    };
    const editadoStore = construir();
    editadoStore.exec({ type: 'updateElements', ids: ['laje'], patch: { boundary: [{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 3, y: 4 }, { x: 0, y: 4 }] } });
    editor.load(editadoStore.project, 'laje-manual.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: ['laje'], dialog: null, dialogArg: null });
    const manual = html();
    expect(manual).toContain('Fora do acompanhamento');
    expect(manual).toContain('contorno editado à mão');

    const unidoStore = construir();
    unidoStore.exec({ type: 'deleteElements', ids: ['v'] });
    editor.load(unidoStore.project, 'laje-unido.hestia.json');
    const unidoId = Object.values(unidoStore.project.elements).find((e) => e.kind === 'slab')!.id;
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [unidoId], dialog: null, dialogArg: null });
    const unido = html();
    expect(unido).toContain('painéis unidos');
    expect(unido).toContain('dados do maior');
  });

  it('todos os textos novos existem nos sete idiomas', () => {
    const chaves = [
      'pro_slab_split_beams', 'pro_slab_click_span', 'prd_pgrp_slab_beams', 'prd_btn_split_slab_beams',
      'prd_undo_split_slab_beams', 'prd_pgrp_slab_supports', 'prd_fld_slab_edge', 'prd_fld_slab_cantilever',
      'prd_slab_support_face', 'prd_slab_support_axis', 'prd_slab_support_free', 'prd_msg_slab_no_supports',
      'prd_pgrp_slab_tracking', 'prd_fld_slab_tracking', 'prd_val_slab_tracked',
      'prd_val_slab_out_of_tracking', 'prd_val_slab_not_tracked', 'prd_msg_slab_panels_merged',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dict = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) expect(dict[k], `${lang} ${k}`).toBeTruthy();
    }
  });
});

describe('paleta de propriedades da ferramenta Laje (3D)', () => {
  it('1: opção "Dividir pelas vigas" ligada por padrão quando há vigas no nível e "Clicar no vão"', () => {
    const s = new ProjectStore(createEmptyProject());
    s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, marca: 'V1' }) });
    editor.load(s.project, 'laje-paineis-3d.hestia.json');
    useUi.setState({ view: '3d', tool: 'slab', planKind: 'floor', levelId: 'lv_0', selection: [] });
    const html3d = html();
    expect(html3d).toContain('Dividir pelas vigas');
    expect(html3d).toContain('Clicar no vão');
    expect(html3d).toMatch(/id="place-slab-split-beams"[^>]*checked|checked[^>]*id="place-slab-split-beams"/);
  });
});

describe('barra de opções da laje no modo perímetro', () => {
  it('1 e 2: "Dividir pelas vigas" ligada por padrão com vigas, "Clicar no vão" e avisos claros', () => {
    const options = { overhang: 0.5, slopePct: 30, extendToCore: false, heightOffset: 0 };
    const comVigas = renderToStaticMarkup(createElement(PerimeterOptionsBar, {
      target: 'slab',
      options,
      slabHasBeams: true,
      warnings: ['Viga V9 está em outro nível e não divide a laje.'],
      onChange: () => undefined,
    }));
    expect(comVigas).toContain('Dividir pelas vigas');
    expect(comVigas).toContain('Clicar no vão');
    expect(comVigas).toContain('Viga V9 está em outro nível');
    if (typeof document !== 'undefined') {
      // Em DOM real o checked do checkbox é conferido; no SSR conferimos o atributo do input.
    }
    expect(comVigas).toMatch(/id="opt-pm-split-beams"[^>]*checked|checked[^>]*id="opt-pm-split-beams"/);
    const semVigas = renderToStaticMarkup(createElement(PerimeterOptionsBar, {
      target: 'slab', options, slabHasBeams: false, onChange: () => undefined,
    }));
    expect(semVigas).toContain('Dividir pelas vigas');
    expect(semVigas).toMatch(/id="opt-pm-split-beams"[^>]*disabled|disabled[^>]*id="opt-pm-split-beams"/);
    const desligado = renderToStaticMarkup(createElement(PerimeterOptionsBar, {
      target: 'slab', options: { ...options, dividirPelasVigas: false }, slabHasBeams: true, onChange: () => undefined,
    }));
    expect(desligado).not.toMatch(/id="opt-pm-split-beams"[^>]*checked|checked[^>]*id="opt-pm-split-beams"/);
  });
});
