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
  makeFloor,
  makeFooting,
  makePile,
  makeSlab,
  makeStair,
  type Column,
  type Floor,
  type Stair,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { marcaDoElementoDetalhavel } from '../editor/detalhamentoEstrutural.ts';
import { Properties } from './Properties.tsx';
import { OutlineGroup, applyOutlineReferenceChoice, outlineReferenceOf, type OutlineHolder } from './OutlineGroup.tsx';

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

const MATERIAL = 'CONCRETO-AJUSTE';
const RET = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];

interface Cenario {
  s: ProjectStore;
  pares: Record<'column' | 'beam' | 'footing' | 'pile' | 'slab' | 'stair', [string, string]>;
  marca: Record<'column' | 'beam' | 'footing' | 'pile' | 'slab', [string, string]>;
  campo: Record<'column' | 'beam' | 'footing' | 'pile' | 'slab' | 'stair', string>;
  prefixo: Record<'column' | 'beam' | 'footing' | 'pile' | 'slab' | 'stair', string>;
  tipo: Record<'column' | 'beam' | 'footing' | 'pile' | 'slab' | 'stair', string>;
}

function cenario(): Cenario {
  const s = new ProjectStore(createEmptyProject('ajustes-estruturais'));
  s.project.materials.mat_concreto!.name = MATERIAL;
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'P1', mark: 'ANTIGO-P1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c2', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 2, y: 0 }, marca: 'P2', mark: 'ANTIGO-P2' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 4, y: 1 }, marca: 'V1', mark: 'ANTIGO-V1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b2', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 2 }, b: { x: 4, y: 2 }, marca: 'V2', mark: 'ANTIGO-V2' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 0, y: 0 }, marca: 'S1', mark: 'ANTIGO-S1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'f2', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 2, y: 0 }, marca: 'S2', mark: 'ANTIGO-S2' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'e1', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 0, y: 2 }, length: 4, marca: 'E1', mark: 'ANTIGO-E1' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'e2', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 1, y: 2 }, length: 6, marca: 'E2', mark: 'ANTIGO-E2' }) });
  s.exec({ type: 'addPile', pile: makePile({ id: 'e3', typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: 2, y: 2 }, length: 4, marca: 'E3', mark: 'ANTIGO-E3' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET, marca: 'LJ1', mark: 'ANTIGO-LJ1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l2', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET.map((p) => ({ x: p.x + 6, y: p.y })), marca: 'LJ2', mark: 'ANTIGO-LJ2' }) });
  s.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: 'stt_monolitica', levelId: 'lv_0', mark: 'ESC-01' }) });
  s.exec({ type: 'addStair', stair: makeStair({ id: 'st2', typeId: 'stt_monolitica', levelId: 'lv_0', mark: 'ESC-02' }) });
  return {
    s,
    pares: { column: ['c1', 'c2'], beam: ['b1', 'b2'], footing: ['f1', 'f2'], pile: ['e1', 'e2'], slab: ['l1', 'l2'], stair: ['st1', 'st2'] },
    marca: { column: ['P1', 'P2'], beam: ['V1', 'V2'], footing: ['S1', 'S2'], pile: ['E1', 'E2'], slab: ['LJ1', 'LJ2'] },
    campo: { column: 'col-mark', beam: 'bm-mark', footing: 'ft-mark', pile: 'pile-mark', slab: 'p-smark', stair: 'p-smk' },
    prefixo: { column: 'column', beam: 'beam', footing: 'footing', pile: 'pile', slab: 'slab', stair: 'stair' },
    tipo: {
      column: s.project.columnTypes!['ct_conc_20x40']!.name,
      beam: s.project.beamTypes!['bt_conc_15x40']!.name,
      footing: s.project.footingTypes!['ft_iso_100x100']!.name,
      pile: 'Estaca de Concreto Ø30 cm',
      slab: s.project.slabTypes['ls_mac12']!.name,
      stair: s.project.stairTypes['stt_monolitica']!.name,
    },
  };
}

function selecionar(ids: string[]): void {
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, selection: ids, dialog: null, dialogArg: null, direcaoPick: null });
}

