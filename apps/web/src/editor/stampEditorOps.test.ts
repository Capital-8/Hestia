import { describe, expect, it } from 'vitest';
import { STAMP_BLOCKS, STAMP_STYLES, aplicarEstiloDoSelo, inserirBloco, gridCellAt, gridConsistent, newGrid, putGridCell, toggleTrackLock, trackSizes, type StampGridEl, type StampTemplate } from '@hestia/model';
import { t, type Dict, type Lang } from './i18n.ts';
import { gridActions } from './stampCellActions.ts';
import { copyCells, pasteCells } from './stampClipboard.ts';
import { fillCell } from './stampFieldDrop.ts';
import { fitTrack } from './stampFit.ts';
import { dragTrackLine, formatMm, parseMm } from './stampResize.ts';
import { cellSel, neighbourCell, nextCell, rangeOf, trackSel } from './stampSelection.ts';

const base = (): StampGridEl => newGrid('g', { x: 0, y: 0, w: 120, h: 40 }, 4, 3);
const titled = (): StampGridEl => putGridCell(base(), { r: 0, c: 0, cs: 3, text: 'Título' });
const textOf = (c: { text?: string }): { label: string; value: string } => ({ label: '', value: c.text ?? '' });

describe('medida digitada e arraste', () => {
  it('aceita vírgula, ponto e unidade; recusa o resto', () => {
    expect([parseMm('12,5'), parseMm('12.5'), parseMm(' 8 mm')]).toEqual([12.5, 12.5, 8]);
    expect([parseMm(''), parseMm('abc'), parseMm('-3'), parseMm('0'), parseMm('1,2,3')]).toEqual([null, null, null, null, null]);
    expect([formatMm(12.5, 'pt'), formatMm(12.5, 'en'), formatMm(40, 'pt')]).toEqual(['12,5', '12.5', '40']);
  });

  it('a medida cai na grade e um tremor não muda nada', () => {
    const g = base();
    expect(dragTrackLine(g, 'col', 1, 0.3, 1)).toBe(g);
    expect(trackSizes(dragTrackLine(g, 'col', 1, 5.4, 1), 'col')).toEqual([45, 35, 40]);
    expect(dragTrackLine(g, 'row', 4, 3, 1).h).toBeCloseTo(43);
  });

  it('com Shift muda só a coluna e o total acompanha; travada não muda', () => {
    const g = base();
    const one = dragTrackLine(g, 'col', 1, 10, 1, true);
    expect([trackSizes(one, 'col'), one.w]).toEqual([[50, 40, 40], 130]);
    const locked = toggleTrackLock(g, 'col', [0], true);
    expect(dragTrackLine(locked, 'col', 1, 10, 1, true)).toBe(locked);
  });
});

describe('seleção e navegação', () => {
  it('cabeçalho pega a coluna inteira sem se alargar pelas células juntadas', () => {
    const g = titled();
    expect(rangeOf(g, trackSel('g', 'col', 2, 1))).toEqual({ r0: 0, r1: 3, c0: 1, c1: 2 });
    expect(rangeOf(g, cellSel('g', 0, 1))).toEqual({ r0: 0, r1: 0, c0: 0, c1: 2 });
    expect(rangeOf(g, cellSel('outro', 0, 0))).toBeNull();
  });

  it('setas e Tab saltam a célula juntada', () => {
    const g = titled();
    expect(neighbourCell(g, { r: 0, c: 0 }, 'right')).toEqual({ r: 0, c: 0 });
    expect(neighbourCell(g, { r: 0, c: 0 }, 'down')).toEqual({ r: 1, c: 0 });
    expect(nextCell(g, { r: 0, c: 0 }, false)).toEqual({ r: 1, c: 0 });
    expect(nextCell(g, { r: 0, c: 0 }, true)).toEqual({ r: 3, c: 2 });
  });
});

