import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SHEET_TEMPLATES,
  BUILTIN_STAMPS,
  PREVENTIVE_STAMP,
  SHEET_TEMPLATE_PREVENTIVO_ID,
  STAMP_PREVENTIVO_ID,
  applySheetCommand,
  createEmptyProject,
  emptyTitleBlock,
  resolveStampTemplate,
  sheetTemplateIssue,
  stampBoxOf,
  stampFieldValue,
  stampTemplateIssue,
  type Sheet,
  type SheetTemplate,
} from './index.ts';

const sheet = (over: Partial<Sheet> = {}): Sheet => ({
  id: 'sh_prev',
  number: 'A-101',
  name: 'Preventivo — Térreo',
  size: 'A1',
  orientation: 'landscape',
  margin: 10,
  titleBlock: emptyTitleBlock(),
  viewports: [],
  ...over,
});

describe('carimbo e modelo de folha do preventivo', () => {
  it('são embutidos, válidos e têm a estrutura pedida, sem dados de exemplo de pessoas', () => {
    expect(BUILTIN_STAMPS.some((s) => s.id === STAMP_PREVENTIVO_ID)).toBe(true);
    expect(BUILTIN_SHEET_TEMPLATES.some((t) => t.id === SHEET_TEMPLATE_PREVENTIVO_ID)).toBe(true);
    expect(PREVENTIVE_STAMP.w).toBe(186);
    expect(PREVENTIVE_STAMP.h).toBe(78);
    expect(PREVENTIVE_STAMP.revisions).toEqual({ rowMm: 6, sizeMm: 2.2, cols: [3, 24, 52] });
    expect(stampTemplateIssue(PREVENTIVE_STAMP)).toBeNull();

    // O selo é um Quadro: os campos ficam nas células.
    const cells = PREVENTIVE_STAMP.elements.flatMap((e) => (e.kind === 'grid' ? e.cells : []));
    const fields = cells.flatMap((c) => (c.field ? [c.field] : []));
    for (const field of ['preventiveTitle', 'sheetNumber', 'analysisStatus', 'responsible', 'responsibleRegistration', 'responsible2', 'responsible2Registration', 'address', 'scale', 'date'] as const) {
      expect(fields, field).toContain(field);
    }
    // Nenhum texto fixo ou rótulo embutido traz nome/registro de pessoa de exemplo.
    for (const c of cells) {
      expect(c.text).toBeUndefined();
      expect(c.label).toBeUndefined();
    }
  });

  it('o modelo de prancha do preventivo é A1 deitado, margem 10, carimbo próprio no canto inferior direito', () => {
    const tpl = BUILTIN_SHEET_TEMPLATES.find((t) => t.id === SHEET_TEMPLATE_PREVENTIVO_ID) as SheetTemplate;
    expect(tpl).toMatchObject({ size: 'A1', orientation: 'landscape', margin: 10, stampId: STAMP_PREVENTIVO_ID, anchor: 'bottom-right' });
    expect(sheetTemplateIssue(tpl, true)).toBeNull();
  });

  it('os campos novos vêm do bloco de títulos, com fallback para os campos antigos', () => {
    const vazio = sheet();
    expect(stampFieldValue('preventiveTitle', vazio, '')).toBe('');
    expect(stampFieldValue('analysisStatus', vazio, '')).toBe('');
    expect(stampFieldValue('responsibleRegistration', vazio, '')).toBe('');
    expect(stampFieldValue('responsible2', vazio, '')).toBe('');
    expect(stampFieldValue('responsible2Registration', vazio, '')).toBe('');

    const antigo = sheet({ titleBlock: { ...emptyTitleBlock(), project: 'Casa', status: 'Em análise' } });
    expect(stampFieldValue('preventiveTitle', antigo, '')).toBe('Casa');
    expect(stampFieldValue('analysisStatus', antigo, '')).toBe('Em análise');

    const completo = sheet({
      titleBlock: {
        ...emptyTitleBlock(),
        project: 'Casa',
        preventiveTitle: 'Projeto preventivo da Casa',
        analysisStatus: 'Liberado',
        responsible: 'Responsável A',
        responsibleRegistration: 'Registro 1',
        responsible2: 'Responsável B',
        responsible2Registration: 'Registro 2',
      },
    });
    expect(stampFieldValue('preventiveTitle', completo, '')).toBe('Projeto preventivo da Casa');
    expect(stampFieldValue('analysisStatus', completo, '')).toBe('Liberado');
    expect(stampFieldValue('responsibleRegistration', completo, '')).toBe('Registro 1');
    expect(stampFieldValue('responsible2', completo, '')).toBe('Responsável B');
    expect(stampFieldValue('responsible2Registration', completo, '')).toBe('Registro 2');
  });

  it('a prancha do preventivo resolve o carimbo próprio e o bloco cabe na folha A1', () => {
    const p = createEmptyProject('Casa');
    const s = sheet({ stamp: { templateId: STAMP_PREVENTIVO_ID, anchor: 'bottom-right' }, revisions: [{ tag: 'R1', date: '17/12/2026', description: 'Emissão' }] });
    expect(resolveStampTemplate(p, s).id).toBe(STAMP_PREVENTIVO_ID);
    const box = stampBoxOf(p, s);
    expect(box.w).toBe(186);
    expect(box.h).toBe(78 + 6);
    expect(box.x).toBe(841 - 10 - 186);
    expect(box.y).toBe(10);
  });

  it('o comando recusa quadro de áreas por pavimento apontando para nível inexistente', () => {
    const p = createEmptyProject('Casa');
    const s = sheet({
      viewports: [{ id: 'v1', view: { kind: 'areaTable', scope: 'levels', levelId: 'lv_sumiu' }, at: { x: 20, y: 20 }, size: { w: 180, h: 80 }, scale: 100 }],
    });
    expect(() => applySheetCommand(p, { type: 'addSheet', sheet: s })).toThrow('Nível inexistente');
    s.viewports = [{ id: 'v1', view: { kind: 'areaTable', scope: 'levels', levelId: 'lv_0' }, at: { x: 20, y: 20 }, size: { w: 180, h: 80 }, scale: 100 }];
    expect(() => applySheetCommand(p, { type: 'addSheet', sheet: s })).not.toThrow();
  });
});
