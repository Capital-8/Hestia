import { describe, expect, it } from 'vitest';
import {
  ProjectStore,
  createEmptyProject,
  emptyTitleBlock,
  makeRoom,
  makeWall,
  type Project,
  type Sheet,
  type SheetViewport,
} from '@hestia/model';
import { buildSheetDrawList } from '@hestia/render';
import { exportSheetsPdf } from '@hestia/io';
import { pdfSheetOf } from './sheetImages.ts';
import { dxfLayerTableOf, planDxf } from './dxfExport.ts';
import { gruposDeVistas } from './sheetInsertSources.ts';
import { csvQuantitativoPreventivo, linhasDoPreventivo } from '../ui/preventivo/quantitativoPreventivo.ts';

const textOf = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return s;
};

function cena(): ProjectStore {
  const s = new ProjectStore(createEmptyProject('Piso'));
  const anel = [{ x: 0, y: 0 }, { x: 0, y: 8 }, { x: 10, y: 8 }, { x: 10, y: 0 }];
  anel.forEach((a, i) => {
    s.exec({ type: 'addWall', wall: makeWall({ id: `w${i}`, typeId: 'wt_alv14', levelId: 'lv_0', a, b: anel[(i + 1) % anel.length]!, locationLine: 'finishInterior' }) });
  });
  s.exec({ type: 'addRoom', room: { ...makeRoom({ id: 'sala', levelId: 'lv_0', name: 'Sala', number: '101', point: { x: 5, y: 4 } }), pisoAntiderrapante: 'Classe 2' } });
  const vpPlan: SheetViewport = { id: 'v1', view: { kind: 'plan', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 200, h: 150 }, scale: 100 };
  const vpLegend: SheetViewport = { id: 'v2', view: { kind: 'mepLegend', levelId: 'lv_0' }, at: { x: 230, y: 20 }, size: { w: 150, h: 80 }, scale: 100 };
  const vpTable: SheetViewport = { id: 'v3', view: { kind: 'mepTable', table: 'incendio' }, at: { x: 230, y: 110 }, size: { w: 150, h: 80 }, scale: 100 };
  const sheet: Sheet = {
    id: 'sh1', number: 'A-101', name: 'Preventivo', size: 'A3', orientation: 'landscape', margin: 10,
    titleBlock: { ...emptyTitleBlock(), project: 'Casa', date: '2026-12-17', revision: '0' },
    viewports: [vpPlan, vpLegend, vpTable],
  };
  s.exec({ type: 'addSheet', sheet });
  return s;
}

describe('piso antiderrapante: planta, legenda, quantitativo, prancha/PDF, DXF e CSV iguais', () => {
  it('a planta da tela e a prancha/PDF trazem o símbolo PAI com a chamada numerada', () => {
    const s = cena();
    const list = buildSheetDrawList(s.project, 'sh1', 'pt')!;
    const plan = list.groups[0]!;
    expect(plan.texts.some((t) => t.text === 'PAI')).toBe(true);
    expect(plan.texts.some((t) => t.text === 'Classe 2')).toBe(true);
    expect(plan.texts.some((t) => t.text === '1')).toBe(true);
    const pdf = textOf(exportSheetsPdf([pdfSheetOf(list)], 'Casa'));
    expect(pdf).toContain('PAI');
  });

  it('legenda e quantitativo da prancha trazem a linha do piso, a área em m² e as unidades', () => {
    const s = cena();
    const list = buildSheetDrawList(s.project, 'sh1', 'pt')!;
    const textos = list.groups.slice(1).flatMap((g) => g.texts.map((t) => t.text));
    expect(textos).toContain('Piso antiderrapante');
    expect(textos).toContain('80,00 m² · 1 un');
    expect(textos).toContain('1');
  });

  it('DXF traz a camada PISO_ANTIDERRAPANTE com o símbolo e a tabela de camadas a lista', () => {
    const s = cena();
    const dxf = planDxf(s.project, 'lv_0');
    expect(dxf).toContain('\r\nPISO_ANTIDERRAPANTE\r\n');
    expect(dxf).toContain('PAI');
    expect(dxf).toContain('Classe 2');
    const rows = dxfLayerTableOf(s.project, { kind: 'plan', levelId: 'lv_0' });
    expect(rows.some((r) => r.name === 'PISO_ANTIDERRAPANTE')).toBe(true);
  });

  it('a janela Inserir vistas oferece a legenda e o quantitativo do preventivo só com piso marcado', () => {
    const s = cena();
    const fontes = gruposDeVistas(s.project, 'pt').flatMap((g) => g.fontes);
    expect(fontes.some((f) => f.view.kind === 'mepLegend' && f.view.levelId === 'lv_0')).toBe(true);
    expect(fontes.some((f) => f.key === 'table:incendio')).toBe(true);
  });

  it('quantitativo e CSV saem nos sete idiomas com área e unidades', () => {
    const p: Project = cena().project;
    const linhas = linhasDoPreventivo(p, 'pt');
    expect(linhas[0]).toMatchObject({ numero: 1, familiaId: 'piso_antiderrapante', tipoId: 'Classe 2', quantidade: 80, unidade: 'm2', unidades: 1 });
    const esperado: Record<string, string> = {
      pt: 'Piso antiderrapante', en: 'Anti-slip floor', es: 'Suelo antideslizante', de: 'Rutschhemmender Boden',
      fr: 'Sol antidérapant', it: 'Pavimento antiscivolo', pl: 'Podłoga antypoślizgowa',
    };
    for (const lang of Object.keys(esperado)) {
      const key = lang as NonNullable<Parameters<typeof csvQuantitativoPreventivo>[1]>;
      const csv = csvQuantitativoPreventivo(p, key);
      expect(csv, lang).toContain(esperado[lang]!);
      expect(csv, lang).toContain('Classe 2');
      expect(csv, lang).toContain('80');
      expect(csv, lang).toContain('m²');
    }
    expect(csvQuantitativoPreventivo(p, 'pt')).toContain('m² · 1 un');
  });
});