const html = (): string => renderToStaticMarkup(createElement(Properties));
const contar = (texto: string, trecho: string): number => texto.split(trecho).length - 1;

beforeEach(() => {
  useI18n.setState({ lang: 'pt' });
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, selection: [], dialog: null, dialogArg: null, direcaoPick: null });
  editor.load(createEmptyProject('teste.hestia.json'), 'teste.hestia.json');
});

describe('ajustes do painel das peças estruturais: identificação única', () => {
  const tipos = ['column', 'beam', 'footing', 'pile', 'slab', 'stair'] as const;

  it('seleção simples: um campo de identificação perto do topo, gravando a marca (ou o mark da escada)', () => {
    const c = cenario();
    editor.load(c.s.project, 'ajustes-identidade-simples.hestia.json');
    for (const tipo of tipos) {
      const [id] = c.pares[tipo];
      selecionar([id]);
      const out = html();
      const campo = c.campo[tipo];
      const esperado = tipo === 'stair' ? 'ESC-01' : c.marca[tipo][0];
      expect(contar(out, `id="${campo}"`), tipo).toBe(1);
      expect(out, tipo).not.toContain(`id="${c.prefixo[tipo]}-nome"`);
      expect(out, tipo).not.toContain('id="stair-nome"');
      expect(out, tipo).not.toContain('>Nome<');
      expect(out, tipo).toContain(`value="${esperado}"`);
      expect(out.indexOf(`id="${campo}"`), tipo).toBeLessThan(out.indexOf('Tipo, dimensões e material'));
      expect((editor.project.elements[id] as { mark?: string }).mark, tipo).toBe(tipo === 'stair' ? esperado : `ANTIGO-${esperado}`);
      if (tipo !== 'stair') expect(marcaDoElementoDetalhavel(editor.project.elements[id] as Column, editor.project), tipo).toBe(esperado);
      else expect(marcaDoElementoDetalhavel(editor.project.elements[id] as Stair, editor.project), tipo).toBe(esperado);
    }
  });

  it('seleção múltipla: continua um só campo de identificação, sem Nome repetido', () => {
    const c = cenario();
    editor.load(c.s.project, 'ajustes-identidade-multipla.hestia.json');
    for (const tipo of tipos) {
      const ids = [...c.pares[tipo]];
      selecionar(ids);
      const out = html();
      const campo = c.campo[tipo];
      expect(contar(out, `id="${campo}"`), tipo).toBe(1);
      expect(out, tipo).not.toContain(`id="${c.prefixo[tipo]}-nome"`);
      expect(out, tipo).not.toContain('id="stair-nome"');
      expect(out, tipo).not.toContain('>Nome<');
      expect(out.indexOf(`id="${campo}"`), tipo).toBeLessThan(out.indexOf('Tipo, dimensões e material'));
      for (const id of ids) {
        const el = editor.project.elements[id] as { mark?: string };
        expect(el.mark, `${tipo}:${id}`).toBe(tipo === 'stair' ? (id === 'st1' ? 'ESC-01' : 'ESC-02') : `ANTIGO-${c.marca[tipo][id.endsWith('1') ? 0 : 1]}`);
      }
    }
  });
});

