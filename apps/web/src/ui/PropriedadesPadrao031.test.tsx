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

import {
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  makeBeam,
  makeLevel,
  makeSlab,
  type Component,
  type Familia,
  type Slab,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { aplicarNegativaApoio, ativarNegativaApoio, obterTrechosNegativaApoio, useNegativaApoio } from '../editor/negativaApoio.ts';
import { editarArmaduraApoioLaje, editarArmaduraBalancoLaje } from '../editor/lajeArmaduras.ts';
import { Properties } from './Properties.tsx';
import { SlabTypeDialog } from './dialogs/SlabTypeDialog.tsx';
import { ComponentProperties } from './ComponentProperties.tsx';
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

const RET = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];
const RET2 = [{ x: 6, y: 0 }, { x: 12, y: 0 }, { x: 12, y: 4 }, { x: 6, y: 4 }];

function cenarioLaje(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('prop-padrao'));
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, marca: 'V1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v2', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 6, y: 0 }, b: { x: 6, y: 4 }, marca: 'V2' }) });
  s.exec({
    type: 'addSlab',
    slab: makeSlab({
      id: 'p', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET, marca: 'LJ1',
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
      id: 'q', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET2, marca: 'LJ2',
      apoiosBorda: [
        { borda: 0, tipo: 'livre' },
        { borda: 1, tipo: 'livre' },
        { borda: 2, tipo: 'livre' },
        { borda: 3, tipo: 'eixo', vigaId: 'v2' },
      ],
    }),
  });
  editor.load(s.project, 'prop-padrao-laje.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: ['p'], dialog: null, dialogArg: null });
  return s;
}

const html = (): string => renderToStaticMarkup(createElement(Properties));

describe('item 1: painel da laje no padrão e campos por borda na janela de tipo', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); });

  it('painel da laje dividida não mostra os campos por borda nem os grupos de armadura de apoio/balanço', () => {
    cenarioLaje();
    const out = html();
    expect(out).not.toContain('p-slab-ap-');
    expect(out).not.toContain('p-slab-bal-');
    expect(out).not.toContain('Armadura sobre vigas e balanço');
    expect(out).not.toContain('Armadura do balanço');
    expect(out).toContain('Armadura da laje');
    expect(out).toContain('Dividir pelas vigas');
    expect(out).toContain('id="p-slab-dir"');
    expect(out).not.toContain('<summary>Vigas</summary>');
    expect(out).toMatch(/<details class="pgroup">(?:(?!<\/details>).)*<summary>Apoios das bordas<\/summary>/s);
    expect(out).toContain('Borda 1');
    expect(out).toContain('Face da viga V1');
  });

  it('laje ainda não dividida não mostra grupo vazio de apoios', () => {
    const s = new ProjectStore(createEmptyProject('prop-padrao-sem-divisao'));
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'p', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET }) });
    editor.load(s.project, 'prop-padrao-laje-sem-divisao.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: ['p'], dialog: null, dialogArg: null });
    const out = html();
    expect(out).not.toContain('Apoios das bordas');
    expect(out).not.toContain('Laje sem vigas de apoio');
    expect(out).toContain('Dividir pelas vigas');
  });

  it('janela Editar tipo mostra os mesmos campos e grava só na laje selecionada com desfazer', () => {
    const s = cenarioLaje();
    const comElemento = renderToStaticMarkup(createElement(SlabTypeDialog, { typeId: 'ls_mac12', elementoId: 'p' }));
    expect(comElemento).toContain('Armadura sobre vigas e balanço');
    expect(comElemento).toContain('Armadura do balanço');
    expect(comElemento).toContain('id="p-slab-ap-0-bitola"');
    expect(comElemento).toContain('id="p-slab-ap-1-esq"');
    expect(comElemento).toContain('id="p-slab-ap-1-dir"');
    expect(comElemento).toContain('id="p-slab-bal-bitola"');
    expect(comElemento).toContain('id="p-slab-bal-dobra"');
    const semElemento = renderToStaticMarkup(createElement(SlabTypeDialog, { typeId: 'ls_mac12' }));
    expect(semElemento).not.toContain('p-slab-ap-0-bitola');
    expect(semElemento).not.toContain('p-slab-bal-bitola');

    const tipoAntes = JSON.stringify(s.project.slabTypes['ls_mac12']);
    expect(editarArmaduraApoioLaje(s, 'p', { borda: 1, tipo: 'eixo', vigaId: 'v2' }, { bitolaMm: 12.5, espacamentoCm: 18, esquerdaM: 0.9 }, 'Armadura sobre viga')).toBe(true);
    expect((s.project.elements.p as Slab).armadurasApoio?.find((x) => x.vigaId === 'v2')).toMatchObject({ bitolaMm: 12.5, espacamentoCm: 18, esquerdaM: 0.9 });
    expect((s.project.elements.q as Slab).armadurasApoio).toBeUndefined();
    expect(JSON.stringify(s.project.slabTypes['ls_mac12'])).toBe(tipoAntes);
    s.undo();
    expect((s.project.elements.p as Slab).armadurasApoio).toBeUndefined();
    expect(editarArmaduraBalancoLaje(s, 'p', { bitolaMm: 10, dobraPontaM: 0.04 }, 'Armadura do balanço')).toBe(true);
    expect((s.project.elements.p as Slab).armaduraBalanco).toMatchObject({ bitolaMm: 10, dobraPontaM: 0.04 });
    expect((s.project.elements.q as Slab).armaduraBalanco).toBeUndefined();
    s.undo();
    expect((s.project.elements.p as Slab).armaduraBalanco).toBeUndefined();
  });
});

