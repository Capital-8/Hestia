import { beforeEach, describe, expect, it } from 'vitest';
import {
  BIBLIOTECA_MEP,
  ProjectStore,
  createEmptyProject,
  familiaDaBiblioteca,
  itensLegendaPreventivo,
  makeRoom,
  makeWall,
  nomeDoTipoPreventivo,
  numeroChamadaPreventivo,
  type Component,
  type Familia,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetDrawList, mepSheetPartsOf, shiftedParts, viewportPartsCached } from '@hestia/render';
import { casaDeTresComodos, comComponentes, componenteDeTeste, linhasQuantitativoPreventivoCompleto } from '@hestia/engine';
import { newSheet, addSheetAction, addViewAction } from './sheetActions.ts';
import { addViewsAction, contentSizeMm } from './sheetInsert.ts';
import { insertViewsWithMode } from './sheetInsertPreview.ts';
import { colocarQuantitativoPreventivoNaPrancha } from './preventivoSheet.ts';
import { useI18n } from './i18n.ts';
import { csvQuantitativoPreventivo } from '../ui/preventivo/quantitativoPreventivo.ts';

/* Quantitativo do preventivo e inserção das vistas do preventivo na prancha (tela, CSV, prancha). */

const FAMILIAS = [
  'fam_inc_extintor_pqs',
  'fam_inc_extintor_co2',
  'fam_inc_hidrante_abrigo',
  'fam_inc_hidrante_mangotinho',
  'fam_inc_hidrante_recalque',
  'fam_inc_suporte_extintor',
  'fam_inc_placa_saida',
] as const;

function componente(id: string, familyId: string, typeId: string): Omit<Component, 'order'> {
  return { ...componenteDeTeste(id, familyId, 1, 2), typeId };
}

