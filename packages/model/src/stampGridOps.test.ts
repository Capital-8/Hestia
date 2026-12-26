import { describe, expect, it } from 'vitest';
import { newGrid, gridCellAt, ownerMatrix, type StampGridEl } from './stampGrid.ts';
import { CLASSIC_STAMP, type StampTemplate } from './stamp.ts';
import {
  clearGridCells,
  deleteTracks,
  dragDivider,
  dragOuterEdge,
  duplicateTracks,
  equalizeTracks,
  gridConsistent,
  insertTracks,
  joinGridCells,
  putGridCell,
  replaceStampGrid,
  resizeGridTracks,
  separateGridCells,
  setGridCount,
  setTrackSizes,
  splitCellInTwo,
  toggleTrackLock,
  trackSizes,
  type GridAxis,
} from './stampGridOps.ts';

const base = (): StampGridEl => newGrid('g', { x: 0, y: 0, w: 120, h: 40 }, 4, 3);
const full = (): StampGridEl => {
  let g = base();
  g = putGridCell(g, { r: 0, c: 0, cs: 3, text: 'Título' });
  g = putGridCell(g, { r: 1, c: 0, rs: 2, field: 'client' });
  return putGridCell(g, { r: 3, c: 2, special: 'logo' });
};
const sizes = (g: StampGridEl, a: GridAxis): number[] => trackSizes(g, a).map((v) => Math.round(v * 100) / 100);

describe('medidas das faixas', () => {
  it('digitar muda só a faixa e o quadro cresce ou diminui', () => {
    const g = setTrackSizes(base(), 'col', [1], 55);
    expect(sizes(g, 'col')).toEqual([40, 55, 40]);
    expect(g.w).toBeCloseTo(135);
    expect(sizes(setTrackSizes(g, 'row', [0, 2], 6), 'row')).toEqual([6, 10, 6, 10]);
    expect(sizes(setTrackSizes(base(), 'col', [0], 0.2), 'col')[0]).toBe(2);
  });

  it('arrastar a divisa muda só as vizinhas, mantém o total e não salta no mínimo', () => {
    const g = dragDivider(base(), 'col', 1, 500);
    expect(sizes(g, 'col')).toEqual([78, 2, 40]);
    expect(g.w).toBeCloseTo(120);
    const tiny = setTrackSizes(base(), 'col', [0], 2);
    expect(dragDivider(tiny, 'col', 1, -0.5)).toBe(tiny);
    expect(sizes(dragDivider(tiny, 'col', 1, 3), 'col')).toEqual([5, 37, 40]);
  });

  it('a borda externa muda a última faixa e o total', () => {
    const g = dragOuterEdge(base(), 'row', 5);
    expect(sizes(g, 'row')).toEqual([10, 10, 10, 15]);
    expect(g.h).toBeCloseTo(45);
    expect(sizes(dragOuterEdge(base(), 'col', -100), 'col')).toEqual([40, 40, 2]);
  });

  it('faixa travada não muda ao arrastar a vizinha nem no redimensionamento geral', () => {
    const g = toggleTrackLock(base(), 'col', [1], true);
    expect(dragDivider(g, 'col', 1, 5)).toBe(g);
    expect(dragDivider(g, 'col', 2, 5)).toBe(g);
    const r = resizeGridTracks(g, 200, 40);
    expect(sizes(r, 'col')).toEqual([80, 40, 80]);
    expect(dragOuterEdge(toggleTrackLock(base(), 'col', [2], true), 'col', 5).w).toBe(120);
    const all = toggleTrackLock(base(), 'col', [0, 1, 2], true);
    expect(resizeGridTracks(all, 300, 40).w).toBeCloseTo(120);
    expect(sizes(equalizeTracks(setTrackSizes(g, 'col', [0], 60), 'col', [0, 1, 2]), 'col')).toEqual([50, 40, 50]);
  });
});

