import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createEmptyProject,
  emptyTitleBlock,
  familiaDaBiblioteca,
  type Component,
  type PlanView,
  type Project,
  type Sheet,
} from '@hestia/model';
import { buildSheetDrawList, type SheetDrawList } from '@hestia/render';
import { GroupContent } from '../ui/sheet/SheetGroupContent.tsx';

/*
 * Prancha do Preventivo: textos dos símbolos em mm de papel (não em mm de modelo), iguais em 1:50 e 1:100, e o
 * eletroduto de piso em meio-tom tracejado como na planta Elétrica. O SVG é o mesmo componente da tela da prancha.
 */

const ITENS = [
  { sigla: 'PQS', familyId: 'fam_inc_extintor_pqs', typeId: 'pqs6', papelMm: 1.62 },
  { sigla: 'H', familyId: 'fam_inc_hidrante_abrigo', typeId: 'hid_65', papelMm: 2 },
  { sigla: 'M', familyId: 'fam_inc_hidrante_mangotinho', typeId: 'mgt25', papelMm: 2 },
  { sigla: 'CA', familyId: 'fam_inc_central_alarme', typeId: 'dn20', papelMm: 1.66 },
  { sigla: 'AV', familyId: 'fam_inc_avisador_sonoro', typeId: 'dn20', papelMm: 1.64 },
  { sigla: 'BE', familyId: 'fam_inc_bloco_emergencia', typeId: 'dn20', papelMm: 1.66 },
  { sigla: 'DF', familyId: 'fam_inc_detector_fumaca', typeId: 'dn20', papelMm: 1.53 },
  { sigla: 'DT', familyId: 'fam_inc_detector_temperatura', typeId: 'dn20', papelMm: 1.53 },
  { sigla: 'AM', familyId: 'fam_inc_acionador_manual', typeId: 'dn20', papelMm: 1.64 },
] as const;

const ELETRICO = 'fam_eletroduto_rigido';
const AGUA = 'fam_pvc_esgoto_tubo_corte';

function pranchaDe(view: Sheet['viewports'][number]['view'], scale: number): Sheet {
  return {
    id: 'sh1', number: 'A-101', name: 'Preventivo', size: 'A3', orientation: 'landscape', margin: 10,
    titleBlock: emptyTitleBlock(),
    viewports: [{ id: 'v1', view, at: { x: 20, y: 20 }, size: { w: 300, h: 200 }, scale }],
  };
}

function listaDe(p: Project, view: Sheet['viewports'][number]['view'], scale: number): SheetDrawList {
  const sh = pranchaDe(view, scale);
  return buildSheetDrawList({ ...p, sheets: [sh] }, sh.id, 'pt')!;
}

const svgDaPrancha = (list: SheetDrawList): string =>
  renderToStaticMarkup(createElement(GroupContent, { g: list.groups[0]!, h: list.heightMm }));

const fontSizeDoTexto = (svg: string, texto: string): number => {
  const m = svg.match(new RegExp(`<text[^>]*font-size="([^"]+)"[^>]*>${texto}</text>`));
  if (!m) throw new Error(`texto "${texto}" ausente no SVG da prancha`);
  return Number(m[1]);
};

function projetoComSimbolos(itens: ReadonlyArray<{ sigla: string; familyId: string; typeId: string }>): Project {
  const p = createEmptyProject('simbolos');
  p.componentFamilies = {};
  for (const item of itens) {
    const f = familiaDaBiblioteca(item.familyId);
    if (!f) throw new Error(`família ausente: ${item.familyId}`);
    p.componentFamilies[f.id] = structuredClone(f);
  }
  itens.forEach((item, i) => {
    p.elements[`c${i}`] = {
      id: `c${i}`, kind: 'component', familyId: item.familyId, typeId: item.typeId,
      levelId: p.levels[0]!.id, order: i + 1,
      x: 1 + (i % 3) * 1.5, y: 1 + Math.floor(i / 3) * 1.5, z: 0, rotation: 0, mirrored: false, mark: `c${i}`,
    };
  });
  return p;
}

describe('prancha: texto dos símbolos do preventivo em mm de papel', () => {
  it('cada sigla citada sai com o mesmo font-size em 1:50 e 1:100, ~2 mm e cabendo no símbolo', () => {
    const p = projetoComSimbolos(ITENS);
    const svg50 = svgDaPrancha(listaDe(p, { kind: 'plan', levelId: 'lv_0' }, 50));
    const svg100 = svgDaPrancha(listaDe(p, { kind: 'plan', levelId: 'lv_0' }, 100));
    for (const item of ITENS) {
      const s50 = fontSizeDoTexto(svg50, item.sigla);
      const s100 = fontSizeDoTexto(svg100, item.sigla);
      expect(s50, item.sigla).toBeCloseTo(s100, 6);
      expect(s50, item.sigla).toBeCloseTo(item.papelMm, 2);
      expect(s50, item.sigla).toBeGreaterThan(0);
      expect(s50, item.sigla).toBeLessThanOrEqual(2.01);
    }
  });

  it('qualquer outro símbolo interno pelo mesmo caminho (RR, SE) também fica em papel', () => {
    const outros = [
      { sigla: 'RR', familyId: 'fam_inc_hidrante_recalque', typeId: 'rec65', papelMm: 2 },
      { sigla: 'SE', familyId: 'fam_inc_suporte_extintor', typeId: 'parede', papelMm: 2 },
    ];
    const p = projetoComSimbolos(outros);
    const svg50 = svgDaPrancha(listaDe(p, { kind: 'plan', levelId: 'lv_0' }, 50));
    const svg100 = svgDaPrancha(listaDe(p, { kind: 'plan', levelId: 'lv_0' }, 100));
    for (const item of outros) {
      expect(fontSizeDoTexto(svg50, item.sigla), item.sigla).toBeCloseTo(fontSizeDoTexto(svg100, item.sigla), 6);
      expect(fontSizeDoTexto(svg50, item.sigla), item.sigla).toBeCloseTo(item.papelMm, 2);
    }
  });
});

