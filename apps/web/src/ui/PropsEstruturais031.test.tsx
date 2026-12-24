import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makePile,
  makeSlab,
  makeStair,
  pileTypeMap,
  type ArmaduraDef,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { listarDetalhamentos, tipoDetalhavelDoElemento } from '../editor/detalhamentoEstrutural.ts';
import { arvoreDeDetalhamento } from '../editor/detalhamentoNavegador.ts';
import { Properties } from './Properties.tsx';
import { contextTab } from './ribbon/context.ts';
import { txt } from './ribbon/model.ts';
import { ribbonTxt } from './ribbon/i18n-extra.ts';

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

const REGRA: ArmaduraDef = { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4 };
const MALHA = (direcao: 'x' | 'y'): ArmaduraDef => ({ papel: 'malha', direcao, face: 'inferior', bitolaMm: 8, espacamentoCm: 15, recobrimentoMm: 25 });

function selecionar(id: string, ids: string[] = [id]): void {
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, selection: ids, dialog: null, dialogArg: null, direcaoPick: null });
}

const html = (): string => renderToStaticMarkup(createElement(Properties));

/** Projeto com as sete peças estruturais e tipos armados; nomes/materiais de referência literais. */
function projetoDasPecas(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('props-estruturais'));
  s.project.materials.mat_concreto!.name = 'CONCRETO-TESTE';
  s.exec({ type: 'upsertColumnType', columnType: { ...s.project.columnTypes!['ct_conc_20x40']!, armadura: [REGRA] } });
  s.exec({ type: 'upsertBeamType', beamType: { ...s.project.beamTypes!['bt_conc_15x40']!, armadura: [REGRA] } });
  s.exec({ type: 'upsertFootingType', footingType: { ...s.project.footingTypes!['ft_iso_100x100']!, armadura: [REGRA] } });
  s.exec({ type: 'upsertPileType', pileType: { ...pileTypeMap(s.project)['pt_conc_30']!, armadura: [REGRA] } });
  s.exec({
    type: 'upsertSlabType',
    slabType: { ...s.project.slabTypes['ls_mac12']!, estrutural: true, armadura: [MALHA('x'), MALHA('y')] },
  });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1', mark: 'NOME-P1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 5, y: 1 }, marca: 'V1', mark: 'NOME-V1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 's1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 2, y: 2 }, marca: 'S1', mark: 'NOME-S1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'b1', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 4, y: 2 }, marca: 'B1', mark: 'NOME-B1' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'e1', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 6, y: 2 }, length: 4, marca: 'E1', mark: 'NOME-E1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: [{ x: 0, y: 10 }, { x: 4, y: 10 }, { x: 4, y: 14 }, { x: 0, y: 14 }], marca: 'LJ1', mark: 'NOME-LJ1' }) });
  s.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: 'stt_monolitica', levelId: 'lv_0', mark: 'ESC-01' }) });
  return s;
}

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, selection: [], dialog: null, dialogArg: null, direcaoPick: null });
  editor.load(createEmptyProject('teste.hestia.json'), 'teste.hestia.json');
});

describe('rótulos por peça: bloco não é sapata', () => {
  it('painel do bloco usa Tipo de bloco e Blocos, sem Tipo de sapata nem Tabela de sapatas', () => {
    const s = projetoDasPecas();
    editor.load(s.project, 'bloco-prop.hestia.json');
    selecionar('b1');
    const out = html();
    expect(out).toContain('Tipo de bloco');
    expect(out).toContain('Blocos (1)');
    expect(out).toContain('Bloco de Coroamento 80×80×60 cm');
    expect(out).not.toContain('Tipo de sapata');
    expect(out).not.toContain('Tabela de sapatas');
  });

  it('aba contextual do bloco mostra Tabela de blocos; a da sapata mantém Tabela de sapatas', () => {
    const s = projetoDasPecas();
    const bloco = contextTab('select', ['b1'], s.project)!;
    const painelBloco = bloco.tab.panels.find((p) => p.id === 'modificar-sapata')!;
    const acaoBloco = painelBloco.items.find((it) => it.kind === 'action' && it.action === 'schedFootings');
    expect(acaoBloco && acaoBloco.kind === 'action' && acaoBloco.label ? txt(acaoBloco.label, 'pt') : '').toBe('Tabela de blocos');
    expect(bloco.tab.panels.some((p) => p.items.some((it) => it.kind === 'action' && it.label && txt(it.label, 'pt') === 'Tabela de sapatas'))).toBe(false);

    const sapata = contextTab('select', ['s1'], s.project)!;
    const painelSapata = sapata.tab.panels.find((p) => p.id === 'modificar-sapata')!;
    const acaoSapata = painelSapata.items.find((it) => it.kind === 'action' && it.action === 'schedFootings');
    expect(acaoSapata && acaoSapata.kind === 'action' && acaoSapata.label ? txt(acaoSapata.label, 'pt') : '').toBe('Tabela de sapatas');
  });
});

