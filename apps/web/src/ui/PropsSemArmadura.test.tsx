import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createElement, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

// Renderização estática no servidor: o projeto vem do store real e o estado da UI é lido no valor atual.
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
  beamTypeMap,
  columnTypeMap,
  createEmptyProject,
  footingTypeMap,
  makeBeam,
  makeColumn,
  makeFloor,
  makeFooting,
  makePile,
  makeSlab,
  makeWall,
  pileTypeMap,
  type ArmaduraDef,
  type Column,
  type Id,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { decodificarDialogoDeTipo } from '../editor/dialogoDeTipo.ts';
import { pedidoConfirmacao, responderConfirmacao } from '../editor/confirmacaoPrompt.ts';
import { useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { buildContextMenu, type ContextMenuCtx } from '../editor/contextMenu.ts';
import { numerarMarcasEstruturais } from '../editor/marcasEstruturais.ts';
import { Properties } from './Properties.tsx';
import { ColumnTypeDialog } from './dialogs/ColumnTypeDialog.tsx';
import { BeamTypeDialog } from './dialogs/BeamTypeDialog.tsx';
import { FootingTypeDialog } from './dialogs/FootingTypeDialog.tsx';
import { PileTypeDialog } from './dialogs/PileTypeDialog.tsx';
import { SlabTypeDialog } from './dialogs/SlabTypeDialog.tsx';
import { FloorTypeDialog } from './dialogs/FloorTypeDialog.tsx';
import { WallTypeDialog } from './dialogs/WallTypeDialog.tsx';
import { DialogoExtra } from './dialogs/DialogoExtra.tsx';
import {
  IndicadorArmaduraPropria,
  abrirDialogoDoElemento,
  alterarRegrasArmaduraDosElementos,
  aplicarArmaduraAMesmoTipoComConfirmacao,
  copiarArmaduraDeOutroComConfirmacao,
  copiarArmaduraDoTipoDosElementos,
  tornarArmaduraPropriaDosElementos,
  usarArmaduraDoTipoDosElementos,
  type ElementoArmadura,
} from './SecaoArmaduraElemento.tsx';
import { ACTIONS } from './ribbon/actions.ts';
import { TAB_ESTRUTURA } from './ribbon/tabEstrutura.ts';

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
const OUTRA: ArmaduraDef = { papel: 'longitudinal', bitolaMm: 16, quantidade: 2 };
const NIVEIS = ['pt', 'en'] as const;

interface Cenario {
  s: ProjectStore;
  ids: Record<'column' | 'beam' | 'footing' | 'pile' | 'wall' | 'floor' | 'slab', string>;
  marcas: Record<'column' | 'beam' | 'footing' | 'pile' | 'wall' | 'floor' | 'slab', string>;
  fieldIds: Record<'column' | 'beam' | 'footing' | 'pile' | 'wall' | 'floor' | 'slab', string>;
}

function projetoComEstruturais(): Cenario {
  const s = new ProjectStore(createEmptyProject('props-sem-armadura'));
  const ct = Object.keys(columnTypeMap(s.project))[0]!;
  const bt = Object.keys(beamTypeMap(s.project))[0]!;
  const ft = Object.keys(footingTypeMap(s.project))[0]!;
  const pt = Object.keys(pileTypeMap(s.project))[0]!;
  const wt = Object.keys(s.project.wallTypes)[0]!;
  const fl = Object.keys(s.project.floorTypes)[0]!;
  const sl = Object.keys(s.project.slabTypes)[0]!;

  s.exec({ type: 'upsertColumnType', columnType: { ...columnTypeMap(s.project)[ct]!, armadura: [REGRA], recobrimentoMm: 30 } });
  s.exec({ type: 'upsertBeamType', beamType: { ...beamTypeMap(s.project)[bt]!, armadura: [REGRA] } });
  s.exec({ type: 'upsertFootingType', footingType: { ...footingTypeMap(s.project)[ft]!, armadura: [REGRA] } });
  s.exec({ type: 'upsertPileType', pileType: { ...pileTypeMap(s.project)[pt]!, armadura: [REGRA] } });
  s.exec({ type: 'upsertWallType', wallType: { ...s.project.wallTypes[wt]!, estrutural: true, armadura: [REGRA] } });
  s.exec({ type: 'upsertFloorType', floorType: { ...s.project.floorTypes[fl]!, estrutural: true, armadura: [REGRA] } });
  s.exec({ type: 'upsertSlabType', slabType: { ...s.project.slabTypes[sl]!, estrutural: true, armadura: [REGRA] } });

  const boundary = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: ct, levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: bt, levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 3, y: 1 }, marca: 'V1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f1', typeId: ft, levelId: 'lv_0', at: { x: 0, y: 2 }, marca: 'S1' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'pe1', typeId: pt, levelId: 'lv_0', at: { x: 1, y: 2 }, marca: 'E1' }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: wt, levelId: 'lv_0', a: { x: 0, y: 3 }, b: { x: 3, y: 3 }, marca: 'PA1' }) });
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'fl1', typeId: fl, levelId: 'lv_0', boundary, marca: 'PI1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl1', typeId: sl, levelId: 'lv_0', boundary, marca: 'LJ1' }) });
  // Um segundo elemento de cada tipo, com marca: a lista de origem só oferece o mesmo tipo e fica não vazia.
  const boundary2 = boundary.map((p) => ({ x: p.x + 4, y: p.y }));
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: ct, levelId: 'lv_0', at: { x: 4, y: 0 }, marca: 'P2' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b2', typeId: bt, levelId: 'lv_0', a: { x: 4, y: 1 }, b: { x: 7, y: 1 }, marca: 'V2' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f2', typeId: ft, levelId: 'lv_0', at: { x: 4, y: 2 }, marca: 'S2' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'pe2', typeId: pt, levelId: 'lv_0', at: { x: 5, y: 2 }, marca: 'E2' }) });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: wt, levelId: 'lv_0', a: { x: 4, y: 3 }, b: { x: 7, y: 3 }, marca: 'PA2' }) });
  s.exec({ type: 'addFloor', floor: makeFloor({ id: 'fl2', typeId: fl, levelId: 'lv_0', boundary: boundary2, marca: 'PI2' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'sl2', typeId: sl, levelId: 'lv_0', boundary: boundary2, marca: 'LJ2' }) });
  return {
    s,
    ids: { column: 'c1', beam: 'b1', footing: 'f1', pile: 'pe1', wall: 'w1', floor: 'fl1', slab: 'sl1' },
    marcas: { column: 'P1', beam: 'V1', footing: 'S1', pile: 'E1', wall: 'PA1', floor: 'PI1', slab: 'LJ1' },
    fieldIds: { column: 'col-mark', beam: 'bm-mark', footing: 'ft-mark', pile: 'pile-mark', wall: 'p-mark', floor: 'p-fmark', slab: 'p-smark' },
  };
}

