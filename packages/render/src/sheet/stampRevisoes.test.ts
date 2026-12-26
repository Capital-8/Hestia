import { describe, expect, it } from 'vitest';
import {
  CLASSIC_STAMP, PRO_STAMPS, SHEET_BINDING_MARGINS, SIDE_STAMP, STAMP_PRO_CORNER_ID, STAMP_PRO_SIDE_ID, STAMP_PRO_STRIP_ID, createEmptyProject, emptyTitleBlock,
  seloComoQuadro, stampBoxOf, stampGridMapping, stampPlacement, textWidthMm, type Sheet, type SheetSize, type StampGridEl, type StampTemplate,
} from '@hestia/model';
import { stampParts } from './stamp.ts';
import { emptyParts, type ViewportParts } from './types.ts';

const rev = (n: number, description = `Ajuste ${n}`) => ({ tag: `R${n}`, date: '22/12/2026', description, by: 'AB' });
const sheet = (templateId: string, size: SheetSize = 'A1', over: Partial<Sheet> = {}): Sheet => ({
  id: 'sh1', number: 'A-101', name: 'Planta', size, orientation: 'landscape', margin: 10, margins: { ...SHEET_BINDING_MARGINS },
  titleBlock: { ...emptyTitleBlock(), project: 'Casa' }, stamp: { templateId }, viewports: [], ...over,
});
const draw = (s: Sheet, tpl?: StampTemplate): ViewportParts => {
  const out = emptyParts();
  stampParts(out, { ...createEmptyProject(), sheets: [s] }, s, '1:50', 'pt', tpl);
  return out;
};

/** Alturas das linhas regradas da célula de revisões (de cima para baixo) e a sobra no pé. */
function ruled(templateId: string, size: SheetSize, revisions: Sheet['revisions']) {
  const tpl = PRO_STAMPS.find((t) => t.id === templateId)!;
  const s = sheet(templateId, size, { revisions });
  const g = tpl.elements[0] as StampGridEl;
  const cell = g.cells.find((c) => c.special === 'revisions')!;
  const map = stampGridMapping(tpl, g, stampPlacement(tpl, s));
  const total = g.rows.reduce((a, b) => a + b, 0);
  const above = g.rows.slice(0, cell.r).reduce((a, b) => a + b, 0);
  const top = map.y(total - above);
  const foot = map.y(total - above - g.rows.slice(cell.r, cell.r + (cell.rs ?? 1)).reduce((a, b) => a + b, 0));
  const x0 = map.x(g.cols.slice(0, cell.c).reduce((a, b) => a + b, 0));
  const ys = draw(s).paths.filter((p) => p.widthMm === 0.18 && Math.abs(p.pts[0]!.y - p.pts[1]!.y) < 1e-6 && Math.abs(p.pts[0]!.x - x0) < 1e-6).map((p) => p.pts[0]!.y);
  const stops = [top, ...ys];
  return { heights: ys.map((y, i) => stops[i]! - y), rest: stops.at(-1)! - foot };
}

describe('revisões dentro do Quadro', () => {
  it('lateral: cerca de 8 linhas e o resto livre; com mais revisões, cresce', () => {
    const few = ruled(STAMP_PRO_SIDE_ID, 'A1', [rev(1)]);
    expect(few.heights).toHaveLength(8);
    expect(few.rest).toBeGreaterThan(100);
    expect(ruled(STAMP_PRO_SIDE_ID, 'A1', Array.from({ length: 15 }, (_, i) => rev(i + 1))).heights).toHaveLength(20);
  });
  it('faixa: só linhas inteiras, sem filete no pé', () => {
    for (const n of [0, 1, 3, 6, 7, 12]) {
      const { heights, rest } = ruled(STAMP_PRO_STRIP_ID, 'A1', Array.from({ length: n }, (_, i) => rev(i + 1)));
      // A última linha pode ser a própria borda do selo.
      expect(rest === 0 || Math.abs(rest) < 0.05 || rest >= Math.min(...heights) - 0.05, `${n}: ${rest}`).toBe(true);
      for (const h of heights) expect(h, String(n)).toBeGreaterThan(2.5);
    }
  });
  it('canto sem revisões não mostra a tabela; com revisão mostra cabeçalho', () => {
    const empty = sheet(STAMP_PRO_CORNER_ID, 'A3');
    expect(draw(empty).texts.map((t) => t.text)).not.toContain('Descrição');
    expect(stampBoxOf(createEmptyProject(), empty).h).toBe(PRO_STAMPS[0]!.h);
    expect(draw(sheet(STAMP_PRO_CORNER_ID, 'A3', { revisions: [rev(1)] })).texts.map((t) => t.text)).toContain('Descrição');
  });
});