describe('campos completos por peça, agrupados e com unidade', () => {
  it('cada uma das sete peças mostra um único campo de identificação perto do topo, Material, dimensões com unidade e vínculo da armadura', () => {
    const s = projetoDasPecas();
    editor.load(s.project, 'pecas-prop.hestia.json');
    const casos = [
      { id: 'c1', prefixo: 'column', campo: 'col-mark', identidade: 'P1', tipo: 'Pilar Concreto 20×40 cm', dims: ['0,20 m', '0,40 m'] },
      { id: 'v1', prefixo: 'beam', campo: 'bm-mark', identidade: 'V1', tipo: 'Viga Concreto 15×40 cm', dims: ['0,15 m', '0,40 m'] },
      { id: 's1', prefixo: 'footing', campo: 'ft-mark', identidade: 'S1', tipo: 'Sapata Isolada 100×100×40 cm', dims: ['1,00 m', '0,40 m'] },
      { id: 'b1', prefixo: 'bloco', campo: 'ft-mark', identidade: 'B1', tipo: 'Bloco de Coroamento 80×80×60 cm', dims: ['0,80 m', '0,60 m'] },
      { id: 'e1', prefixo: 'pile', campo: 'pile-mark', identidade: 'E1', tipo: 'Estaca de Concreto Ø30 cm', dims: ['0,30 m', '4,00 m'] },
      { id: 'l1', prefixo: 'slab', campo: 'p-smark', identidade: 'LJ1', tipo: 'Laje maciça 12', dims: ['12,0 cm'] },
      { id: 'st1', prefixo: 'stair', campo: 'p-smk', identidade: 'ESC-01', tipo: 'Escada', dims: ['0,18 m', '0,28 m', '0,80 m'] },
    ] as const;
    for (const c of casos) {
      selecionar(c.id);
      const out = html();
      expect(out, c.id).toContain(`id="${c.campo}"`);
      expect(out, c.id).toContain(`value="${c.identidade}"`);
      expect(out, c.id).not.toContain(`id="${c.prefixo}-nome"`);
      expect(out.indexOf(`id="${c.campo}"`), c.id).toBeLessThan(out.indexOf('Tipo, dimensões e material'));
      expect(out, c.id).toContain('Tipo, dimensões e material');
      expect(out, c.id).toContain('Material');
      expect(out, c.id).toContain('CONCRETO-TESTE');
      for (const d of c.dims) expect(out, `${c.id}:${d}`).toContain(d);
      expect(out, c.id).toContain('Vínculo com a armadura');
      // A escada é armada sem lista de regras: o vínculo diz só de onde vem, sem contagem.
      expect(out, c.id).toMatch(c.id.startsWith('st') ? />Do tipo</ : /Do tipo · \d+|Nenhum/);
      if (c.id !== 'st1') expect(out, c.id).toContain(`>${c.tipo}<`);
    }
  });

  it('nome da peça e campos existentes de viga/estaca são gravados e desfeitos num passo', () => {
    const s = projetoDasPecas();
    editor.load(s.project, 'undo-prop.hestia.json');
    const antes = editor.project;
    const outros = Object.fromEntries(Object.entries(antes.elements).filter(([id]) => id !== 'c1' && id !== 'v1' && id !== 'e1'));
    editor.store.exec({ type: 'updateElements', ids: ['c1'], patch: { mark: 'NOVO-P1' } });
    expect((editor.project.elements.c1 as { mark: string }).mark).toBe('NOVO-P1');
    editor.store.exec({ type: 'updateElements', ids: ['v1'], patch: { mark: 'NOVO-V1', sag: 0.25 } });
    expect((editor.project.elements.v1 as { mark: string; sag?: number })).toMatchObject({ mark: 'NOVO-V1', sag: 0.25 });
    editor.store.exec({ type: 'updateElements', ids: ['e1'], patch: { mark: 'NOVO-E1', rotation: Math.PI / 2 } });
    expect((editor.project.elements.e1 as { mark: string; rotation: number })).toMatchObject({ mark: 'NOVO-E1', rotation: Math.PI / 2 });
    for (const [id, el] of Object.entries(outros)) expect(editor.project.elements[id], id).toBe(el);
    editor.store.undo();
    expect((editor.project.elements.e1 as { mark: string; rotation: number })).toMatchObject({ mark: 'NOME-E1', rotation: 0 });
    editor.store.undo();
    expect((editor.project.elements.v1 as { mark: string; sag?: number })).toMatchObject({ mark: 'NOME-V1', sag: 0 });
    editor.store.undo();
    expect((editor.project.elements.c1 as { mark: string }).mark).toBe('NOME-P1');
    for (const [id, el] of Object.entries(outros)) expect(editor.project.elements[id], id).toBe(el);
  });
});

