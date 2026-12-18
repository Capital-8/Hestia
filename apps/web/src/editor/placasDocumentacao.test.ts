import { describe, expect, it } from 'vitest';
import { ProjectStore, createEmptyProject, emptyTitleBlock, familiaDaBiblioteca, makeWall, type Sheet, type SheetViewport } from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { pdfSheetOf } from './sheetImages.ts';
import { dxfLayerTableOf, planDxf } from './dxfExport.ts';
import { moverChamadaPlaca } from '../ui/placaPropriedades.ts';

const textOf = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
};

function store(): ProjectStore {
  const s = new ProjectStore(createEmptyProject());
  const f = structuredClone(familiaDaBiblioteca('fam_inc_placa_saida')!);
  s.exec({ type: 'upsertFamily', family: f });
  s.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  s.exec({ type: 'addComponent', component: {
    id: 'p1', kind: 'component', familyId: f.id, typeId: 'p300', levelId: 'lv_0',
    x: 1, y: 2, z: 0, rotation: 0, mirrored: false, mark: 'P1',
    values: { conteudo: 'saida_direita', tecnologia: 'iluminada', fluxo: 40, potencia: 5, alturaAnot: 2.1 },
  } });
  const vpPlan: SheetViewport = { id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 100 };
  const vpLegend: SheetViewport = { id: 'v2', view: { kind: 'mepLegend', levelId: 'lv_0' }, at: { x: 230, y: 20 }, size: { w: 130, h: 80 }, scale: 100 };
  const sheet: Sheet = {
    id: 'sh1', number: 'A-101', name: 'Planta', size: 'A3', orientation: 'landscape', margin: 10,
    titleBlock: { ...emptyTitleBlock(), project: 'Casa', date: '2026-12-17', revision: '0' },
    viewports: [vpPlan, vpLegend],
  };
  s.exec({ type: 'addSheet', sheet });
  return s;
}

describe('placas: prancha, PDF e DXF iguais à tela', () => {
  it('a prancha/PDF desenha a face com as cores da tela, a chamada numerada e a legenda numerada', () => {
    const s = store();
    const list = buildSheetDrawList(s.project, 'sh1', 'pt')!;
    const plan = list.groups[0]!;
    expect(plan.fills.some((f) => f.color.toLowerCase() === '#0b6b3c')).toBe(true);
    expect(plan.texts.some((t) => t.text === '1')).toBe(true);
    expect(plan.texts.some((t) => t.text === '40 lm · 5 W · 2,10 m')).toBe(true);

    const texts = list.groups.flatMap((g) => g.texts.map((t) => t.text));
    expect(texts).toContain('Legenda de sinalização');
    expect(texts.some((t) => t.includes('SAÍDA → · Iluminada · Simples · 300 × 150 mm'))).toBe(true);

    const pdf = textOf(exportSheetsPdf([pdfSheetOf(list)], 'Casa'));
    expect(pdf).toContain('(1) Tj');
    expect(pdf).toContain('f*');
  });

  it('DXF da planta: placas em camadas próprias (PLACAS, PLACAS_CHAMADA), fora de COMPONENTES', () => {
    const s = store();
    const dxf = planDxf(s.project, 'lv_0');
    expect(dxf).toContain('\r\nPLACAS\r\n');
    expect(dxf).toContain('\r\nPLACAS_CHAMADA\r\n');
    expect(dxf).not.toContain('\r\nCOMPONENTES\r\n');
    const rows = dxfLayerTableOf(s.project, { kind: 'plan', levelId: 'lv_0' });
    expect(rows.some((r) => r.name === 'PLACAS')).toBe(true);
    expect(rows.some((r) => r.name === 'PLACAS_CHAMADA')).toBe(true);
  });

  it('a chamada arrastável grava a posição no componente', () => {
    const s = store();
    expect(moverChamadaPlaca(s, 'p1', { x: 3, y: 4 })).toBe(true);
    expect((s.project.elements.p1 as { chamadaPlaca?: { x: number; y: number } }).chamadaPlaca).toEqual({ x: 3, y: 4 });
    s.undo();
    expect((s.project.elements.p1 as { chamadaPlaca?: unknown }).chamadaPlaca).toBeUndefined();
  });
});
