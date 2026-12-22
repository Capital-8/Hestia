import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  makeBeam,
  makeColumn,
  makeFooting,
  makeSlab,
  newSheetId,
  sheetInnerBox,
  sheetOf,
  viewSourceIssue,
  viewportIssue,
  type ArmaduraDef,
  type Sheet,
  type SheetSize,
} from '@hestia/model';
import { buildSheetLayers, lazyDrawListOfLayers } from '@hestia/render';
import { newSheet } from './sheetActions.ts';
import { prepararArraste, soltarDetalhe, type PreparoDeArraste } from './detalheArraste.ts';
import { idDoNivel, idDoResumo } from './detalhamentoVirtual.ts';

const long: ArmaduraDef = { papel: 'longitudinal', bitolaMm: 12.5, quantidade: 4, recobrimentoMm: 25, material: 'CA-50' };
const estribo: ArmaduraDef = { papel: 'estribo', bitolaMm: 5, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' };
const malha = (direcao: 'x' | 'y'): ArmaduraDef => ({ papel: 'malha', direcao, face: 'inferior', bitolaMm: 8, espacamentoCm: 20, recobrimentoMm: 25, material: 'CA-50' });

function obra(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Obra'));
  const p = (): typeof s.project => s.project;
  s.exec({ type: 'upsertColumnType', columnType: { ...p().columnTypes!['ct_conc_20x40']!, armadura: [long, estribo] } });
  s.exec({ type: 'upsertBeamType', beamType: { ...p().beamTypes!['bt_conc_15x40']!, armadura: [long, estribo] } });
  s.exec({ type: 'upsertFootingType', footingType: { ...p().footingTypes!['ft_iso_100x100']!, armadura: [malha('x'), malha('y')] } });
  const laje = Object.keys(p().slabTypes)[0]!;
  s.exec({ type: 'upsertSlabType', slabType: { ...p().slabTypes[laje]!, estrutural: true, armadura: [malha('x'), malha('y')] } });
  for (const [n, x] of [[1, 0], [2, 4]] as const) {
    s.exec({ type: 'addColumn', column: makeColumn({ id: `c${n}`, typeId: 'ct_conc_20x40', levelId: 'lv_0', at: { x, y: 0 }, height: 3, marca: `P${n}` }) });
    s.exec({ type: 'addFooting', footing: makeFooting({ id: `f${n}`, typeId: 'ft_iso_100x100', levelId: 'lv_0', at: { x, y: 0 }, marca: `S${n}` }) });
  }
  s.exec({ type: 'addBeam', beam: makeBeam({ id: 'b1', typeId: 'bt_conc_15x40', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 }, marca: 'V1' }) });
  s.exec({ type: 'addSlab', slab: makeSlab({ id: 'l1', typeId: laje, levelId: 'lv_0', boundary: [{ x: 0, y: 0 }, { x: 4, y: 0 }, { x: 4, y: 3 }, { x: 0, y: 3 }] }) });
  return s;
}

function folha(s: ProjectStore, size: SheetSize = 'A0'): Sheet {
  const sheet: Sheet = { ...newSheet(s.project), id: newSheetId(), size, orientation: 'landscape', viewports: [] };
  s.exec({ type: 'addSheet', sheet });
  return sheetOf(s.project, sheet.id)!;
}

const ITENS = ['c1', 'b1', 'f1', 'l1', idDoNivel('lv_0'), idDoResumo('ferros'), idDoResumo('pesos'), idDoResumo('pilares')];

const bloco = (r: PreparoDeArraste): Extract<PreparoDeArraste, { tipo: 'bloco' }> => {
  if (r.tipo !== 'bloco') throw new Error(`esperado bloco, veio ${r.tipo}`);
  return r;
};

describe('arrastar um item de Detalhamentos para a prancha', () => {
  it.each(ITENS)('%s: entra dentro da folha, com desenho, num passo de desfazer e sem repetir', (id) => {
    const s = obra();
    const sheet = folha(s);
    const prep = bloco(prepararArraste(s.project, sheet, id, 'pt'));
    const inner = sheetInnerBox(sheet);
    const at = { x: inner.x0 + 20, y: inner.y0 + 30 };
    const ids = soltarDetalhe(s, sheet.id, prep, at, 'pt');
    const depois = sheetOf(s.project, sheet.id)!;
    expect(depois.viewports.map((v) => v.id)).toEqual(ids);
    expect(Math.min(...depois.viewports.map((v) => v.at.x))).toBeCloseTo(at.x);
    expect(Math.min(...depois.viewports.map((v) => v.at.y))).toBeCloseTo(at.y);
    const layers = buildSheetLayers(s.project, sheet.id, 'pt')!;
    expect(lazyDrawListOfLayers(layers).groups.length).toBeGreaterThan(0);
    for (const v of depois.viewports) {
      expect(viewSourceIssue(s.project, v.view)).toBeNull();
      expect(viewportIssue(depois, v)).toBeNull();
      const g = layers.layers.find((x) => x.id === v.id)?.parts;
      expect((g?.paths.length ?? 0) + (g?.texts.length ?? 0), JSON.stringify(v.view)).toBeGreaterThan(0);
    }
    expect(prepararArraste(s.project, depois, id, 'pt')).toEqual({ tipo: 'colocado', sheetId: sheet.id });
    s.undo();
    expect(sheetOf(s.project, sheet.id)!.viewports).toEqual([]);
  });

  it('folha vazia menor cresce no mesmo passo de desfazer; folha ocupada não muda de formato', () => {
    const s = obra();
    const sheet = folha(s, 'A4');
    const prep = bloco(prepararArraste(s.project, sheet, 'c1', 'pt'));
    expect(prep.formato).toBeDefined();
    soltarDetalhe(s, sheet.id, prep, { x: 10, y: 10 }, 'pt');
    expect(sheetOf(s.project, sheet.id)!.size).toBe(prep.formato);
    s.undo();
    expect(sheetOf(s.project, sheet.id)!.size).toBe('A4');
    s.exec({ type: 'addViewport', sheetId: sheet.id, viewport: { id: 'v0', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 10, y: 10 }, size: { w: 40, h: 40 }, scale: 500 } });
    expect(prepararArraste(s.project, sheetOf(s.project, sheet.id)!, 'c1', 'pt').tipo).toBe('naoCabe');
  });
});