function projetoDeRede(): Project {
  const p = createEmptyProject('rede');
  p.componentFamilies = {};
  for (const id of [ELETRICO, AGUA]) {
    const f = familiaDaBiblioteca(id);
    if (!f) throw new Error(`família ausente: ${id}`);
    p.componentFamilies[f.id] = structuredClone(f);
  }
  const plan: PlanView = { id: 'pv_prev', levelId: 'lv_0', name: 'Térreo - Preventivo de incêndio', discipline: 'preventivo' };
  p.planViews = [plan];
  const add = (id: string, familyId: string, typeId: string, extra: Partial<Component>, values: Record<string, number>): void => {
    p.elements[id] = {
      id, kind: 'component', familyId, typeId, levelId: 'lv_0', order: p.nextOrder ?? 1,
      x: 1, y: 1, z: 0, rotation: 0, mirrored: false, mark: id, values, ...extra,
    } as Component;
  };
  add('piso', ELETRICO, 'dn20', { y: 1, z: 0, inclinacao: [Math.PI / 2, 0] }, { L: 2000, DN: 20 });
  add('teto', ELETRICO, 'dn20', { y: 3, z: 2.6, inclinacao: [Math.PI / 2, 0] }, { L: 2000, DN: 20 });
  add('agua', AGUA, 'dn100', { y: 4, z: 0, inclinacao: [Math.PI / 2, 0] }, { L: 2000 });
  return p;
}

describe('prancha: eletroduto na planta do Preventivo', () => {
  // A folha do preventivo sai sem a rede elétrica (disciplinas não se misturam na prancha): o tracejado do trecho de
  // piso é conferido na planta da Elétrica.
  it('na planta do Preventivo o eletroduto não entra e o tubo de água segue contínuo', () => {
    const list = listaDe(projetoDeRede(), { kind: 'plan', levelId: 'lv_0', planId: 'pv_prev' }, 50);
    const paths = list.groups[0]!.paths;
    expect(paths).toHaveLength(1);
    expect(paths[0]!.dashMm).toBeUndefined();
  });

  it('na planta da Elétrica o trecho de piso sai tracejado e o de teto contínuo', () => {
    const p = projetoDeRede();
    p.planViews!.push({ id: 'pv_el', levelId: 'lv_0', name: 'Térreo - Elétrica', discipline: 'eletrico' });
    const list = listaDe(p, { kind: 'plan', levelId: 'lv_0', planId: 'pv_el' }, 50);
    const eletroduto = list.groups[0]!.paths.filter((s) => s.color.toLowerCase() === '#546e7a');
    const tracejados = eletroduto.filter((s) => s.dashMm !== undefined);
    const continuos = eletroduto.filter((s) => s.dashMm === undefined);
    expect(tracejados.length).toBeGreaterThanOrEqual(1);
    expect(continuos.length).toBeGreaterThanOrEqual(1);
    for (const s of tracejados) {
      expect(s.dashMm![0]).toBeCloseTo(1.0583333333333333, 9);
      expect(s.dashMm![1]).toBeCloseTo(0.79375, 9);
    }
    const mediaY = (s: (typeof eletroduto)[number]): number => s.pts.reduce((a, q) => a + q.y, 0) / s.pts.length;
    const yMaisAlto = Math.max(...tracejados.map(mediaY));
    for (const s of continuos) expect(mediaY(s), 'só o piso é tracejado (y menor)').toBeGreaterThan(yMaisAlto);
    expect(svgDaPrancha(list)).toContain('stroke-dasharray="1.058 0.794"');
  });

  it('vista sem peças continua igual: sem traços nem textos de símbolos no grupo da planta', () => {
    const vazio = createEmptyProject('vazia');
    const list = listaDe(vazio, { kind: 'plan', levelId: 'lv_0' }, 50);
    expect(list.groups[0]!.fills).toEqual([]);
    expect(list.groups[0]!.paths).toEqual([]);
    expect(list.groups[0]!.texts).toEqual([]);
    expect(svgDaPrancha(list)).not.toContain('font-size');
  });
});
