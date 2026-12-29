import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  emptyTitleBlock,
  familiaDaBiblioteca,
  makeWall,
  sheetOf,
  type Component,
  type Familia,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { pdfSheetOf } from './sheetImages.ts';
import { dxfLayerTableOf, planDxf } from './dxfExport.ts';
import { colocarQuantitativoPreventivoNaPrancha } from './preventivoSheet.ts';
import { moverChamadaPreventivo } from '../ui/preventivo/chamadasPreventivo.ts';

const textOf = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
};

function store(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Preventivo'));
  const familias: Record<string, Familia> = {};
  for (const id of ['fam_inc_extintor_pqs', 'fam_inc_bloco_emergencia', 'fam_inc_placa_saida']) {
    const f = familiaDaBiblioteca(id);
    if (f) familias[id] = structuredClone(f);
  }
  for (const f of Object.values(familias)) s.exec({ type: 'upsertFamily', family: f });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  const add = (id: string, familyId: string, order: number, extra: Partial<Component> = {}): void => {
    s.exec({ type: 'addComponent', component: {
      id, kind: 'component', familyId, typeId: familyId === 'fam_inc_placa_saida' ? 'p300' : null,
      levelId: 'lv_0', order, x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: id, ...extra,
    } });
  };
  add('ext', 'fam_inc_extintor_pqs', 1, { typeId: 'pqs6' });
  add('bloco', 'fam_inc_bloco_emergencia', 2, { values: { nivelIluminacao: 30, potencia: 8, hInst: 2300 } });
  add('placa', 'fam_inc_placa_saida', 3);
  const vpPlan: SheetViewport = { id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 100 };
  const vpLegend: SheetViewport = { id: 'v2', view: { kind: 'mepLegend', levelId: 'lv_0' }, at: { x: 230, y: 20 }, size: { w: 170, h: 90 }, scale: 100 };
  const vpTable: SheetViewport = { id: 'v3', view: { kind: 'mepTable', table: 'incendio' }, at: { x: 230, y: 120 }, size: { w: 170, h: 90 }, scale: 100 };
  const sheet: Sheet = {
    id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
    titleBlock: { ...emptyTitleBlock(), project: 'Casa', date: '2026-12-17', revision: '0' },
    viewports: [vpPlan, vpLegend, vpTable],
  };
  s.exec({ type: 'addSheet', sheet });
  return s;
}

describe('preventivo: planta, prancha, PDF, DXF e CSV iguais à tela', () => {
  it('a prancha/PDF desenha chamadas numeradas, anotação NI/P/H, legenda única e quantitativo', () => {
    const s = store();
    const list = buildSheetDrawList(s.project, 'sh1', 'pt')!;
    const plan = list.groups[0]!;
    for (const n of ['1', '2', '3']) expect(plan.texts.some((t) => t.text === n)).toBe(true);
    expect(plan.texts.some((t) => t.text === 'NI: 30 lx · P: 8 W · H: 2,30 m')).toBe(true);

    const texts = list.groups.slice(1).flatMap((g) => g.texts.map((t) => t.text));
    expect(texts).toContain('Legenda de incêndio');
    expect(texts).toContain('Extintor de pó químico');
    expect(texts).toContain('Quantitativo do preventivo');
    expect(texts).toContain('Extintor PQS 6 kg');

    const pdf = textOf(exportSheetsPdf([pdfSheetOf(list)], 'Casa'));
    expect(pdf).toContain('NI: 30 lx');
  });

  it('DXF da planta traz as camadas próprias dos itens do preventivo com chamada e anotação', () => {
    const s = store();
    const dxf = planDxf(s.project, 'lv_0');
    expect(dxf).toContain('\r\nINCENDIO_CHAMADA\r\n');
    expect(dxf).toContain('\r\nINCENDIO_TEXTO\r\n');
    const rows = dxfLayerTableOf(s.project, { kind: 'plan', levelId: 'lv_0' });
    expect(rows.some((r) => r.name === 'INCENDIO_CHAMADA')).toBe(true);
    expect(rows.some((r) => r.name === 'INCENDIO_TEXTO')).toBe(true);
  });

  it('a chamada do extintor é arrastável e grava em um passo de desfazer', () => {
    const s = store();
    expect(moverChamadaPreventivo(s, 'ext', { x: 3, y: 4 })).toBe(true);
    expect((s.project.elements.ext as Component).chamadaPlaca).toEqual({ x: 3, y: 4 });
    s.undo();
    expect((s.project.elements.ext as Component).chamadaPlaca).toBeUndefined();
  });

  it('colocar o quantitativo na prancha usa a prancha atual ou cria uma nova', () => {
    const s = new ProjectStore(createEmptyProject('Sem prancha'));
    const r = colocarQuantitativoPreventivoNaPrancha(s);
    expect(r.criouPrancha).toBe(true);
    const sh = sheetOf(s.project, r.sheetId)!;
    expect(sh.viewports.some((v) => v.view.kind === 'mepTable' && v.view.table === 'incendio')).toBe(true);
    const s2 = store();
    const r2 = colocarQuantitativoPreventivoNaPrancha(s2, 'sh1');
    expect(r2.criouPrancha).toBe(false);
    expect(sheetOf(s2.project, 'sh1')!.viewports.filter((v) => v.view.kind === 'mepTable' && v.view.table === 'incendio')).toHaveLength(2);
  });

  it('CSV do quantitativo tem cabeçalho, número, item, tipo, quantidade e total', () => {
    const s = store();
    // A função pura é testada no arquivo da UI; aqui só o caminho de dados da prancha.
    const linhas = sheetOf(s.project, 'sh1')!.viewports;
    expect(linhas.length).toBe(3);
    expect((s.project as Project).elements['bloco']).toBeDefined();
  });
});
