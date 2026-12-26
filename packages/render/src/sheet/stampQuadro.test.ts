import { describe, expect, it } from 'vitest';
import {
  CLASSIC_STAMP, PRO_STAMPS, SHEET_BINDING_MARGINS, STAMP_PRO_SIDE_ID, STAMP_PRO_STRIP_ID, aplicarEstiloDoSelo, createEmptyProject, emptyTitleBlock, newGrid,
  stampBoxOf, type Project, type Sheet, type StampTemplate,
} from '@hestia/model';
import { stampParts, stampPreviewParts } from './stamp.ts';
import { textUnits } from './stampGrid.ts';
import { emptyParts, type ViewportParts } from './types.ts';

const revisions = [1, 2, 3].map((n) => ({ tag: `R${n}`, date: '22/12/2026', description: `Ajuste ${n}`, by: 'AB' }));
const sheet = (templateId: string, over: Partial<Sheet> = {}): Sheet => ({
  id: 'sh1', number: 'A-101', name: 'Planta', size: 'A1', orientation: 'landscape', margin: 10, margins: { ...SHEET_BINDING_MARGINS },
  titleBlock: { ...emptyTitleBlock(), project: 'Casa', responsible: 'Fulano', responsibleRegistration: 'REG 9' }, stamp: { templateId }, viewports: [], ...over,
});
const draw = (s: Sheet, extra: Partial<Project> = {}, tpl?: StampTemplate): ViewportParts => {
  const out = emptyParts();
  stampParts(out, { ...createEmptyProject(), sheets: [s], ...extra }, s, '1:50', 'pt', tpl);
  return out;
};
const words = (p: ViewportParts): string[] => p.texts.map((t) => t.text);
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

describe('células especiais', () => {
  it('revisões: cabeçalho e linhas dentro do selo, sem tabela por fora', () => {
    for (const id of [STAMP_PRO_SIDE_ID, STAMP_PRO_STRIP_ID]) {
      // Revisão digitada: o campo não repete a última tag da tabela.
      const s = sheet(id, { revisions, titleBlock: { ...emptyTitleBlock(), revision: 'R0' } });
      const out = draw(s);
      expect(words(out)).toEqual(expect.arrayContaining(['Rev.', 'Data', 'Descrição', 'Por', 'R1', 'R3', 'Ajuste 2']));
      expect(words(out).filter((w) => w === 'R3')).toHaveLength(1);
      const box = stampBoxOf(createEmptyProject(), s);
      for (const t of out.texts) {
        const w = textUnits(t.text, t.bold) * t.sizeMm;
        const x0 = t.center ? t.at.x - w / 2 : t.at.x;
        expect(x0, t.text).toBeGreaterThanOrEqual(box.x - 0.01);
        expect(x0 + w, t.text).toBeLessThanOrEqual(box.x + box.w + 0.01);
      }
    }
  });
  it('assinatura: nome, registro e linha', () => {
    const out = draw(sheet(STAMP_PRO_SIDE_ID));
    expect(words(out)).toEqual(expect.arrayContaining(['Responsável técnico', 'Fulano', 'REG 9']));
    expect(out.paths.filter((p) => p.widthMm === 0.13 && Math.abs(p.pts[0]!.y - p.pts[1]!.y) < 1e-6 && p.pts[1]!.x - p.pts[0]!.x > 60).length).toBeGreaterThanOrEqual(2);
  });
  it('logotipo: imagem do projeto; senão o nome do escritório; senão nada impresso', () => {
    for (const tpl of [...PRO_STAMPS, undefined]) {
      const s = sheet(tpl?.id ?? 'builtin:side');
      expect(draw(s, { titleData: { logo: PNG } }).images, s.stamp!.templateId).toHaveLength(1);
      expect(words(draw(s, { titleData: { officeName: 'Ateliê' } }))).toContain('Ateliê');
      expect(words(draw(s))).not.toContain('Logotipo');
      const preview = stampPreviewParts({ ...createEmptyProject(), sheets: [s] }, tpl ?? { ...CLASSIC_STAMP, elements: [{ id: 'l', kind: 'logo', x: 0, y: 0, w: 40, h: 20, fallback: true }] }, s, 'pt');
      expect(words(preview)).toContain('Logotipo');
    }
  });
});

describe('negrito e cores', () => {
  it('obra, título e número em negrito; rótulos nunca', () => {
    for (const tpl of PRO_STAMPS) {
      const out = draw(sheet(tpl.id));
      for (const t of ['Casa', 'Planta', 'A-101']) expect(out.texts.find((x) => x.text === t)?.bold, `${tpl.id} ${t}`).toBe(true);
      for (const t of ['Projeto', 'Prancha', 'Nº da prancha']) expect(out.texts.find((x) => x.text === t)?.bold, `${tpl.id} ${t}`).toBeUndefined();
    }
  });
  it('o estilo escuro pinta o fundo e escreve em branco', () => {
    const tpl = aplicarEstiloDoSelo(PRO_STAMPS[0]!, 'dark');
    const out = draw(sheet(tpl.id), {}, tpl);
    expect(out.fills.map((f) => f.color)).toContain('#1f2933');
    expect(out.texts.find((t) => t.text === 'A-101')?.color).toBe('#ffffff');
  });
  it('o texto negrito cabe pela largura do negrito', () => {
    const grid = { ...newGrid('g', { x: 0, y: 0, w: 30, h: 12 }, 1, 1), cells: [{ r: 0, c: 0, text: 'MMMMMMM MMMMMMM MMMMMMM', sizeMm: 5, bold: true }] };
    const tpl: StampTemplate = { id: 'u', name: 'u', w: 30, h: 12, elements: [grid] };
    const out = draw(sheet('u', { size: 'A4' }), {}, tpl);
    for (const t of out.texts) expect(textUnits(t.text, true) * t.sizeMm).toBeLessThanOrEqual(30);
  });
});

describe('altura de linha leva o conteúdo junto', () => {
  it('crescer a primeira linha do canto desce o que está abaixo dela', () => {
    const corner = PRO_STAMPS[0]!;
    const grid = corner.elements[0]!;
    if (grid.kind !== 'grid') throw new Error('sem quadro');
    const rows = [...grid.rows];
    rows[1]! += 6;
    const taller: StampTemplate = { ...corner, h: corner.h + 6, elements: [{ ...grid, rows, h: grid.h + 6 }] };
    const y = (t: StampTemplate, text: string): number => draw(sheet(t.id), {}, t).texts.find((x) => x.text === text)!.at.y;
    expect(y(taller, 'Casa') - y(corner, 'Casa')).toBeCloseTo(6, 6);
    expect(y(taller, 'A-101') - y(corner, 'A-101')).toBeCloseTo(0, 6);
  });
});
