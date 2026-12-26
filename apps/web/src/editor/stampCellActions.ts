import {
  deleteTracks,
  duplicateTracks,
  equalizeTracks,
  gridCellAt,
  insertTracks,
  joinGridCells,
  lockedTracks,
  rangeTracks,
  separateGridCells,
  splitCellInTwo,
  toggleTrackLock,
  type GridAxis,
  type GridRange,
  type StampGridEl,
} from '@hestia/model';
import type { Dict } from './i18n.ts';
import { cellSel, trackSel, type CellSel } from './stampSelection.ts';

/**
 * Ações de linhas, colunas e células sobre a seleção do quadro: a mesma lista alimenta o menu do botão direito e os
 * botões do painel.
 */
export interface GridAction {
  key: string;
  label: keyof Dict;
  group: 'insert' | 'tracks' | 'size' | 'cells';
  disabled: boolean;
  /** Quadro novo e a seleção que passa a valer. */
  run: () => { grid: StampGridEl; sel: CellSel | null; limit?: boolean };
}

export function gridActions(g: StampGridEl, sel: CellSel, range: GridRange): GridAction[] {
  const rows = rangeTracks(range, 'row');
  const cols = rangeTracks(range, 'col');
  const same = (grid: StampGridEl): { grid: StampGridEl; sel: CellSel; limit: boolean } => ({ grid, sel, limit: grid === g });
  const insert = (key: string, label: keyof Dict, axis: GridAxis, at: number): GridAction => ({
    key, label, group: 'insert', disabled: false,
    run: () => {
      const grid = insertTracks(g, axis, at);
      return { grid, sel: grid === g ? sel : trackSel(g.id, axis, at), limit: grid === g };
    },
  });
  const out: GridAction[] = [
    insert('ins-above', 'se31_ins_above', 'row', range.r0),
    insert('ins-below', 'se31_ins_below', 'row', range.r1 + 1),
    insert('ins-left', 'se31_ins_left', 'col', range.c0),
    insert('ins-right', 'se31_ins_right', 'col', range.c1 + 1),
  ];
  for (const axis of ['row', 'col'] as const) {
    if (sel.kind !== 'cells' && sel.kind !== axis) continue;
    const list = axis === 'row' ? rows : cols;
    const count = axis === 'row' ? g.rows.length : g.cols.length;
    const locked = list.every((i) => lockedTracks(g, axis).includes(i));
    const sfx = axis === 'row' ? 'rows' : 'cols';
    out.push(
      { key: `del-${axis}`, label: `se31_del_${sfx}`, group: 'tracks', disabled: list.length >= count, run: () => ({ grid: deleteTracks(g, axis, list), sel: cellSel(g.id, Math.min(range.r0, g.rows.length - 1 - (axis === 'row' ? list.length : 0)), Math.min(range.c0, g.cols.length - 1 - (axis === 'col' ? list.length : 0))) }) },
      { key: `dup-${axis}`, label: `se31_dup_${sfx}`, group: 'tracks', disabled: false, run: () => same(duplicateTracks(g, axis, list[0]!, list[list.length - 1]!)) },
      { key: `equal-${axis}`, label: `se31_equal_${sfx}`, group: 'size', disabled: list.filter((i) => !lockedTracks(g, axis).includes(i)).length < 2, run: () => ({ grid: equalizeTracks(g, axis, list), sel }) },
      { key: `lock-${axis}`, label: locked ? `se31_unlock_${sfx}` : `se31_lock_${sfx}`, group: 'size', disabled: false, run: () => ({ grid: toggleTrackLock(g, axis, list, !locked), sel }) },
    );
  }
  const anchor = gridCellAt(g, range.r0, range.c0);
  const whole = anchor.r + (anchor.rs ?? 1) - 1 >= range.r1 && anchor.c + (anchor.cs ?? 1) - 1 >= range.c1;
  const joined = g.cells.some((c) => ((c.rs ?? 1) > 1 || (c.cs ?? 1) > 1) && c.r <= range.r1 && c.r + (c.rs ?? 1) - 1 >= range.r0 && c.c <= range.c1 && c.c + (c.cs ?? 1) - 1 >= range.c0);
  const split = (key: string, label: keyof Dict, axis: GridAxis): GridAction => ({ key, label, group: 'cells', disabled: !whole, run: () => ({ ...same(splitCellInTwo(g, anchor.r, anchor.c, axis)), sel: cellSel(g.id, anchor.r, anchor.c) }) });
  out.push(
    { key: 'join', label: 'carimbo_merge', group: 'cells', disabled: whole, run: () => ({ grid: joinGridCells(g, range), sel: cellSel(g.id, range.r0, range.c0) }) },
    { key: 'separate', label: 'carimbo_split', group: 'cells', disabled: !joined, run: () => ({ grid: separateGridCells(g, range), sel: cellSel(g.id, range.r0, range.c0) }) },
    split('split-col', 'se31_split_h', 'col'),
    split('split-row', 'se31_split_v', 'row'),
  );
  return out;
}