const TODOS = ['column', 'beam', 'footing', 'pile', 'wall', 'floor', 'slab'] as const;

function selecionar(id: string): void {
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, selection: [id], dialog: null, dialogArg: null });
}

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useUi.setState({ dialog: null, dialogArg: null, selection: [], view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null });
  editor.load(createEmptyProject('teste.hestia.json'), 'teste.hestia.json');
});

describe('painel de propriedades sem bloco de armadura nos sete tipos', () => {
  it('não mostra textos/controles de armadura em pt nem en e mantém Marca em Dados de identidade', () => {
    const cen = projetoComEstruturais();
    editor.load(cen.s.project, 'props-sem-armadura.hestia.json');
    for (const lang of NIVEIS) {
      useI18n.setState({ lang });
      const grupo = lang === 'pt' ? 'Dados de identidade' : 'Identity Data';
      const rotuloMarca = lang === 'pt' ? 'Marca' : 'Mark';
      for (const tipo of TODOS) {
        selecionar(cen.ids[tipo]);
        const html = renderToStaticMarkup(createElement(Properties));
        expect(html, `${lang}:${tipo}`).toContain(`<summary>${grupo}</summary>`);
        expect(html, `${lang}:${tipo}`).toContain(rotuloMarca);
        expect(html, `${lang}:${tipo}`).toContain(`id="${cen.fieldIds[tipo]}"`);
        expect(html, `${lang}:${tipo}`).toContain(`value="${cen.marcas[tipo]}"`);
        expect(html, `${lang}:${tipo}`).not.toContain('arm-excecao-elemento');
        expect(html, `${lang}:${tipo}`).not.toContain('arm-el-modo');
        expect(html, `${lang}:${tipo}`).not.toContain('arm-propria-indicador');
        expect(html, `${lang}:${tipo}`).not.toContain('Numerar marcas');
        expect(html, `${lang}:${tipo}`).not.toContain('Number marks');
        expect(html, `${lang}:${tipo}`).not.toContain('Usar a do tipo');
        expect(html, `${lang}:${tipo}`).not.toContain('Armadura própria deste elemento');
        expect(html, `${lang}:${tipo}`).not.toContain('Copiar do tipo');
        expect(html, `${lang}:${tipo}`).not.toContain('Copiar de outro elemento');
        expect(html, `${lang}:${tipo}`).not.toContain('Aplicar a todos');
        expect(html, `${lang}:${tipo}`).not.toContain('Recobrimento padrão');
        expect(html, `${lang}:${tipo}`).not.toContain('arm-previa');
        expect(html, `${lang}:${tipo}`).not.toContain('Mostrar armaduras');
        expect(html, `${lang}:${tipo}`).not.toContain('Ocultar armaduras');
        expect(html, `${lang}:${tipo}`).not.toContain('>Armadura<');
        expect(html, `${lang}:${tipo}`).not.toContain('>Reinforcement<');
      }
    }
  });

  it('mostra só o indicador de uma linha quando o elemento tem armadura própria', () => {
    const cen = projetoComEstruturais();
    cen.s.exec({ type: 'updateElements', ids: ['c1'], patch: { armadura: [OUTRA] } });
    editor.load(cen.s.project, 'props-armadura-propria.hestia.json');
    const c1 = editor.project.elements.c1 as Column;
    selecionar('c1');
    const html = renderToStaticMarkup(createElement(Properties));
    expect(html).toContain('data-testid="arm-propria-indicador"');
    expect(html).toContain('Armadura própria (editar tipo)');
    expect(html).not.toContain('Usar a do tipo');
    expect(html).not.toContain('Copiar do tipo');
    expect(html).not.toContain('Copiar de outro elemento');
    expect(html).not.toContain('Aplicar a todos');
    expect(html).not.toContain('Numerar marcas');
    expect(html).not.toContain('arm-previa');
    const semPropria = renderToStaticMarkup(createElement(IndicadorArmaduraPropria, { elemento: c1 }));
    expect(semPropria).toContain('arm-propria-indicador');
    expect(renderToStaticMarkup(createElement(IndicadorArmaduraPropria, { elemento: null }))).toBe('');
    expect(renderToStaticMarkup(createElement(IndicadorArmaduraPropria, { elemento: cen.s.project.elements.b1 as ElementoArmadura }))).toBe('');
  });

  it('abrir a exceção pelo indicador leva o elemento selecionado ao diálogo do tipo', () => {
    const cen = projetoComEstruturais();
    editor.load(cen.s.project, 'props-abrir.hestia.json');
    const esperado: Record<typeof TODOS[number], string> = {
      column: 'columnType', beam: 'beamType', footing: 'footingType', pile: 'pileType', wall: 'wallType', floor: 'floorType', slab: 'slabType',
    };
    for (const tipo of TODOS) {
      const el = cen.s.project.elements[cen.ids[tipo]] as ElementoArmadura;
      abrirDialogoDoElemento(el);
      expect(useUi.getState().dialog, tipo).toBe(esperado[tipo]);
      expect(decodificarDialogoDeTipo(useUi.getState().dialogArg), tipo).toEqual({ typeId: el.typeId, elementoId: el.id });
    }
  });
});

