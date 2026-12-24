import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  makeSlab,
  makeStair,
} from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Properties } from './Properties.tsx';
import { SlabTypeDialog } from './dialogs/SlabTypeDialog.tsx';
import { opcoesOrigemArmadura } from './SecaoArmaduraElemento.tsx';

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

const aqui = dirname(fileURLToPath(import.meta.url));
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

function projetoComPecas(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('props-final-031'));
  s.project.materials.mat_concreto!.name = 'CONCRETO-FINAL';
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 0, y: 0 }, height: 3, marca: 'P1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 1 }, b: { x: 4, y: 1 }, marca: 'V1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 's1', typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x: 2, y: 2 }, marca: 'S1' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'b1', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 4, y: 2 }, marca: 'B1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET, marca: 'LJ1' }) });
  s.exec({ type: 'addStair', stair: makeStair({ id: 'st1', typeId: 'stt_monolitica', levelId: 'lv_0', mark: 'ESC-01' }) });
  return s;
}

function blocoDoGrupo(out: string, titulo: string): string {
  const i = out.indexOf(`<summary>${titulo}</summary>`);
  expect(i, titulo).toBeGreaterThanOrEqual(0);
  const inicio = out.lastIndexOf('<details', i);
  const fim = out.indexOf('</details>', i);
  return out.slice(inicio, fim + '</details>'.length);
}

describe('ajuste final: grupos e linhas do painel no mesmo padrão', () => {
  it('DadosPecaEstrutural usa Group e Row do painel, sem Secao/LinhaCampo do kit', () => {
    const fonte = readFileSync(join(aqui, 'DadosPecaEstrutural.tsx'), 'utf8');
    expect(fonte).toMatch(/import\s*\{\s*Group,\s*Row\s*\}\s*from\s*'\.\/fields\.tsx'/);
    expect(fonte).not.toContain('LinhaCampo');
    expect(fonte).not.toContain('Secao');
  });

  it('viga, pilar, laje, sapata, bloco e escada: todo grupo é pgroup e toda linha é prow, com o selo tipo na linha', () => {
    const s = projetoComPecas();
    editor.load(s.project, 'props-final-grupos.hestia.json');
    for (const id of ['v1', 'c1', 'l1', 's1', 'b1', 'st1']) {
      selecionar([id]);
      const out = html();
      expect(out, id).not.toContain('kit-secao');
      expect(out, id).not.toContain('kit-linha');
      const grupos = out.match(/<details\b[^>]*>/g) ?? [];
      expect(grupos.length, id).toBeGreaterThan(0);
      for (const g of grupos) expect(g, id).toMatch(/^<details class="pgroup"/);
      expect(out, id).toMatch(/<div class="prow"><label[^>]*>Material<span class="tmark"[^>]*>tipo<\/span><\/label><div><span class="val">CONCRETO-FINAL<\/span><\/div><\/div>/);
      const tipoMaterial = blocoDoGrupo(out, 'Tipo, dimensões e material');
      expect(tipoMaterial, id).toMatch(/^<details class="pgroup"/);
      expect(tipoMaterial, id).toContain('<div class="prow">');
      expect(tipoMaterial, id).toMatch(/<span class="tmark"[^>]*>tipo<\/span>/);
      const vinculo = blocoDoGrupo(out, 'Vínculo com a armadura');
      expect(vinculo, id).toMatch(/^<details class="pgroup"/);
      expect(vinculo, id).toMatch(/<div class="prow"><label[^>]*>Armadura do elemento<\/label><div><span class="val">/);
    }
  });
});

function projetoDeOrigem(comOutraLaje: boolean): ProjectStore {
  const s = new ProjectStore(createEmptyProject('origem-mesmo-tipo'));
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET, marca: 'LJ1' }) });
  if (comOutraLaje) s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l2', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET.map((p) => ({ x: p.x + 6, y: p.y })), marca: 'LJ2' }) });
  s.exec({ type: 'addFooting', footing: makeFooting({ id: 'b1', typeId: 'ft_bloco_80x80', levelId: 'lv_0', at: { x: 0, y: 4 }, marca: 'B1' }) });
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 5 }, b: { x: 3, y: 5 }, marca: 'V1' }) });
  s.exec({ type: 'addColumn', column: makeColumn({ id: 'c1', typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x: 4, y: 5 }, marca: 'P1' }) });
  return s;
}

describe('ajuste final: elemento de origem da armadura só do mesmo tipo', () => {
  it('laje oferece só outras lajes, nunca o próprio elemento nem bloco/viga/pilar', () => {
    const s = projetoDeOrigem(true);
    editor.load(s.project, 'origem-mesmo-tipo.hestia.json');
    const opcoes = opcoesOrigemArmadura(s.project, ['l1']);
    expect(opcoes.map((o) => o.rotulo)).toEqual(['LJ2']);
    expect(opcoes[0]!.origem.kind).toBe('slab');
    const out = renderToStaticMarkup(createElement(SlabTypeDialog, { typeId: 'ls_mac12', elementoId: 'l1' }));
    const sel = /<select[^>]*id="slb-excecao-origem"[^>]*>[\s\S]*?<\/select>/.exec(out)?.[0] ?? '';
    expect(sel).toContain('value="l2"');
    expect(sel).toContain('>LJ2<');
    expect(sel).not.toContain('value="l1"');
    expect(sel).not.toContain('B1');
    expect(sel).not.toContain('>V1<');
    expect(sel).not.toContain('>P1<');
    expect(sel).not.toMatch(/\bdisabled=""/);
  });

  it('sem outro do mesmo tipo, a lista fica desligada com a frase curta', () => {
    const s = projetoDeOrigem(false);
    editor.load(s.project, 'origem-mesmo-tipo-vazio.hestia.json');
    expect(opcoesOrigemArmadura(s.project, ['l1'])).toEqual([]);
    const out = renderToStaticMarkup(createElement(SlabTypeDialog, { typeId: 'ls_mac12', elementoId: 'l1' }));
    const sel = /<select[^>]*id="slb-excecao-origem"[^>]*>[\s\S]*?<\/select>/.exec(out)?.[0] ?? '';
    expect(sel).toContain('disabled=""');
    expect(out).toContain(I18N.pt.arm_elem_sem_outro);
    expect(sel).not.toContain('B1');
    expect(sel).not.toContain('option');
  });

  it('textos do elemento de origem seguem nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as Record<string, string>;
      expect(dic.arm_elem_origem, lang).toBeTruthy();
      expect(dic.arm_elem_sem_outro, lang).toBeTruthy();
      expect(dic.str_pgrp_type_material, lang).toBeTruthy();
      expect(dic.str_pgrp_reinforcement_link, lang).toBeTruthy();
    }
  });
});