describe('inserir, excluir, duplicar e dividir', () => {
  it('inserir empurra conteúdo e travas e estica a célula juntada', () => {
    const g = toggleTrackLock(full(), 'row', [3], true);
    const r = insertTracks(g, 'row', 2);
    expect(gridConsistent(r)).toBe(true);
    expect(gridCellAt(r, 1, 0)).toMatchObject({ rs: 3, field: 'client' });
    expect(gridCellAt(r, 4, 2).special).toBe('logo');
    expect(r.lockedRows).toEqual([4]);
    expect(r.h).toBeCloseTo(50);
    expect(gridCellAt(insertTracks(g, 'col', 0), 0, 1)).toMatchObject({ text: 'Título', cs: 3 });
  });

  it('excluir encolhe a célula juntada sem perder o conteúdo', () => {
    const g = toggleTrackLock(full(), 'col', [2], true);
    const r = deleteTracks(g, 'col', [0]);
    expect(gridConsistent(r)).toBe(true);
    expect(gridCellAt(r, 0, 0)).toMatchObject({ text: 'Título', cs: 2 });
    expect(r.lockedCols).toEqual([1]);
    expect(deleteTracks(g, 'row', [1]).cells.find((c) => c.field === 'client')).toMatchObject({ r: 1, c: 0 });
    expect(deleteTracks(g, 'col', [0, 1, 2])).toBe(g);
  });

  it('duplicar copia medidas, conteúdo e travas', () => {
    const g = toggleTrackLock(setTrackSizes(full(), 'row', [3], 7), 'row', [3], true);
    const r = duplicateTracks(g, 'row', 3, 3);
    expect(sizes(r, 'row')).toEqual([10, 10, 10, 7, 7]);
    expect(gridCellAt(r, 4, 2).special).toBe('logo');
    expect(r.lockedRows).toEqual([3, 4]);
    expect(gridConsistent(duplicateTracks(full(), 'row', 1, 1))).toBe(true);
  });

  it('dividir uma célula simples não altera as outras; juntada reparte as faixas', () => {
    const g = full();
    const v = splitCellInTwo(g, 3, 2, 'col');
    expect(gridConsistent(v)).toBe(true);
    expect(v.cols.length).toBe(4);
    expect(v.w).toBeCloseTo(120);
    expect(gridCellAt(v, 3, 2).special).toBe('logo');
    expect(gridCellAt(v, 3, 3).special).toBeUndefined();
    expect(gridCellAt(v, 2, 2)).toMatchObject({ cs: 2 });
    expect(gridCellAt(v, 0, 0).cs).toBe(4);
    const m = splitCellInTwo(g, 0, 0, 'col');
    expect(gridCellAt(m, 0, 0)).toMatchObject({ cs: 2, text: 'Título' });
    expect(gridCellAt(m, 0, 2).text).toBeUndefined();
    const h = splitCellInTwo(g, 1, 0, 'row');
    expect(gridCellAt(h, 1, 0).field).toBe('client');
    expect(gridCellAt(h, 2, 0).field).toBeUndefined();
  });

  it('juntar, separar e limpar preservam formatação e conteúdo especial', () => {
    let g = putGridCell(base(), { r: 0, c: 1, special: 'signature', fill: '#eeeeee' });
    g = joinGridCells(g, { r0: 0, c0: 0, r1: 1, c1: 2 });
    expect(gridCellAt(g, 1, 2)).toMatchObject({ special: 'signature', fill: '#eeeeee', rs: 2, cs: 3 });
    g = separateGridCells(g, { r0: 0, c0: 0, r1: 0, c1: 0 });
    expect(gridCellAt(g, 0, 0).special).toBe('signature');
    g = clearGridCells(g, { r0: 0, c0: 0, r1: 0, c1: 0 });
    expect(gridCellAt(g, 0, 0)).toMatchObject({ fill: '#eeeeee' });
    expect(gridCellAt(g, 0, 0).special).toBeUndefined();
    expect(putGridCell(base(), { r: 0, c: 0, bold: true }).cells).toHaveLength(1);
  });

  it('respeita os limites do quadro', () => {
    const wide = newGrid('g', { x: 0, y: 0, w: 300, h: 100 }, 20, 30);
    expect(insertTracks(wide, 'col', 0)).toBe(wide);
    expect(insertTracks(wide, 'row', 0)).toBe(wide);
    expect(splitCellInTwo(wide, 0, 0, 'col')).toBe(wide);
  });

  it('qualquer sequência de operações mantém o quadro íntegro', () => {
    let seed = 7;
    const rnd = (n: number): number => (seed = (seed * 48271) % 2147483647) % n;
    for (let run = 0; run < 300; run++) {
      let g = full();
      for (let step = 0; step < 25; step++) {
        const axis: GridAxis = rnd(2) ? 'col' : 'row';
        const n = (axis === 'col' ? g.cols : g.rows).length;
        const i = rnd(n);
        const j = Math.min(n - 1, i + rnd(3));
        const area = { r0: rnd(g.rows.length), c0: rnd(g.cols.length), r1: 0, c1: 0 };
        area.r1 = Math.min(g.rows.length - 1, area.r0 + rnd(3));
        area.c1 = Math.min(g.cols.length - 1, area.c0 + rnd(3));
        const ops: (() => StampGridEl)[] = [
          () => insertTracks(g, axis, rnd(n + 1)),
          () => deleteTracks(g, axis, [i, j]),
          () => duplicateTracks(g, axis, i, j),
          () => joinGridCells(g, area),
          () => separateGridCells(g, area),
          () => splitCellInTwo(g, area.r0, area.c0, axis),
          () => toggleTrackLock(g, axis, [i], rnd(2) === 0),
          () => dragDivider(g, axis, i, rnd(21) - 10),
          () => dragOuterEdge(g, axis, rnd(21) - 10),
          () => setTrackSizes(g, axis, [i, j], 2 + rnd(20)),
          () => resizeGridTracks(g, 20 + rnd(200), 10 + rnd(80)),
          () => setGridCount(g, 1 + rnd(8), 1 + rnd(8)),
        ];
        const k = rnd(ops.length);
        const next = ops[k]!();
        expect(gridConsistent(next), `rodada ${run}, passo ${step}, operação ${k}`).toBe(true);
        expect(ownerMatrix(next).length).toBe(next.rows.length);
        g = next;
      }
    }
  });
});

describe('selo acompanha o quadro', () => {
  const t: StampTemplate = {
    ...CLASSIC_STAMP,
    id: 't',
    w: 120,
    h: 50,
    revisions: undefined,
    elements: [
      base(),
      { id: 'above', kind: 'text', x: 0, y: 42, w: 50, h: 6, text: 'a', sizeMm: 2 },
      { id: 'right', kind: 'line', x1: 120, y1: 0, x2: 120, y2: 50, widthMm: 0.2 },
    ],
  };
  it('cresce junto e desloca o que está acima e à direita', () => {
    const next = replaceStampGrid(t, setTrackSizes(setTrackSizes(base(), 'col', [0], 50), 'row', [0], 15));
    expect([next.w, next.h]).toEqual([130, 55]);
    expect(next.elements[1]).toMatchObject({ y: 47, x: 0 });
    expect(next.elements[2]).toMatchObject({ x1: 130, x2: 130, y1: 0 });
    expect(replaceStampGrid(t, t.elements[0] as StampGridEl)).toBe(t);
  });
});