describe('item 3: painel do componente sem repetição e com faixa na dica', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); });

  it('mostra Número de portas e Tipo de tampo uma vez, com limites na dica acessível e restaurar na mesma linha', () => {
    const p = createEmptyProject('prop-padrao-componente');
    const base = structuredClone(familiaDaBiblioteca('fam_aparador') as Familia);
    const familia: Familia = {
      ...base,
      escolhas: [
        { id: 'esc_portas', nome: 'Número de portas', parametro: 'portas', zona: 'portas' },
        { id: 'esc_tampo', nome: 'Tipo de tampo', parametro: 'tipoTampo', zona: 'tampo' },
      ],
    };
    p.componentFamilies = { [familia.id]: familia };
    const c: Component = {
      id: 'c1', kind: 'component', familyId: familia.id, typeId: 'aparador160', levelId: 'lv_0', order: 1,
      x: 0, y: 0, z: 0, rotation: 0, mirrored: false, mark: '', values: { portas: 4 },
    };
    p.elements.c1 = c;
    editor.load(p, 'prop-padrao-componente.hestia.json');
    useUi.setState({ selection: ['c1'], dialog: null, dialogArg: null });
    const out = renderToStaticMarkup(createElement(ComponentProperties, { ids: ['c1'] }));
    expect(out.split('>Número de portas</label>').length - 1).toBe(1);
    expect(out.split('>Tipo de tampo</label>').length - 1).toBe(1);
    expect(out).not.toContain('>Escolhas<');
    expect(out).toContain('title="mín 900 · máx 2400 mm"');
    expect(out).toMatch(/id="p-comp-L"[^>]*aria-describedby="p-comp-L-faixa"/);
    expect(out).toMatch(/<span id="p-comp-L-faixa" class="sr-only">mín 900 · máx 2400 mm<\/span>/);
    expect(out).not.toContain('<span class="hint" title="Faixa aceita');
    expect(out).toContain('mov-param-restaurar');
    expect(out.indexOf('id="p-comp-portas"')).toBeLessThan(out.indexOf('mov-param-restaurar'));
    expect(out).toContain('mov-align-btn');
  });
});