describe('desvincular da laje visível no painel', () => {
  it('o botão Desvincular vem antes das demais seções e não fica cortado no rodapé', () => {
    const s = new ProjectStore(createEmptyProject('laje-desvincular'));
    s.exec({
      type: 'addSlab',
      slab: makeSlab({
        id: 'l1',
        typeId: 'ls_mac12',
        levelId: 'lv_0',
        boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }],
        marca: 'LJ1',
        outlineSource: { mode: 'walls-finish', seed: { x: 1, y: 1 }, linked: true },
      }),
    });
    editor.load(s.project, 'laje-desvincular.hestia.json');
    selecionar('l1');
    const out = html();
    expect(out).toContain('>Desvincular</button>');
    expect(out).not.toMatch(/<button[^>]*disabled[^>]*>Desvincular<\/button>/);
    const iDesvincular = out.indexOf('>Desvincular</button>');
    const iTipoMaterial = out.indexOf('Tipo, dimensões e material');
    const iSlope = out.indexOf('>Inclinação</summary>');
    expect(iDesvincular).toBeGreaterThan(-1);
    expect(iDesvincular).toBeLessThan(iTipoMaterial);
    expect(iDesvincular).toBeLessThan(iSlope);
  });
});

describe('claraboias fora da lista de detalhamentos', () => {
  it('L1/L2 sem camada estrutural não entram; laje com camada estrutural continua entrando', () => {
    const s = new ProjectStore(createEmptyProject('claraboias'));
    s.exec({
      type: 'upsertSlabType',
      slabType: { ...s.project.slabTypes['ls_mac12']!, estrutural: true, armadura: [MALHA('x'), MALHA('y')] },
    });
    s.exec({
      type: 'upsertSlabType',
      slabType: {
        ...s.project.slabTypes['ls_mac12']!,
        id: 'ls_v_claraboia',
        name: 'Claraboia de vidro',
        code: 'LV-4',
        description: 'Vidro laminado sobre o rasgo da laje de cobertura.',
        layers: [{ function: 'finish1', materialId: 'mat_vidro', thickness: 0.03, wraps: false }],
        cost: 0,
        estrutural: false,
        armadura: [],
      },
    });
    const ret = [{ x: 10, y: 7 }, { x: 12, y: 7 }, { x: 12, y: 12 }, { x: 10, y: 12 }];
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'lj1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: ret, marca: 'LJ1' }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'clar1', typeId: 'ls_v_claraboia', levelId: 'lv_0', boundary: ret }) });
    s.exec({ type: 'addSlab', slab: makeSlab({ id: 'clar2', typeId: 'ls_v_claraboia', levelId: 'lv_0', boundary: ret }) });

    expect(tipoDetalhavelDoElemento(s.project, s.project.elements.clar1 as never)).toBeNull();
    expect(tipoDetalhavelDoElemento(s.project, s.project.elements.lj1 as never)).toBe('laje');
    const itens = listarDetalhamentos(s.project);
    expect(itens.map((i) => i.id)).toEqual(['lj1']);
    expect(itens.some((i) => i.marca === 'L1' || i.marca === 'L2')).toBe(false);
    const lajes = arvoreDeDetalhamento(s.project, {}, 'pt').find((g) => g.categoria === 'laje')!;
    expect(lajes.linhas.map((l) => l.rotulo)).toEqual(['LJ1']);
    expect(lajes.total).toBe(1);
  });
});