describe('fluidez: painel sem armadura em projeto grande', () => {
  it('selecionar cada tipo não muta nem recria os outros elementos e fica no teto de tempo', () => {
    const cen = projetoComEstruturais();
    const boundary = [{ x: 0, y: 0 }, { x: 2, y: 0 }, { x: 2, y: 2 }, { x: 0, y: 2 }];
    const ct = Object.keys(columnTypeMap(cen.s.project))[0]!;
    const bt = Object.keys(beamTypeMap(cen.s.project))[0]!;
    const ft = Object.keys(footingTypeMap(cen.s.project))[0]!;
    const pt = Object.keys(pileTypeMap(cen.s.project))[0]!;
    const wt = Object.keys(cen.s.project.wallTypes)[0]!;
    const fl = Object.keys(cen.s.project.floorTypes)[0]!;
    const sl = Object.keys(cen.s.project.slabTypes)[0]!;
    for (let i = 0; i < 40; i++) {
      cen.s.exec({ type: 'addColumn', column: makeColumn({ id: `gc${i}`, typeId: ct, levelId: 'lv_0', at: { x: i, y: 0 }, marca: `PX${i}` }) });
      cen.s.exec({ type: 'addBeam', beam: makeBeam({ id: `gb${i}`, typeId: bt, levelId: 'lv_0', a: { x: i, y: 1 }, b: { x: i + 1, y: 1 }, marca: `VX${i}` }) });
      cen.s.exec({ type: 'addFooting', footing: makeFooting({ id: `gf${i}`, typeId: ft, levelId: 'lv_0', at: { x: i, y: 2 }, marca: `SX${i}` }) });
      cen.s.exec({ type: 'addPile', pile: makePile({ id: `gp${i}`, typeId: pt, levelId: 'lv_0', at: { x: i, y: 3 }, marca: `EX${i}` }) });
      cen.s.exec({ type: 'addWall', wall: makeWall({ id: `gw${i}`, typeId: wt, levelId: 'lv_0', a: { x: i, y: 4 }, b: { x: i + 1, y: 4 }, marca: `PAX${i}` }) });
      cen.s.exec({ type: 'addFloor', floor: makeFloor({ id: `gfl${i}`, typeId: fl, levelId: 'lv_0', boundary, marca: `PIX${i}` }) });
      cen.s.exec({ type: 'addSlab', slab: makeSlab({ id: `gsl${i}`, typeId: sl, levelId: 'lv_0', boundary, marca: `LJX${i}` }) });
    }
    editor.load(cen.s.project, 'props-grande.hestia.json');
    const antes = editor.project;
    const t0 = performance.now();
    for (const tipo of TODOS) {
      selecionar(cen.ids[tipo]);
      const html = renderToStaticMarkup(createElement(Properties));
      expect(html).toContain('Dados de identidade');
    }
    const dt = performance.now() - t0;
    expect(editor.project).toBe(antes);
    expect(Object.values(editor.project.elements).every((e) => e === antes.elements[e.id])).toBe(true);
    expect(dt).toBeLessThan(3000);
    console.log(`[fluidez] propriedades dos 7 tipos em projeto com ${Object.keys(antes.elements).length} elementos: ${dt.toFixed(1)} ms`);
  });
});

