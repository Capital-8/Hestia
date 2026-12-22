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

import { ProjectStore, createEmptyProject, makeBeam, makeSlab, type DirecaoArmaduraLaje } from '@hestia/model';
import { editor } from '../editor/controller.ts';
import { I18N, useI18n } from '../editor/i18n.ts';
import { useUi } from '../editor/state.ts';
import { Properties } from './Properties.tsx';
import { grausDoCampoAngulo } from './SlabProperties.tsx';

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
const texto = (key: keyof typeof I18N.pt): string => String(I18N.pt[key]);

function cenario(direcaoArmadura?: DirecaoArmaduraLaje): void {
  const s = new ProjectStore(createEmptyProject());
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'v', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 6, y: 0 }, marca: 'V1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 's', typeId: 'ls_mac12', levelId: 'lv_0', boundary: RET, marca: 'L1', ...(direcaoArmadura ? { direcaoArmadura } : {}) }) });
  editor.load(s.project, 'laje-painel.hestia.json');
  useUi.setState({ view: 'plan', planKind: 'floor', levelId: 'lv_0', areaPlanId: null, sectionId: null, selection: ['s'], dialog: null, dialogArg: null, direcaoPick: null });
}

const html = (): string => renderToStaticMarkup(createElement(Properties));
const selectHtml = (s: string): string => /<select id="p-slab-dir"[\s\S]*?<\/select>/.exec(s)?.[0] ?? '';
const opcoesDoSelect = (s: string): Array<{ valor: string; rotulo: string; selecionada: boolean }> =>
  [...selectHtml(s).matchAll(/<option([^>]*)>([^<]*)<\/option>/g)].map((m) => ({
    valor: /value="([^"]*)"/.exec(m[1]!)?.[1] ?? '',
    rotulo: m[2]!,
    selecionada: /\bselected\b/.test(m[1]!),
  }));