describe('textos novos nos sete idiomas', () => {
  it('rótulos do painel e da tabela de blocos existem em pt, en, es, de, fr, it e pl', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      expect(dic.str_pgrp_type_material, `${lang} grupo`).toBeTruthy();
      expect(dic.str_pgrp_reinforcement_link, `${lang} vínculo`).toBeTruthy();
      expect(dic.str_dlg_bloco_type, `${lang} diálogo`).toBeTruthy();
      expect(dic.sched_title_bloco, `${lang} tabela`).toBeTruthy();
      expect(dic.sched_title_bloco_sapata, `${lang} tabela mista`).toBeTruthy();
    }
    for (const lang of ['es', 'de', 'fr', 'it', 'pl'] as const) {
      expect(ribbonTxt('Tabela de blocos', lang), lang).toBeTruthy();
    }
  });
});

describe('fluidez do painel em projeto grande', () => {
  it('selecionar as sete peças não recria nem recalcula os outros elementos e fica no teto de tempo', () => {
    const s = new ProjectStore(createEmptyProject('grande-props'));
    const ret = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    for (let i = 0; i < 20; i++) {
      s.exec({ type: 'addColumn', column: makeColumn({ id: `c${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: i, y: 0 }, height: 3, marca: `P${i + 1}` }) });
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `v${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: i, y: 1 }, b: { x: i + 1, y: 1 }, marca: `V${i + 1}` }) });
      s.exec({ type: 'addFooting', footing: makeFooting({ id: `f${i}`, typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: i, y: 2 }, marca: `S${i + 1}` }) });
      s.exec({ type: 'addFooting', footing: makeFooting({ id: `b${i}`, typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: i, y: 3 }, marca: `B${i + 1}` }) });
      s.exec({ type: 'addPile', pile: makePile({ id: `e${i}`, typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: i, y: 4 }, length: 4, marca: `E${i + 1}` }) });
      s.exec({ type: 'addSlab', slab: makeSlab({ id: `l${i}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary: ret.map((p) => ({ x: p.x + i * 3, y: p.y + 10 })), marca: `LJ${i + 1}` }) });
      s.exec({ type: 'addStair', stair: makeStair({ id: `st${i}`, typeId: 'stt_monolitica', levelId: 'lv_0', mark: `ESC-${i + 1}` }) });
    }
    editor.load(s.project, 'grande-props.hestia.json');
    const antes = editor.project;
    const ids = ['c0', 'v0', 'f0', 'b0', 'e0', 'l0', 'st0'];
    // Referência de objeto de cada elemento antes das renderizações.
    const refs = new Map(Object.entries(antes.elements).map(([id, e]) => [id, e]));
    const t0 = performance.now();
    for (const id of ids) {
      selecionar(id);
      const out = html();
      expect(out, id).toContain('Vínculo com a armadura');
    }
    const dt = performance.now() - t0;
    expect(editor.project).toBe(antes);
    for (const [id, el] of refs) expect(editor.project.elements[id], id).toBe(el);
    expect(dt).toBeLessThan(4000);
    console.log(`[fluidez] painel das 7 peças em projeto com ${Object.keys(antes.elements).length} elementos: ${dt.toFixed(1)} ms`);
  });
});