describe('itens 5 e 7: janela Armadura negativa da laje', () => {
  beforeEach(() => {
    useI18n.setState({ lang: 'pt' });
    useNegativaApoio.setState({ ativo: false, beamId: null, escopo: 'viga', selecionadas: [], manterAjustadas: true, naoDivididas: [] });
  });

  it('título, subtítulo com as lajes e a viga, frase no topo e alcance nos textos novos', () => {
    const p = createEmptyProject('prop-padrao-negativa');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    p.elements.v = { ...makeBeam({ id: 'v', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 4, y: -0.5 }, b: { x: 4, y: 4.5 }, marca: 'V24' }), order: p.nextOrder++ } as never;
    p.elements.a = { ...makeSlab({ id: 'a', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], marca: 'LJ6', apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v' }] }), order: p.nextOrder++ } as Slab;
    p.elements.b = { ...makeSlab({ id: 'b', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 4, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 4 }, { x: 4, y: 4 }], marca: 'LJ7', apoiosBorda: [{ borda: 3, tipo: 'eixo', vigaId: 'v' }] }), order: p.nextOrder++ } as Slab;
    const s = new ProjectStore(p);
    editor.load(s.project, 'prop-padrao-negativa.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [] });
    ativarNegativaApoio();
    useNegativaApoio.setState({ beamId: 'v', selecionadas: ['v'], escopo: 'viga' });
    const out = renderToStaticMarkup(createElement(NegativaApoioJanela));
    expect(out).toContain('Armadura negativa da laje');
    expect(out).toContain('LJ6 e LJ7, sobre a viga V24');
    expect(out).toContain('Barras de cima da laje, que cruzam a viga e entram nas lajes dos dois lados. Não altera a armadura da viga.');
    expect(out).toContain('Só sobre esta viga');
    expect(out).toContain('Sobre as vigas selecionadas (1)');
    expect(out).toContain('Todo o pavimento');
  });

  it('depois de aplicar em todas do pavimento mostra a frase explicando o "Manter" e desabilita Aplicar', () => {
    const p = createEmptyProject('prop-padrao-negativa-todas');
    p.levels = [makeLevel({ id: 'lv_0', name: 'Térreo', elevation: 0 })];
    p.elements.v = { ...makeBeam({ id: 'v', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 4, y: -0.5 }, b: { x: 4, y: 4.5 }, marca: 'V1' }), order: p.nextOrder++ } as never;
    p.elements.a = { ...makeSlab({ id: 'a', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 4 }, { x: 0, y: 4 }], marca: 'L1', apoiosBorda: [{ borda: 1, tipo: 'eixo', vigaId: 'v' }] }), order: p.nextOrder++ } as Slab;
    p.elements.b = { ...makeSlab({ id: 'b', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 4, y: 0 }, { x: 8, y: 0 }, { x: 8, y: 4 }, { x: 4, y: 4 }], marca: 'L2', apoiosBorda: [{ borda: 3, tipo: 'eixo', vigaId: 'v' }] }), order: p.nextOrder++ } as Slab;
    const store = new ProjectStore(p);
    editor.load(store.project, 'prop-padrao-negativa-todas.hestia.json');
    useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [] });
    const trecho = obterTrechosNegativaApoio(editor.project, 'v')[0]!;
    expect(aplicarNegativaApoio(editor.store, [{ trecho, valores: { ...trecho.valores, bitolaMm: 10 } }], 'Aplicar')).toBe(true);
    ativarNegativaApoio();
    useNegativaApoio.setState({ beamId: 'v', selecionadas: ['v'], escopo: 'pavimento', manterAjustadas: true });
    const out = renderToStaticMarkup(createElement(NegativaApoioJanela));
    expect(out).toContain('Todas já foram ajustadas');
    expect(out).toContain('Manter as que já foram ajustadas');
    expect(out).toContain('Basta desligar');
    expect(out).toContain('para mudar todas');
    expect(out).toMatch(/<button[^>]*data-acao="aplicar"[^>]*disabled=""/);
    expect(out).toMatch(/id="neg-bitola"[^>]*value=""/);
  });

  it('os textos novos existem nos sete idiomas', () => {
    const chaves = ['neg_titulo', 'neg_msg_todas_ajustadas', 'neg_msg_barras_topo', 'neg_sub_laje_sobre_viga', 'neg_sub_lajes_sobre_viga', 'neg_sub_varias_sobre_viga', 'neg_conj_e'] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) expect(dic[k], `${lang} ${k}`).toBeTruthy();
    }
    expect(I18N.pt.neg_titulo).toBe('Armadura negativa da laje');
  });
});

describe('fluidez: painel e janela de tipo em projeto grande', () => {
  it('selecionar e abrir o diálogo de uma laje não recria nem recalcula os outros elementos e fica no teto de tempo', () => {
    const s = new ProjectStore(createEmptyProject('prop-padrao-grande'));
    for (let i = 0; i < 40; i++) {
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `vb${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: i * 6, y: 0 }, b: { x: i * 6 + 6, y: 0 }, marca: `V${i}` }) });
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `ve${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: i * 6, y: 4 }, b: { x: i * 6 + 6, y: 4 }, marca: `VE${i}` }) });
      s.exec({ type: 'addSlab', slab: makeSlab({ id: `l${i}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: i * 6, y: 0 }, { x: i * 6 + 6, y: 0 }, { x: i * 6 + 6, y: 4 }, { x: i * 6, y: 4 }], marca: `L${i}`, apoiosBorda: [{ borda: 0, tipo: 'eixo', vigaId: `vb${i}` }, { borda: 2, tipo: 'eixo', vigaId: `ve${i}` }] }) });
    }
    editor.load(s.project, 'prop-padrao-grande.hestia.json');
    const antes = editor.project;
    const t0 = performance.now();
    for (let k = 0; k < 10; k++) {
      useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', selection: [`l${k % 40}`], dialog: null, dialogArg: null });
      const out = renderToStaticMarkup(createElement(Properties));
      expect(out).toContain('Armadura da laje');
    }
    const dialogo = renderToStaticMarkup(createElement(SlabTypeDialog, { typeId: 'ls_mac12', elementoId: 'l0' }));
    const dt = performance.now() - t0;
    expect(dialogo).toContain('p-slab-ap-0-bitola');
    expect(editor.project).toBe(antes);
    expect(Object.values(editor.project.elements).every((e) => e === antes.elements[e.id])).toBe(true);
    expect(dt).toBeLessThan(3000);
    console.log(`[fluidez] painel/diálogo da laje em projeto com ${Object.keys(antes.elements).length} elementos: ${dt.toFixed(1)} ms, 0 reelements calculados`);
  });
});