describe('propriedades da laje: direção da armadura', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); });

  it('grupo com Row, seletor do kit e as quatro opções, perto de Inclinação', () => {
    cenario();
    const s = html();
    expect(s).toContain(`<summary>${texto('prd_pgrp_slab_reinforcement')}</summary>`);
    expect(s).toContain(texto('prd_fld_slab_reinforcement_direction'));
    const ops = opcoesDoSelect(s);
    expect(ops.map((o) => o.valor)).toEqual(['projeto', 'automatica', 'alinhada', 'angulo']);
    expect(ops.map((o) => o.rotulo)).toEqual([
      texto('prd_opt_dir_projeto'),
      texto('prd_opt_dir_automatica'),
      texto('prd_opt_dir_alinhada'),
      texto('prd_opt_dir_angulo'),
    ]);
    expect(ops.find((o) => o.valor === 'projeto')?.selecionada).toBe(true);
    // sem direção (eixos do projeto) não mostra ângulo nem escolha de referência
    expect(s).not.toContain('id="p-slab-dir-angle"');
    expect(s).not.toContain(texto('prd_btn_dir_pick'));
  });

  it('ausente e Automática (menor vão) são estados distintos no seletor', () => {
    cenario();
    expect(opcoesDoSelect(html()).find((o) => o.selecionada)?.valor).toBe('projeto');
    cenario({ modo: 'automatica' });
    const s = html();
    expect(opcoesDoSelect(s).find((o) => o.selecionada)?.valor).toBe('automatica');
    expect(s).not.toContain('id="p-slab-dir-angle"');
  });

  it('ângulo mostra campo NumField do kit com o valor em graus', () => {
    cenario({ modo: 'angulo', graus: 30 });
    const s = html();
    expect(opcoesDoSelect(s).find((o) => o.selecionada)?.valor).toBe('angulo');
    expect(s).toContain('id="p-slab-dir-angle"');
    const input = /<input[^>]*id="p-slab-dir-angle"[^>]*>/.exec(s)?.[0] ?? '';
    expect(input).toContain('value="30');
    expect(input).toContain('class="input num');
  });

  it('alinhada a uma borda ou viga mostra a referência e o botão de escolher no desenho', () => {
    cenario({ modo: 'borda', borda: 2, graus: 0 });
    const sBorda = html();
    expect(opcoesDoSelect(sBorda).find((o) => o.selecionada)?.valor).toBe('alinhada');
    expect(sBorda).toContain('Borda 3');
    expect(sBorda).toContain(texto('prd_btn_dir_pick_again'));

    cenario({ modo: 'viga', vigaId: 'v', graus: 0 });
    const sViga = html();
    expect(opcoesDoSelect(sViga).find((o) => o.selecionada)?.valor).toBe('alinhada');
    expect(sViga).toContain('Viga V1');
    expect(sViga).toContain(texto('prd_btn_dir_pick_again'));
  });

  it('escolher alinhada mantém a opção, mostra o botão e arma a escolha; cancelar volta ao valor anterior', () => {
    cenario();
    useUi.setState({ direcaoPick: 's' });
    let s = html();
    expect(opcoesDoSelect(s).find((o) => o.selecionada)?.valor).toBe('alinhada');
    expect(s).toContain(texto('prd_btn_dir_pick'));
    expect(s).toContain(texto('prd_msg_dir_pick_hint'));

    // Esc limpa só a escolha pendente: a laje continua no valor anterior (ângulo 30°).
    cenario({ modo: 'angulo', graus: 30 });
    useUi.setState({ direcaoPick: 's' });
    s = html();
    expect(opcoesDoSelect(s).find((o) => o.selecionada)?.valor).toBe('alinhada');
    expect(s).not.toContain('id="p-slab-dir-angle"');
    useUi.setState({ direcaoPick: null });
    s = html();
    expect(opcoesDoSelect(s).find((o) => o.selecionada)?.valor).toBe('angulo');
    expect(s).toContain('id="p-slab-dir-angle"');
    expect(s).toContain('value="30');
  });

  it('alinhar a uma viga mantém a opção, mostra a referência e o botão', () => {
    cenario({ modo: 'viga', vigaId: 'v', graus: 0 });
    const s = html();
    expect(opcoesDoSelect(s).find((o) => o.selecionada)?.valor).toBe('alinhada');
    expect(s).toContain('Viga V1');
    expect(s).toContain(texto('prd_btn_dir_pick_again'));
  });

  it('o rótulo de alinhada cabe no painel estreito nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const rotulo = String((I18N[lang] as unknown as Record<string, string>).prd_opt_dir_alinhada);
      expect(rotulo.length, lang).toBeLessThanOrEqual(13);
    }
  });

  it('o ângulo digitado em graus é arredondado na conversão de radianos', () => {
    expect(grausDoCampoAngulo((30 * Math.PI) / 180)).toBe(30);
    expect(grausDoCampoAngulo((90 * Math.PI) / 180)).toBe(90);
    expect(grausDoCampoAngulo((45.5 * Math.PI) / 180)).toBe(45.5);
    expect(grausDoCampoAngulo((180 * Math.PI) / 180)).toBe(0);
  });

  it('textos novos existem nos sete idiomas', () => {
    const chaves = [
      'prd_undo_change_dir_armadura', 'prd_pgrp_slab_reinforcement', 'prd_fld_slab_reinforcement_direction',
      'prd_opt_dir_projeto', 'prd_opt_dir_automatica', 'prd_opt_dir_alinhada', 'prd_opt_dir_angulo',
      'prd_fld_dir_angle', 'prd_fld_dir_target', 'prd_msg_dir_borda', 'prd_msg_dir_viga',
      'prd_msg_dir_no_target', 'prd_btn_dir_pick', 'prd_btn_dir_pick_again', 'prd_msg_dir_pick_hint',
      'prd_msg_dir_escolhendo', 'prd_msg_dir_select_one', 'prd_msg_dir_aplicada',
    ] as const;
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const k of chaves) expect(dic[k], `${lang} ${k}`).toBeTruthy();
    }
  });
});