function cenarioQuantitativo(): ProjectStore {
  const familias: Record<string, Familia> = {};
  for (const id of FAMILIAS) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  const s = new ProjectStore(createEmptyProject('Preventivo'));
  const base = s.project;
  base.componentFamilies = familias;
  const atual = new ProjectStore(base);
  const cantos = [{ x: 0, y: 0 }, { x: 6, y: 0 }, { x: 6, y: 4 }, { x: 0, y: 4 }];
  cantos.forEach((a, i) => atual.exec({
    type: 'addWall',
    wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: cantos[(i + 1) % cantos.length]!, locationLine: 'finishInterior' }),
  }));
  comComponentes(atual, [
    componente('ext', 'fam_inc_extintor_pqs', 'pqs6'),
    componente('co2', 'fam_inc_extintor_co2', 'co2_6'),
    componente('abrigo', 'fam_inc_hidrante_abrigo', 'hid_65'),
    componente('mangotinho', 'fam_inc_hidrante_mangotinho', 'mgt25'),
    componente('recalque', 'fam_inc_hidrante_recalque', 'rec65'),
    componente('supParede', 'fam_inc_suporte_extintor', 'parede'),
    componente('supPiso', 'fam_inc_suporte_extintor', 'piso'),
    componente('placa', 'fam_inc_placa_saida', 'p300'),
  ]);
  atual.exec({ type: 'addRoom', room: { ...makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala', number: '1', point: { x: 3, y: 2 } }), pisoAntiderrapante: 'A' } });
  return atual;
}

function dentroDoCache(s: ProjectStore, vp: SheetViewport): boolean {
  const { parts, shift } = viewportPartsCached(s.project, vp, 'pt');
  return dentro(shiftedParts(parts, shift), vp);
}

function dentro(parts: ReturnType<typeof viewportPartsCached>['parts'], vp: SheetViewport): boolean {
  const eps = 0.05;
  for (const p of parts.paths) for (const q of p.pts) if (q.x < vp.at.x - eps || q.y < vp.at.y - eps || q.x > vp.at.x + vp.size.w + eps || q.y > vp.at.y + vp.size.h + eps) return false;
  for (const f of parts.fills) for (const poly of f.polygons) for (const ring of poly) for (const q of ring) if (q.x < vp.at.x - eps || q.y < vp.at.y - eps || q.x > vp.at.x + vp.size.w + eps || q.y > vp.at.y + vp.size.h + eps) return false;
  for (const t of parts.texts) {
    const w = t.text.length * t.sizeMm * 0.62;
    const x0 = t.center ? t.at.x - w / 2 : t.at.x;
    const x1 = x0 + w;
    if (x0 < vp.at.x - eps || x1 > vp.at.x + vp.size.w + eps || t.at.y < vp.at.y - eps || t.at.y + t.sizeMm > vp.at.y + vp.size.h + eps) return false;
  }
  return true;
}

describe('quantitativo do preventivo: tipo legível e numeração única em ordem', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); });

  it('a coluna Tipo mostra o nome legível em texto, CSV e prancha, nos sete idiomas', () => {
    const s = cenarioQuantitativo();
    expect(nomeDoTipoPreventivo(s.project, 'fam_inc_extintor_pqs', 'pqs6', 'pt')).toBe('Extintor PQS 6 kg');
    expect(nomeDoTipoPreventivo(s.project, 'fam_inc_extintor_pqs', 'pqs6', 'en')).toBe('PQS extinguisher 6 kg');
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const) {
      const nome = nomeDoTipoPreventivo(s.project, 'fam_inc_suporte_extintor', 'parede', lang);
      expect(nome.length, lang).toBeGreaterThan(3);
      expect(nome, lang).not.toBe('parede');
    }
    expect(new Set((['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const).map((lang) => nomeDoTipoPreventivo(s.project, 'fam_inc_abrigo_gas', 'gas2', lang))).size).toBe(7);
    const csv = csvQuantitativoPreventivo(s.project, 'pt');
    expect(csv).toContain('1;Extintor de pó químico;Extintor PQS 6 kg;1;un');
    expect(csv).not.toContain(';pqs6;');
    expect(csvQuantitativoPreventivo(s.project, 'en')).toContain('PQS extinguisher 6 kg');
    const sheetId = addSheetAction(s);
    const [vpId] = addViewsAction(s, sheetId, [{ view: { kind: 'mepTable', table: 'incendio' }, scale: 100 }]);
    const sheet = s.project.sheets!.find((x) => x.id === sheetId)!;
    const vp = sheet.viewports.find((v) => v.id === vpId)!;
    const textos = mepSheetPartsOf(s.project, vp, { kind: 'mepTable', table: 'incendio' }, 'pt').texts.map((t) => t.text);
    expect(textos).toContain('Extintor PQS 6 kg');
    expect(textos).toContain('Suporte de parede');
    expect(textos).toContain('Suporte de piso');
    expect(textos).not.toContain('pqs6');
    expect(textos).not.toContain('parede');
  });

  it('numeração única e em ordem, igual na legenda, na planta e no quadro; piso antes das placas', () => {
    const s = cenarioQuantitativo();
    const linhas = linhasQuantitativoPreventivoCompleto(s.project, 'pt');
    const numeros = linhas.map((l) => l.numero);
    expect(numeros).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    const porTipo = new Map(linhas.map((l) => [`${l.familiaId}:${l.tipoId}`, l.numero]));
    expect(porTipo.get('fam_inc_extintor_pqs:pqs6')).toBe(1);
    expect(porTipo.get('fam_inc_extintor_co2:co2_6')).toBe(2);
    expect(porTipo.get('fam_inc_hidrante_abrigo:hid_65')).toBe(3);
    expect(porTipo.get('fam_inc_hidrante_mangotinho:mgt25')).toBe(4);
    expect(porTipo.get('fam_inc_hidrante_recalque:rec65')).toBe(5);
    expect(porTipo.get('fam_inc_suporte_extintor:parede')).toBe(6);
    expect(porTipo.get('fam_inc_suporte_extintor:piso')).toBe(7);
    expect(porTipo.get('piso_antiderrapante:A')).toBe(8);
    expect(linhas.find((l) => l.tipoId === 'combinacao')?.numero).toBe(9);
    const legenda = itensLegendaPreventivo(s.project, { levelId: 'lv_0', lang: 'pt' });
    expect(legenda.map((i) => i.numero)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    for (const [id, numero] of [
      ['ext', 1], ['co2', 2], ['abrigo', 3], ['mangotinho', 4], ['recalque', 5],
      ['supParede', 6], ['supPiso', 7], ['sala', 8], ['placa', 9],
    ] as const) expect(numeroChamadaPreventivo(s.project, id, { levelId: 'lv_0' }), id).toBe(numero);

    const sheetId = addSheetAction(s);
    addViewsAction(s, sheetId, [{ view: { kind: 'mepTable', table: 'incendio' }, scale: 100 }]);
    const sheet = s.project.sheets!.find((x) => x.id === sheetId)!;
    const table = sheet.viewports[0]!;
    const textos = mepSheetPartsOf(s.project, table, { kind: 'mepTable', table: 'incendio' }, 'pt').texts;
    const desc = textos.find((t) => t.text === 'Piso antiderrapante');
    const placa = textos.find((t) => t.text.startsWith('SAÍDA'));
    expect(desc).toBeDefined();
    expect(placa).toBeDefined();
    expect(desc!.at.y).toBeGreaterThan(placa!.at.y);
  });

  it('textos das colunas ficam dentro da caixa da tabela, inclusive a quantidade longa', () => {
    const s = cenarioQuantitativo();
    const sheetId = addSheetAction(s);
    const [vpId] = addViewsAction(s, sheetId, [{ view: { kind: 'mepTable', table: 'incendio' }, scale: 100 }]);
    const sheet = s.project.sheets!.find((x) => x.id === sheetId)!;
    const vp = sheet.viewports.find((v) => v.id === vpId)!;
    const texts = mepSheetPartsOf(s.project, vp, { kind: 'mepTable', table: 'incendio' }, 'pt').texts;
    for (const t of texts) {
      const w = t.text.length * t.sizeMm * 0.62;
      const x0 = t.center ? t.at.x - w / 2 : t.at.x;
      expect(x0, t.text).toBeGreaterThanOrEqual(vp.at.x - 0.01);
      expect(x0 + w, t.text).toBeLessThanOrEqual(vp.at.x + vp.size.w + 0.01);
    }
    const typeTexts = texts.filter((t) => ['Extintor PQS 6 kg', 'Suporte de parede', 'Suporte de piso'].includes(t.text));
    expect(typeTexts).toHaveLength(3);
  });
});

describe('vistas do preventivo nascem em área livre e com a caixa do desenho', () => {
  beforeEach(() => { useI18n.setState({ lang: 'pt' }); });

  function store(): { s: ProjectStore; sheetId: string } {
    const lib = (id: string) => BIBLIOTECA_MEP.find((f) => f.id === id)!;
    const s = casaDeTresComodos({
      familias: ['fam_inc_extintor_pqs', 'fam_inc_hidrante_abrigo', 'fam_inc_hidrante_recalque', 'fam_inc_acionador_manual', 'fam_inc_voce_aqui', 'fam_inc_ponto_encontro', 'fam_inc_placa_saida'].map(lib),
    });
    comComponentes(s, [
      componenteDeTeste('ext1', 'fam_inc_extintor_pqs', 1, 7.4),
      componenteDeTeste('va', 'fam_inc_voce_aqui', 2.5, 4),
    ]);
    s.exec({ type: 'addSheet', sheet: { ...newSheet(s.project), size: 'A1', orientation: 'landscape' } });
    return { s, sheetId: s.project.sheets![0]!.id };
  }

  const disjuntas = (a: SheetViewport, b: SheetViewport): boolean =>
    a.at.x >= b.at.x + b.size.w || b.at.x >= a.at.x + a.size.w || a.at.y >= b.at.y + b.size.h || b.at.y >= a.at.y + a.size.h;

  it('legenda, quantitativo, detalhe 1:10 e plano de emergência não se sobrepõem e cada desenho fica na caixa', () => {
    const { s, sheetId } = store();
    insertViewsWithMode(s, sheetId, [{ kind: 'mepLegend', levelId: 'lv_0' }], 'natural');
    colocarQuantitativoPreventivoNaPrancha(s, sheetId);
    insertViewsWithMode(s, sheetId, [{ kind: 'detalhePreventivo', detalhe: 'registro-recalque' }], 'natural');
    insertViewsWithMode(s, sheetId, [{ kind: 'planoEmergencia', levelId: 'lv_0' }], 'natural');
    const sheet = s.project.sheets!.find((x) => x.id === sheetId)!;
    expect(sheet.viewports).toHaveLength(4);
    const detalhe = sheet.viewports.find((v) => v.view.kind === 'detalhePreventivo')!;
    expect(detalhe.scale).toBe(10);
    for (const vp of sheet.viewports) {
      expect(vp.size).toEqual(contentSizeMm(s.project, vp.view, vp.scale));
      expect(dentroDoCache(s, vp), vp.view.kind).toBe(true);
    }
    for (let i = 0; i < sheet.viewports.length; i++) {
      for (let j = i + 1; j < sheet.viewports.length; j++) expect(disjuntas(sheet.viewports[i]!, sheet.viewports[j]!)).toBe(true);
    }
    // A prancha/PDF usa a mesma lista de desenho, sem sobrepor as vistas.
    expect(buildSheetDrawList(s.project, sheetId, 'pt')!.groups).toHaveLength(5);
  });

  it('a inserção avulsa de detalhe e plano usa contentSizeMm e não sobrepõe', () => {
    const { s, sheetId } = store();
    const idDet = addViewAction(s, sheetId, { kind: 'detalhePreventivo', detalhe: 'registro-recalque' }, 10);
    const idPlano = addViewAction(s, sheetId, { kind: 'planoEmergencia', levelId: 'lv_0' }, 100);
    const sheet = s.project.sheets!.find((x) => x.id === sheetId)!;
    const det = sheet.viewports.find((v) => v.id === idDet)!;
    const plano = sheet.viewports.find((v) => v.id === idPlano)!;
    expect(det.size).toEqual(contentSizeMm(s.project, det.view, det.scale));
    expect(plano.size).toEqual(contentSizeMm(s.project, plano.view, plano.scale));
    expect(disjuntas(det, plano)).toBe(true);
    expect(dentroDoCache(s, det)).toBe(true);
    expect(dentroDoCache(s, plano)).toBe(true);
  });

  it('vista nova sem lugar livre é recusada em vez de empilhar no canto inferior esquerdo', () => {
    const s = new ProjectStore(createEmptyProject('Cheia'));
    const sheetId = addSheetAction(s);
    s.exec({ type: 'addViewport', sheetId, viewport: { id: 'vp_cheia', view: { kind: 'areaTable' }, at: { x: 10, y: 10 }, size: { w: 400, h: 277 }, scale: 100 } });
    expect(() => addViewAction(s, sheetId, { kind: 'detalhePreventivo', detalhe: 'registro-recalque' }, 10)).toThrow();
    expect(() => addViewsAction(s, sheetId, [{ view: { kind: 'mepLegend', levelId: 'lv_0' }, scale: 100 }])).toThrow();
    expect(s.project.sheets![0]!.viewports).toHaveLength(1);
  });
});