describe('ações do quadro', () => {
  it('toda ação habilitada deixa o quadro íntegro, em qualquer seleção', () => {
    let g = putGridCell(titled(), { r: 1, c: 0, rs: 2, cs: 2, field: 'client' });
    g = toggleTrackLock(g, 'col', [2], true);
    const sels = [trackSel('g', 'col', 0), trackSel('g', 'col', 0, 2), trackSel('g', 'row', 1), trackSel('g', 'row', 0, 3)];
    for (let r = 0; r < 4; r++) for (let c = 0; c < 3; c++) for (let r1 = r; r1 < 4; r1++) sels.push({ id: 'g', kind: 'cells', a: { r, c }, b: { r: r1, c: 2 } }, cellSel('g', r, c));
    for (const sel of sels) {
      for (const a of gridActions(g, sel, rangeOf(g, sel)!)) {
        if (a.disabled) continue;
        const out = a.run();
        expect(gridConsistent(out.grid), `${a.key} ${JSON.stringify(sel)}`).toBe(true);
        if (out.sel) expect(rangeOf(out.grid, out.sel), `seleção depois de ${a.key}`).not.toBeNull();
      }
    }
  });

  it('pela coluna as ações de linha ficam esmaecidas no mesmo lugar; travar vira destravar', () => {
    const g = base();
    const byCol = gridActions(g, trackSel('g', 'col', 1), rangeOf(g, trackSel('g', 'col', 1))!);
    const byCell = gridActions(g, cellSel('g', 0, 0), rangeOf(g, cellSel('g', 0, 0))!);
    expect(byCol.map((a) => a.key)).toEqual(byCell.map((a) => a.key));
    expect(byCol.find((a) => a.key === 'lock-col')!.disabled).toBe(false);
    expect(byCol.find((a) => a.key === 'lock-row')!.disabled).toBe(true);
    const locked = toggleTrackLock(g, 'col', [1], true);
    expect(gridActions(locked, trackSel('g', 'col', 1), rangeOf(locked, trackSel('g', 'col', 1))!).find((a) => a.key === 'lock-col')!.label).toBe('se31_unlock_cols');
  });
});

describe('copiar, colar, campos e ajuste ao conteúdo', () => {
  it('uma célula colada preenche a faixa; uma faixa entra no canto e não passa da borda', () => {
    const g = putGridCell(base(), { r: 0, c: 0, text: 'A', bold: true });
    const one = pasteCells(g, { r0: 1, c0: 0, r1: 2, c1: 1 }, copyCells(g, { r0: 0, c0: 0, r1: 0, c1: 0 }));
    expect([gridCellAt(one, 1, 0).text, gridCellAt(one, 2, 1).text, gridCellAt(one, 2, 1).bold, gridCellAt(one, 3, 0).text]).toEqual(['A', 'A', true, undefined]);
    const block = putGridCell(putGridCell(base(), { r: 0, c: 0, rs: 2, cs: 2, text: 'B' }), { r: 2, c: 0, text: 'C' });
    const pasted = pasteCells(block, { r0: 3, c0: 2, r1: 3, c1: 2 }, copyCells(block, { r0: 0, c0: 0, r1: 2, c1: 1 }));
    expect(gridConsistent(pasted)).toBe(true);
    expect(gridCellAt(pasted, 3, 2).text).toBe('B');
  });

  it('o campo entra com aparência própria e mantém o fundo da célula', () => {
    const g = fillCell(putGridCell(base(), { r: 1, c: 1, fill: '#eeeeee', text: 'x' }), 1, 1, { field: 'sheetNumber' });
    expect(gridCellAt(g, 1, 1)).toMatchObject({ field: 'sheetNumber', align: 'center', bold: true, sizeMm: 5, fill: '#eeeeee' });
    expect(gridCellAt(g, 1, 1).text).toBeUndefined();
    expect(gridCellAt(fillCell(g, 1, 1, { special: 'logo' }), 1, 1)).toMatchObject({ special: 'logo' });
    expect(gridCellAt(fillCell(g, 1, 1, { special: 'logo' }), 1, 1).field).toBeUndefined();
  });

  it('duplo clique mede o texto; faixa vazia não muda', () => {
    const g = putGridCell(base(), { r: 1, c: 0, text: 'Endereço completo da obra com várias palavras', sizeMm: 3 });
    const col = fitTrack(g, 'col', 0, textOf)!;
    expect(col).toBeGreaterThan(50);
    expect(fitTrack(g, 'row', 1, textOf)!).toBeGreaterThan(5);
    expect(fitTrack(g, 'col', 2, textOf)).toBeNull();
    expect(fitTrack(putGridCell(base(), { r: 0, c: 0, special: 'logo' }), 'row', 0, textOf)).toBe(14);
  });
});

describe('estilos e blocos no editor', () => {
  const tpl: StampTemplate = { id: 's', name: 's', w: 120, h: 40, elements: [putGridCell(base(), { r: 0, c: 0, field: 'sheetNumber' })] };

  it('todo estilo e bloco tem nome nos sete idiomas', () => {
    for (const lang of ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as Lang[]) {
      for (const k of [...STAMP_STYLES, ...STAMP_BLOCKS].map((x) => x.textKey)) expect(t(lang, k as keyof Dict), `${lang} ${k}`).not.toBe(k);
    }
  });

  it('o selo continua íntegro para as operações do editor', () => {
    let cur = tpl;
    for (const s of STAMP_STYLES) cur = aplicarEstiloDoSelo(cur, s.id);
    for (const b of STAMP_BLOCKS) {
      const next = inserirBloco(cur, b.id, 1);
      expect(next, b.id).not.toBe(cur);
      cur = next;
      const g = cur.elements.find((e): e is StampGridEl => e.kind === 'grid')!;
      expect(gridConsistent(g), b.id).toBe(true);
      expect(g.h).toBeCloseTo(cur.h);
    }
  });
});
