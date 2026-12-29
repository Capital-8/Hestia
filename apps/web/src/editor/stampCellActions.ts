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
  /** Grupo fixo: as ações não mudam de lugar; as sem uso na seleção ficam esmaecidas. */
  group: 'row' | 'col' | 'cells';
  disabled: boolean;
  /** Quadro novo e a seleção que passa a valer. */
  run: () => { grid: StampGridEl; sel: CellSel | null; limit?: boolean };
}

export function gridActions(g: StampGridEl, sel: CellSel, range: GridRange): GridAction[] {
  const rows = rangeTracks(range, 'row');
  const cols = rangeTracks(range, 'col');
  const same = (grid: StampGridEl): { grid: StampGridEl; sel: CellSel; limit: boolean } => ({ grid, sel, limit: grid === g });
  const out: GridAction[] = [];
  for (const axis of ['row', 'col'] as const) {
    const list = axis === 'row' ? rows : cols;
    const count = axis === 'row' ? g.rows.length : g.cols.length;
    const locked = list.every((i) => lockedTracks(g, axis).includes(i));
    const sfx = axis === 'row' ? 'rows' : 'cols';
    /** Coluna inteira marcada não oferece ações de linha, e vice-versa. */
    const off = sel.kind !== 'cells' && sel.kind !== axis;
    const insert = (key: string, label: keyof Dict, at: number): GridAction => ({
      key, label, group: axis, disabled: off,
      run: () => {
        const grid = insertTracks(g, axis, at);
        return { grid, sel: grid === g ? sel : trackSel(g.id, axis, at), limit: grid === g };
      },
    });
    const first = axis === 'row' ? range.r0 : range.c0;
    const last = axis === 'row' ? range.r1 : range.c1;
    out.push(
      insert(axis === 'row' ? 'ins-above' : 'ins-left', axis === 'row' ? 'se31_ins_above' : 'se31_ins_left', first),
      insert(axis === 'row' ? 'ins-below' : 'ins-right', axis === 'row' ? 'se31_ins_below' : 'se31_ins_right', last + 1),
      { key: `del-${axis}`, label: `se31_del_${sfx}`, group: axis, disabled: off || list.length >= count, run: () => ({ grid: deleteTracks(g, axis, list), sel: cellSel(g.id, Math.min(range.r0, g.rows.length - 1 - (axis === 'row' ? list.length : 0)), Math.min(range.c0, g.cols.length - 1 - (axis === 'col' ? list.length : 0))) }) },
      { key: `dup-${axis}`, label: `se31_dup_${sfx}`, group: axis, disabled: off, run: () => same(duplicateTracks(g, axis, list[0]!, list[list.length - 1]!)) },
      { key: `equal-${axis}`, label: `se31_equal_${sfx}`, group: axis, disabled: off || list.filter((i) => !lockedTracks(g, axis).includes(i)).length < 2, run: () => ({ grid: equalizeTracks(g, axis, list), sel }) },
      { key: `lock-${axis}`, label: locked ? `se31_unlock_${sfx}` : `se31_lock_${sfx}`, group: axis, disabled: off, run: () => ({ grid: toggleTrackLock(g, axis, list, !locked), sel }) },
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