describe('diálogo Editar tipo aberto do elemento mostra a exceção de armadura', () => {
  const dialogos: Array<{ tipo: typeof TODOS[number]; el: (typeId: string, elementoId?: Id) => ReactElement }> = [
    { tipo: 'column', el: (typeId, elementoId) => <ColumnTypeDialog typeId={typeId} elementoId={elementoId} /> },
    { tipo: 'beam', el: (typeId, elementoId) => <BeamTypeDialog typeId={typeId} elementoId={elementoId} /> },
    { tipo: 'footing', el: (typeId, elementoId) => <FootingTypeDialog typeId={typeId} elementoId={elementoId} /> },
    { tipo: 'pile', el: (typeId, elementoId) => <PileTypeDialog typeId={typeId} elementoId={elementoId} /> },
    { tipo: 'wall', el: (typeId, elementoId) => createElement(WallTypeDialog, { typeId, elementoId }) },
    { tipo: 'floor', el: (typeId, elementoId) => createElement(FloorTypeDialog, { typeId, elementoId }) },
    { tipo: 'slab', el: (typeId, elementoId) => createElement(SlabTypeDialog, { typeId, elementoId }) },
  ];

  it('com elemento mostra Exceção neste elemento; só pelo tipo não mostra', () => {
    const cen = projetoComEstruturais();
    editor.load(cen.s.project, 'props-dialogo.hestia.json');
    for (const d of dialogos) {
      const typeId = (cen.s.project.elements[cen.ids[d.tipo]] as { typeId: string }).typeId;
      const comElemento = renderToStaticMarkup(d.el(typeId, cen.ids[d.tipo]));
      expect(comElemento, d.tipo).toContain('Exceção neste elemento');
      expect(comElemento, d.tipo).toContain('data-testid="arm-excecao-elemento"');
      expect(comElemento, d.tipo).toContain('Usar a do tipo');
      expect(comElemento, d.tipo).toContain('Própria');
      expect(comElemento, d.tipo).toContain('Copiar do tipo');
      expect(comElemento, d.tipo).toContain('Copiar de outro elemento');
      expect(comElemento, d.tipo).toContain('Aplicar a todos os elementos com o mesmo tipo');

      const soTipo = renderToStaticMarkup(d.el(typeId));
      expect(soTipo, d.tipo).not.toContain('Exceção neste elemento');
      expect(soTipo, d.tipo).not.toContain('arm-excecao-elemento');
    }
  });

  it('DialogoExtra decodifica o argumento com elemento e mantém o tipo sozinho sem a seção', () => {
    const cen = projetoComEstruturais();
    editor.load(cen.s.project, 'props-dialogo-extra.hestia.json');
    const typeId = (cen.s.project.elements.c1 as Column).typeId;
    const comEl = renderToStaticMarkup(createElement(DialogoExtra, { kind: 'columnType', arg: `${typeId}|c1` }));
    expect(comEl).toContain('Exceção neste elemento');
    const soTipo = renderToStaticMarkup(createElement(DialogoExtra, { kind: 'columnType', arg: typeId }));
    expect(soTipo).not.toContain('Exceção neste elemento');
  });
});

