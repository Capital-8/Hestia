import { describe, expect, it } from 'vitest';
import {
  STAMP_PREVENTIVO_ID,
  createEmptyProject,
  emptyTitleBlock,
  familiaDaBiblioteca,
  ladosPadrao,
  makeLot,
  makePlanView,
  makeRoom,
  makeWall,
  type Component,
  type Familia,
  type Project,
  type Sheet,
} from '@hestia/model';
import { buildSheetDrawList } from '../build.ts';
import { sheetCacheStats } from '../partsCache.ts';
import { planoEmergenciaPartsOf } from './planoEmergencia.ts';
import { planPartsOf } from '../viewports.ts';

function projeto(comExtras: boolean, comPlantaPreventivo: boolean): Project {
  const p = createEmptyProject('Casa');
  const pts = [{ x: 0, y: 0 }, { x: 0, y: 4 }, { x: 6, y: 4 }, { x: 6, y: 0 }];
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length]!;
    p.elements[`w${i}`] = { ...makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b, locationLine: 'finishInterior' }), order: i + 1 };
  });
  p.elements.sala = { ...makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala de reunião', number: '101', point: { x: 3, y: 2 } }), order: 10 };
  const fam: Record<string, Familia> = {};
  for (const id of ['fam_inc_extintor_pqs', 'fam_inc_hidrante_abrigo']) {
    const f = familiaDaBiblioteca(id);
    if (f) fam[id] = structuredClone(f);
  }
  p.componentFamilies = fam;
  const comp = (id: string, familyId: string, order: number, x: number, y: number): Component => ({
    id, kind: 'component', familyId, typeId: familyId === 'fam_inc_extintor_pqs' ? 'pqs6' : 'hid_65',
    levelId: 'lv_0', order, x, y, z: 0, rotation: 0, mirrored: false, mark: id,
  });
  p.elements.ext1 = comp('ext1', 'fam_inc_extintor_pqs', 11, 1, 2);
  p.elements.ext2 = comp('ext2', 'fam_inc_extintor_pqs', 12, 1.25, 2);
  p.elements.hid1 = comp('hid1', 'fam_inc_hidrante_abrigo', 13, 4, 3);
  if (comPlantaPreventivo) p.planViews = [makePlanView({ id: 'pv_prev', levelId: 'lv_0', name: 'Térreo - Preventivo', discipline: 'preventivo' })];
  if (comExtras) {
    p.elements.lt = {
      ...makeLot({
        id: 'lt', levelId: 'lv_0', contorno: [{ x: -2, y: -2 }, { x: 8, y: -2 }, { x: 8, y: 6 }, { x: -2, y: 6 }], lados: ladosPadrao(4),
      }),
      order: 20,
    };
    p.views = [
      { id: 'sec_unico', name: 'CORTE-UNICO-ANOTACAO', kind: 'section', a: { x: 3, y: -2 }, b: { x: 3, y: 6 }, depth: 3 },
      { id: 'el_unico', name: 'ELEVACAO-UNICA-ANOTACAO', kind: 'elevation', a: { x: -2, y: 0 }, b: { x: 8, y: 0 }, depth: 3 },
    ];
  }
  return p;
}

const prancha = (view: Sheet['viewports'][number]['view'], escala = 100): Sheet => ({
  id: 'sh_prev', number: 'A-108', name: 'Preventivo — Térreo', size: 'A1', orientation: 'landscape', margin: 10,
  titleBlock: emptyTitleBlock(), stamp: { templateId: STAMP_PREVENTIVO_ID, anchor: 'bottom-right' },
  viewports: [{ id: 'vp1', view, at: { x: 20, y: 20 }, size: { w: 300, h: 200 }, scale: escala }],
});