describe('selos antigos: só muda o que não cabia', () => {
  const long = 'Compatibilização das esquadrias, calhas, guarda-corpos e estrutura da fachada principal do pavimento superior';
  it('descrição longa de revisão fica dentro da moldura', () => {
    for (const tpl of [CLASSIC_STAMP, seloComoQuadro(CLASSIC_STAMP)]) {
      const s = sheet('builtin:classic', 'A3', { revisions: [rev(1, long), rev(2)] });
      const out = draw(s, tpl);
      const box = stampBoxOf(createEmptyProject(), s);
      for (const t of out.texts) expect(t.at.x + textWidthMm(t.text, t.sizeMm), t.text).toBeLessThanOrEqual(box.x + box.w + 0.01);
      expect(out.texts.map((t) => t.text).join(' ')).toContain('pavimento superior');
      // A curta continua na posição e no corpo de sempre.
      const short = out.texts.find((t) => t.text === 'Ajuste 2')!;
      expect(short.sizeMm).toBe(2.2);
    }
  });
  it('lateral em Quadro: a sobra é uma célula vazia e o autor fica junto do responsável', () => {
    const tpl = seloComoQuadro(SIDE_STAMP);
    const g = tpl.elements[0] as StampGridEl;
    const free = g.rows.map((_, i) => i).filter((i) => !g.lockedRows!.includes(i));
    expect(free).toEqual([4]);
    expect(g.cells.filter((c) => c.r === 4).every((c) => !c.field && !c.text)).toBe(true);
    const out = draw(sheet(SIDE_STAMP.id, 'A1'), tpl);
    const y = (t: string): number => out.texts.find((x) => x.text === t)!.at.y;
    expect(y('Autor') - y('Responsável técnico')).toBeLessThan(20);
  });
});

describe('campo Revisão', () => {
  const revisions = [rev(1), rev(2)];
  const values = (revision: string, templateId = STAMP_PRO_CORNER_ID): string[] =>
    draw(sheet(templateId, 'A3', { revisions, titleBlock: { ...emptyTitleBlock(), revision } })).texts.map((t) => t.text);
  const count = (list: string[], v: string): number => list.filter((t) => t === v).length;

  it('vazio: no selo em Quadro vale a última da tabela', () => {
    expect(count(values(''), 'R2')).toBe(2);
  });
  it('padrão de folha nova ou digitado igual a ele ("0"): fica o gravado', () => {
    expect(values('0')).toContain('0');
    expect(count(values('0'), 'R2')).toBe(1);
  });
  it('digitado diferente: fica o digitado', () => {
    expect(values('R00')).toContain('R00');
    expect(count(values('R00'), 'R2')).toBe(1);
  });
  it('selo antigo de folha existente não muda nem quando está em branco', () => {
    const blank = values('', CLASSIC_STAMP.id);
    expect(blank).toContain('Revisão: ');
    expect(blank).not.toContain('Revisão: R2');
    expect(values('R00', CLASSIC_STAMP.id)).toContain('Revisão: R00');
  });
});

describe('bloco de revisões apertado', () => {
  it('a sobra vira linhas de altura próxima, nunca uma dobrada', () => {
    for (let h = 18; h <= 45; h += 1) {
      const tpl: StampTemplate = { id: 'u', name: 'u', w: 120, h, elements: [{ id: 'g', kind: 'grid', x: 0, y: 0, w: 120, h, cols: [120], rows: [h], widthMm: 0.25, cells: [{ r: 0, c: 0, special: 'revisions' }] }] };
      const s = sheet('u', 'A3', { revisions: [rev(1, 'Ajuste das esquadrias da fachada principal e do guarda-corpo do pavimento superior e da cobertura')] });
      const out = draw(s, tpl);
      const box = stampBoxOf(createEmptyProject(), s);
      const ys = out.paths.filter((p) => p.widthMm === 0.18 && p.pts[0]!.y === p.pts[1]!.y).map((p) => p.pts[0]!.y);
      const stops = [...ys, ys.at(-1)! - 0 > box.y + 0.05 ? box.y : ys.at(-1)!];
      // Da segunda linha em branco em diante (depois do cabeçalho e da revisão).
      const blank = stops.slice(1, -1).map((y, i) => y - stops[i + 2]!).filter((v) => v > 0.05);
      for (const v of blank) expect(v, `h=${h}`).toBeLessThanOrEqual(5 * 1.5);
    }
  });
});