describe('exceção por elemento: própria, copiar, aplicar a todos e desfazer', () => {
  function cenario(): ProjectStore {
    const s = new ProjectStore(createEmptyProject('excecao-armadura'));
    const ct = Object.keys(columnTypeMap(s.project))[0]!;
    const outro = Object.keys(columnTypeMap(s.project)).find((k) => k !== ct)!;
    s.exec({ type: 'upsertColumnType', columnType: { ...columnTypeMap(s.project)[ct]!, armadura: [REGRA], recobrimentoMm: 30 } });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: ct, levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: ct, levelId: 'lv_0', at: { x: 2, y: 0 }, marca: 'P2' }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c3', typeId: outro, levelId: 'lv_0', at: { x: 4, y: 0 }, marca: 'P3' }) });
    editor.load(s.project, 'excecao-armadura.hestia.json');
    return s;
  }

  const elem = (id: string): ElementoArmadura => editor.project.elements[id] as ElementoArmadura;

  it('Própria copia as regras do tipo, desfazer restaura e refazer reaplica', () => {
    cenario();
    tornarArmaduraPropriaDosElementos([elem('c1')]);
    const c1 = editor.project.elements.c1 as Column;
    expect(c1.armadura).toEqual([REGRA]);
    expect(c1.recobrimentoMm).toBe(30);
    alterarRegrasArmaduraDosElementos([elem('c1')], [OUTRA]);
    expect((editor.project.elements.c1 as Column).armadura).toEqual([OUTRA]);
    editor.store.undo();
    expect((editor.project.elements.c1 as Column).armadura).toEqual([REGRA]);
    editor.store.undo();
    expect((editor.project.elements.c1 as Column).armadura).toBeUndefined();
    editor.store.redo();
    expect((editor.project.elements.c1 as Column).armadura).toEqual([REGRA]);
  });

  it('Copiar do tipo e Usar a do tipo alteram só o elemento e são desfazíveis', () => {
    cenario();
    editor.store.exec({ type: 'setElementArmadura', ids: ['c2'], armadura: [OUTRA], recobrimentoMm: 45 });
    copiarArmaduraDoTipoDosElementos([elem('c2')]);
    expect((editor.project.elements.c2 as Column).armadura).toEqual([REGRA]);
    expect((editor.project.elements.c2 as Column).recobrimentoMm).toBe(30);
    usarArmaduraDoTipoDosElementos(['c2']);
    expect((editor.project.elements.c2 as Column).armadura).toBeUndefined();
    expect((editor.project.elements.c2 as Column).recobrimentoMm).toBeUndefined();
    editor.store.undo();
    expect((editor.project.elements.c2 as Column).armadura).toEqual([REGRA]);
  });

  it('Copiar de outro elemento pede confirmação com a origem e copia regras/recobrimento', async () => {
    cenario();
    editor.store.exec({ type: 'setElementArmadura', ids: ['c1'], armadura: [OUTRA], recobrimentoMm: 50 });
    const p = copiarArmaduraDeOutroComConfirmacao([elem('c2')], elem('c1'));
    expect(pedidoConfirmacao()).toContain('P1');
    expect(pedidoConfirmacao()).toContain('1');
    responderConfirmacao(true);
    await expect(p).resolves.toBe(true);
    expect((editor.project.elements.c2 as Column).armadura).toEqual([OUTRA]);
    expect((editor.project.elements.c2 as Column).recobrimentoMm).toBe(50);
    editor.store.undo();
    expect((editor.project.elements.c2 as Column).armadura).toBeUndefined();
  });

  it('Aplicar a todos do mesmo tipo confirma a contagem, copia só para o mesmo tipo e desfaz em um passo', async () => {
    cenario();
    editor.store.exec({ type: 'setElementArmadura', ids: ['c1'], armadura: [OUTRA], recobrimentoMm: 40 });
    const p = aplicarArmaduraAMesmoTipoComConfirmacao(elem('c1'));
    expect(pedidoConfirmacao()).toContain('2');
    responderConfirmacao(true);
    await expect(p).resolves.toBe(true);
    expect((editor.project.elements.c1 as Column).armadura).toEqual([OUTRA]);
    expect((editor.project.elements.c2 as Column).armadura).toEqual([OUTRA]);
    expect((editor.project.elements.c2 as Column).recobrimentoMm).toBe(40);
    expect((editor.project.elements.c3 as Column).armadura).toBeUndefined();
    editor.store.undo();
    expect((editor.project.elements.c1 as Column).armadura).toEqual([OUTRA]);
    expect((editor.project.elements.c2 as Column).armadura).toBeUndefined();
  });
});