describe('ajustes do painel das peças estruturais: sem dado repetido', () => {
  const tipos = ['column', 'beam', 'footing', 'pile', 'slab', 'stair'] as const;

  it('seleção simples: tipo só no cabeçalho, material uma vez e espessura da laje uma vez', () => {
    const c = cenario();
    editor.load(c.s.project, 'ajustes-repetido-simples.hestia.json');
    for (const tipo of tipos) {
      const [id] = c.pares[tipo];
      selecionar([id]);
      const out = html();
      expect(contar(out, `>${c.tipo[tipo]}<`), `${tipo}:tipo`).toBe(1);
      expect(contar(out, `>${MATERIAL}<`), `${tipo}:material`).toBe(1);
      if (tipo === 'slab') {
        expect(contar(out, '>Espessura total<'), 'slab:espessura').toBe(1);
      }
      if (tipo === 'pile') {
        expect(contar(out, '>Diâmetro<'), 'pile:diâmetro').toBe(1);
        expect(out, 'pile').not.toContain('<summary>Dimensões</summary>');
      }
    }
  });

  it('seleção múltipla: tipo, material e dimensões também não se repetem', () => {
    const c = cenario();
    editor.load(c.s.project, 'ajustes-repetido-multipla.hestia.json');
    for (const tipo of tipos) {
      selecionar([...c.pares[tipo]]);
      const out = html();
      expect(contar(out, `>${c.tipo[tipo]}<`), `${tipo}:tipo`).toBe(1);
      expect(contar(out, `>${MATERIAL}<`), `${tipo}:material`).toBe(1);
      if (tipo === 'slab') {
        expect(contar(out, '>Espessura total<'), 'slab:espessura').toBe(1);
      }
      if (tipo === 'pile') {
        expect(contar(out, '>Diâmetro<'), 'pile:diâmetro').toBe(1);
        expect(out, 'pile').not.toContain('<summary>Dimensões</summary>');
      }
    }
  });
});

describe('ajustes do painel das peças estruturais: comprimento variado da estaca', () => {
  const trechoComprimento = (out: string): string => {
    const i = out.indexOf('Comprimento');
    return i >= 0 ? out.slice(i, i + 700) : '';
  };

  it('seleção simples mostra o comprimento formatado', () => {
    const c = cenario();
    editor.load(c.s.project, 'ajustes-estaca-simples.hestia.json');
    selecionar(['e1']);
    const out = html();
    expect(trechoComprimento(out)).toContain('>4,00 m<');
    expect(trechoComprimento(out)).not.toContain('>variados<');
  });

  it('seleção múltipla com comprimentos diferentes diz variados; iguais mostra o valor comum', () => {
    const c = cenario();
    editor.load(c.s.project, 'ajustes-estaca-multipla.hestia.json');
    selecionar(['e1', 'e2']);
    const diferentes = html();
    expect(trechoComprimento(diferentes)).toContain(`>${I18N.pt.prd_opt_varied}<`);
    expect(trechoComprimento(diferentes)).not.toContain('>4,00 m<');

    selecionar(['e1', 'e3']);
    const iguais = html();
    expect(trechoComprimento(iguais)).toContain('>4,00 m<');
    expect(trechoComprimento(iguais)).not.toContain(`>${I18N.pt.prd_opt_varied}<`);
  });
});

describe('ajustes do painel das peças estruturais: opção mista do contorno', () => {
  function comFloors(): ProjectStore {
    const s = new ProjectStore(createEmptyProject('contorno-ajustes'));
    const boundary = [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }];
    s.exec({ type: 'addFloor', floor: makeFloor({ id: 'fl1', typeId: 'ft_ceram', levelId: 'lv_0', boundary, outlineSource: { mode: 'walls-finish', seed: { x: 1, y: 1 }, linked: true } }) });
    s.exec({ type: 'addFloor', floor: makeFloor({ id: 'fl2', typeId: 'ft_ceram', levelId: 'lv_0', boundary, outlineSource: { mode: 'walls-core', seed: { x: 1, y: 1 }, linked: true, reference: 'top' } }) });
    return s;
  }

  it('seleção simples: escolher a opção vazia não altera nada; base/topo seguem alterando', () => {
    const s = comFloors();
    const antes = s.project;
    applyOutlineReferenceChoice(s, ['fl1'], '');
    expect(s.project).toBe(antes);
    expect((s.project.elements.fl1 as Floor).outlineSource?.reference).toBeUndefined();
    applyOutlineReferenceChoice(s, ['fl1'], 'top');
    expect((s.project.elements.fl1 as Floor).outlineSource?.reference).toBe('top');
    s.undo();
    expect((s.project.elements.fl1 as Floor).outlineSource?.reference).toBeUndefined();
  });

  it('seleção múltipla mista: "—" aparece, pode ser escolhida e não muda nem cria desfazer', () => {
    const s = comFloors();
    const els = ['fl1', 'fl2'].map((id) => s.project.elements[id] as Floor);
    expect(outlineReferenceOf(els as OutlineHolder[])).toBeNull();
    const out = renderToStaticMarkup(createElement(OutlineGroup, { elements: els }));
    expect(out).toContain('id="p-outline-ref"');
    expect(out).toMatch(/<option value=""[^>]*>—<\/option>/);
    expect(out).not.toMatch(/<option value=""[^>]*disabled/);

    const antes = s.project;
    applyOutlineReferenceChoice(s, ['fl1', 'fl2'], '');
    expect(s.project).toBe(antes);
    expect((s.project.elements.fl1 as Floor).outlineSource?.reference).toBeUndefined();
    expect((s.project.elements.fl2 as Floor).outlineSource?.reference).toBe('top');
    // Indefinido/vazio também não altera quando chamado pelo comando direto.
    applyOutlineReferenceChoice(s, ['fl1', 'fl2'], 'outro');
    expect(s.project).toBe(antes);

    applyOutlineReferenceChoice(s, ['fl1', 'fl2'], 'top');
    expect((s.project.elements.fl1 as Floor).outlineSource?.reference).toBe('top');
    expect((s.project.elements.fl2 as Floor).outlineSource?.reference).toBe('top');
    s.undo();
    expect((s.project.elements.fl1 as Floor).outlineSource?.reference).toBeUndefined();
    expect((s.project.elements.fl2 as Floor).outlineSource?.reference).toBe('top');
  });
});

