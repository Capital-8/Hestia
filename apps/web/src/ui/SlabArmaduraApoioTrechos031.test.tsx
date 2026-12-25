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

import type { Vec2 } from '@hestia/geom';
import { ProjectStore, createEmptyProject, makeBeam, makeLevel, makeSlab, type Beam, type Project, type Slab } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { editarArmaduraApoioLaje } from '../editor/lajeArmaduras.ts';
import { ativarNegativaApoio, useNegativaApoio } from '../editor/negativaApoio.ts';
import { SlabTypeDialog } from './dialogs/SlabTypeDialog.tsx';
import { NegativaApoioJanela } from './NegativaApoioJanela.tsx';

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const useSesOriginal = reactReal.useSyncExternalStore;
beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) => useSesOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});
afterAll(() => {
  reactReal.useSyncExternalStore = useSesOriginal;
  useI18n.setState({ lang: 'pt' });
});

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  { x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 },
];

function cenario(): ProjectStore {
  const p: Project = createEmptyProject('laje armadura trechos ui 031');
  p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
  p.slabTypes.ls_mac12 = { ...p.slabTypes.ls_mac12!, estrutural: true, recobrimentoMm: 20 };
  p.elements['v'] = { ...makeBeam({ id: 'v', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 4, y: 0 }, b: { x: 4, y: 12 }, marca: 'V15' }), order: p.nextOrder++ } as Beam;
  const add = (id: string, marca: string, boundary: Vec2[], borda: number, extra: Partial<Slab> = {}): void => {
    p.elements[id] = {
      ...makeSlab({
        id,
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary,
        marca,
        apoiosBorda: [{ borda, tipo: 'eixo', vigaId: 'v' }],
        ...extra,
      }),
      order: p.nextOrder++,
    } as Slab;
  };
  add('lj10', 'LJ10', rect(0, 4, 4, 12), 1, {
    armadurasApoio: [
      { borda: 1, vigaId: 'v', vizinhoId: 'lj12', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.7, direitaM: 0.4, pernaM: 0.12 },
      { borda: 1, vigaId: 'v', bitolaMm: 8, espacamentoCm: 15, esquerdaM: 0.5, direitaM: 0.5, pernaM: 0.1 },
    ],
  });
  add('lj12', 'LJ12', rect(4, 0, 8, 8), 3, {
    armadurasApoio: [
      { borda: 3, vigaId: 'v', vizinhoId: 'lj10', bitolaMm: 10, espacamentoCm: 20, esquerdaM: 0.4, direitaM: 0.7, pernaM: 0.12 },
      { borda: 3, vigaId: 'v', bitolaMm: 8, espacamentoCm: 15, esquerdaM: 0.5, direitaM: 0.5, pernaM: 0.1 },
    ],
  });
  add('lj13', 'LJ13', rect(4, 8, 8, 12), 3);
  add('lj9', 'LJ9', rect(0, 0, 4, 4), 1);
  const s = new ProjectStore(p);
  editor.load(s.project, 'laje-armadura-trechos-ui.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: ['lj10'], dialog: null, dialogArg: null });
  return s;
}

const html = (id: string): string => renderToStaticMarkup(createElement(SlabTypeDialog, { typeId: 'ls_mac12', elementoId: id }));

describe('Editar tipo da laje: campos por trecho leem e gravam o item com vizinhoId', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); });

  it('LJ10 mostra o trecho LJ12 (10 mm) e o trecho LJ13 (8 mm), e editar um trecho não toca no outro nem no geral', () => {
    const s = cenario();
    const texto = html('lj10');
    expect(texto).toContain('id="p-slab-ap-1-lj12-bitola"');
    expect(texto).toContain('id="p-slab-ap-1-lj13-bitola"');
    expect(texto).toMatch(/id="p-slab-ap-1-lj12-bitola"[^>]*value="10,0"/);
    expect(texto).toMatch(/id="p-slab-ap-1-lj13-bitola"[^>]*value="8,0"/);
    expect(editarArmaduraApoioLaje(s, 'lj10', { borda: 1, tipo: 'eixo', vigaId: 'v', vizinhoId: 'lj12' }, { bitolaMm: 12.5 })).toBe(true);
    const slab = s.project.elements.lj10 as Slab;
    expect(slab.armadurasApoio?.find((x) => x.vizinhoId === 'lj12')).toMatchObject({ bitolaMm: 12.5, esquerdaM: 0.7, direitaM: 0.4, pernaM: 0.12 });
    expect(slab.armadurasApoio?.find((x) => x.vizinhoId === undefined)).toMatchObject({ bitolaMm: 8, esquerdaM: 0.5, direitaM: 0.5 });
    s.undo();
    expect((s.project.elements.lj10 as Slab).armadurasApoio?.find((x) => x.vizinhoId === 'lj12')?.bitolaMm).toBe(10);
  });

  it('janela da negativa mostra os campos atuais por trecho com o valor de cada par da V15', () => {
    cenario();
    ativarNegativaApoio();
    useNegativaApoio.setState({ beamId: 'v', selecionadas: ['v'], escopo: 'viga' });
    const texto = renderToStaticMarkup(createElement(NegativaApoioJanela));
    expect(texto).toContain('id="neg-seg-0-bitola"');
    expect(texto).toContain('id="neg-seg-1-bitola"');
    expect(texto).toContain('id="neg-seg-2-bitola"');
    expect(texto).toMatch(/id="neg-seg-1-bitola"[^>]*value="10,0"/);
    expect(texto).toMatch(/id="neg-seg-2-bitola"[^>]*value="8,0"/);
    useNegativaApoio.setState({ ativo: false, beamId: null });
  });
});