describe('Numerar marcas da estrutura fica na faixa Estrutura > Detalhamento e no menu de contexto', () => {
  it('a ação está no painel Detalhamento e numera as marcas estruturais vazias com desfazer', () => {
    const painel = TAB_ESTRUTURA.panels.find((p) => p.id === 'est-detalhamento')!;
    expect(painel.items.some((it) => it.kind === 'action' && it.action === 'numerarMarcasEstruturais')).toBe(true);
    const s = new ProjectStore(createEmptyProject('marcas'));
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 } }) });
    s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 } }) });
    editor.load(s.project, 'marcas.hestia.json');
    useUi.setState({ selection: [] });
    ACTIONS.numerarMarcasEstruturais.run();
    expect((editor.project.elements.c1 as Column).marca).toBe('P1');
    expect((editor.project.elements.c2 as Column).marca).toBe('P2');
    editor.store.undo();
    expect((editor.project.elements.c1 as Column).marca).toBeUndefined();
    expect(numerarMarcasEstruturais(editor.project, ['c1'])).toBe(2);
  });

  it('o menu de contexto oferece Numerar marcas quando há seleção estrutural', () => {
    const base: ContextMenuCtx = {
      view: 'plan', tool: 'select', selectionKinds: ['column'], hasSelection: true, singleType: true, recent: [], last: null,
      canSelectPrevious: false, propsOpen: true, browserOpen: false, lang: 'pt', reveal: false, singleCategory: null,
      hasHidden: false, hasClip: false, canCopy: false, structuralSelection: true,
    };
    const m = buildContextMenu(base);
    const item = m.find((e) => e.id === 'numerarMarcasEstruturais');
    expect(item?.label).toBe('Numerar marcas');
    expect(buildContextMenu({ ...base, structuralSelection: false }).some((e) => e.id === 'numerarMarcasEstruturais')).toBe(false);
  });
});