describe('fluidez do painel ajustado em projeto grande', () => {
  it('selecionar simples e múltiplo não recria nem recalcula os outros elementos e fica no teto de tempo', () => {
    const s = new ProjectStore(createEmptyProject('ajustes-grande'));
    for (let i = 0; i < 30; i++) {
      s.exec({ type: 'addColumn', column: makeColumn({ id: `gc${i}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: i, y: 0 }, marca: `P${i + 1}` }) });
      s.exec({ type: 'addBeam', beam: makeBeam({ id: `gb${i}`, typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: i, y: 1 }, b: { x: i + 1, y: 1 }, marca: `V${i + 1}` }) });
      s.exec({ type: 'addFooting', footing: makeFooting({ id: `gf${i}`, typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: i, y: 2 }, marca: `S${i + 1}` }) });
      s.exec({ type: 'addPile', pile: makePile({ id: `ge${i}`, typeId: 'pt_conc_30', levelId: 'lv_0', at: { x: i, y: 3 }, length: 4 + (i % 2), marca: `E${i + 1}` }) });
      s.exec({ type: 'addSlab', slab: makeSlab({ id: `gl${i}`, typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET.map((p) => ({ x: p.x + i * 5, y: p.y })), marca: `LJ${i + 1}` }) });
      s.exec({ type: 'addStair', stair: makeStair({ id: `gs${i}`, typeId: 'stt_monolitica', levelId: 'lv_0', mark: `ESC-${i + 1}` }) });
    }
    editor.load(s.project, 'ajustes-grande.hestia.json');
    const antes = editor.project;
    const refs = new Map(Object.entries(antes.elements).map(([id, el]) => [id, el]));
    const t0 = performance.now();
    for (let i = 0; i < 30; i += 29) {
      const par = i === 0 ? 1 : 28;
      for (const ids of [['gc' + i], ['gb' + i], ['gf' + i], ['ge' + i], ['gl' + i], ['gs' + i], ['gc' + i, 'gc' + par], ['ge' + i, 'ge' + par]]) {
        selecionar(ids);
        const out = html();
        expect(out).toContain('Tipo, dimensões e material');
      }
    }
    const dt = performance.now() - t0;
    expect(editor.project).toBe(antes);
    for (const [id, el] of refs) expect(editor.project.elements[id], id).toBe(el);
    expect(dt).toBeLessThan(4000);
    console.log(`[fluidez] painel das peças estruturais (${Object.keys(antes.elements).length} elementos, simples e múltipla): ${dt.toFixed(1)} ms`);
  });
});