describe('A-108/A-109: planta do preventivo sem lote/cortes, com nome de ambiente e balões sem sobreposição', () => {
  it('esconde lote, linhas de corte e marcadores de elevação e mostra o nome do ambiente', () => {
    for (const planId of [undefined, 'pv_prev']) {
      const view = planId === undefined ? { kind: 'plan' as const, levelId: 'lv_0' } : { kind: 'plan' as const, levelId: 'lv_0', planId };
      const base = projeto(false, planId !== undefined);
      const comExtras = projeto(true, planId !== undefined);
      const shBase = prancha(view);
      const shExtras = prancha(view);
      const gBase = buildSheetDrawList({ ...base, sheets: [shBase] }, shBase.id, 'pt')!.groups[0]!;
      const gExtras = buildSheetDrawList({ ...comExtras, sheets: [shExtras] }, shExtras.id, 'pt')!.groups[0]!;
      const textos = gExtras.texts.map((x) => x.text);
      expect(textos).toContain('Sala de reunião');
      expect(textos.some((x) => x.includes('CORTE-UNICO') || x.includes('ELEVACAO-UNICA'))).toBe(false);
      expect(gExtras.paths.length).toBe(gBase.paths.length);
      expect(gExtras.fills.length).toBe(gBase.fills.length);
    }
  });

  it('balões numerados de itens vizinhos não se sobrepõem (raio unificado de 2,5 mm)', () => {
    const p = projeto(false, true);
    const vp: Sheet['viewports'][number] = {
      id: 'vp', view: { kind: 'plan', levelId: 'lv_0', planId: 'pv_prev' }, at: { x: 20, y: 20 }, size: { w: 300, h: 200 }, scale: 100,
    };
    const parts = planPartsOf(p, 'lv_0', vp, 'pt', 'pv_prev');
    const labels = parts.texts.filter((t) => t.sizeMm === 2.2 && /^\d+$/.test(t.text));
    const nums = new Map(labels.map((l) => [l.text, l]));
    const a = nums.get('1')!;
    const b = nums.get('2')!;
    expect(a).toBeDefined();
    expect(b).toBeDefined();
    const distancia = Math.hypot(a.at.x - b.at.x, a.at.y - b.at.y);
    expect(distancia).toBeGreaterThanOrEqual(5 - 1e-9);
  });

  it('trocar o selo da folha entre comum e preventivo refaz o desenho guardado em cache', () => {
    const p = projeto(true, false);
    const base = prancha({ kind: 'plan', levelId: 'lv_0' });
    const comum = { ...base, stamp: { templateId: 'builtin:compact', anchor: 'bottom-right' as const } };
    const preventivo = { ...base, stamp: { templateId: STAMP_PREVENTIVO_ID, anchor: 'bottom-right' as const } };
    sheetCacheStats.clear();
    const textosComum = buildSheetDrawList({ ...p, sheets: [comum] }, comum.id, 'pt')!.groups[0]!.texts.map((x) => x.text);
    const textosPrev = buildSheetDrawList({ ...p, sheets: [preventivo] }, preventivo.id, 'pt')!.groups[0]!.texts.map((x) => x.text);
    expect(textosComum.some((x) => x.includes('CORTE-UNICO') || x.includes('ELEVACAO-UNICA'))).toBe(true);
    expect(textosPrev.some((x) => x.includes('CORTE-UNICO') || x.includes('ELEVACAO-UNICA'))).toBe(false);
    expect(sheetCacheStats.parts().misses).toBe(2);
  });
});

describe('A-113/A-114: plano de emergência sem lote/cortes, com nome de ambiente', () => {
  it('esconde lote, corte e elevação e mantém os nomes dos ambientes', () => {
    const base = projeto(false, true);
    const extras = projeto(true, true);
    const vp: Sheet['viewports'][number] = {
      id: 'vp', view: { kind: 'planoEmergencia', levelId: 'lv_0', planId: 'pv_prev' }, at: { x: 20, y: 20 }, size: { w: 330, h: 200 }, scale: 100,
    };
    const a = planoEmergenciaPartsOf(base, vp, 'pt');
    const b = planoEmergenciaPartsOf(extras, vp, 'pt');
    expect(b.texts.map((x) => x.text)).toContain('Sala de reunião');
    expect(b.texts.some((x) => x.text.includes('CORTE-UNICO') || x.text.includes('ELEVACAO-UNICA'))).toBe(false);
    expect(b.paths.length).toBe(a.paths.length);
    expect(b.fills.length).toBe(a.fills.length);
  });
});
