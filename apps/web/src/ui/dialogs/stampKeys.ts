import type { KeyboardEvent } from 'react';
import { clearGridCells, gridCellAt, type StampGridEl } from '@hestia/model';
import { moveElement } from '../../editor/stampEditorModel.ts';
import { cellSel, neighbourCell, nextCell, type Direction } from '../../editor/stampSelection.ts';
import { copyCells, pasteCells, type CellClip } from '../../editor/stampClipboard.ts';
import type { StampDraft } from './stampDraft.ts';

const ARROWS: Record<string, Direction> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };

export interface KeyContext {
  ed: StampDraft;
  step: number;
  clip: { current: CellClip | null };
  openCell: (grid: StampGridEl, r: number, c: number, typed?: string) => void;
  removeSelected: () => void;
}

/** Teclado da janela do selo: desfazer, navegação e edição de células, ou empurrar os elementos selecionados. */
export function stampKeyDown(e: KeyboardEvent, { ed, step, clip, openCell, removeSelected }: KeyContext): void {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  const mod = e.ctrlKey || e.metaKey;
  const key = e.key.toLowerCase();
  const stop = (): void => e.preventDefault();
  if (mod && key === 'z') { stop(); (e.shiftKey ? ed.redo : ed.undo)(); return; }
  if (mod && key === 'y') { stop(); ed.redo(); return; }
  // Botões e listas continuam respondendo ao Enter e ao Espaço.
  if (tag === 'BUTTON' && (e.key === 'Enter' || e.key === ' ')) return;
  const { grid, range, cells } = ed;
  if (grid && range && cells) {
    const at = gridCellAt(grid, cells.b.r, cells.b.c);
    const dir = ARROWS[e.key];
    if (mod && key === 'c') { stop(); clip.current = copyCells(grid, range); }
    else if (mod && key === 'v') { stop(); if (clip.current) ed.patchGrid(pasteCells(grid, range, clip.current)); }
    else if (mod && key === 'x') { stop(); clip.current = copyCells(grid, range); ed.patchGrid(clearGridCells(grid, range)); }
    else if (mod) return;
    else if (dir) {
      stop();
      const to = neighbourCell(grid, e.shiftKey ? cells.b : at, dir);
      ed.selectCells(e.shiftKey ? { id: grid.id, kind: 'cells', a: cells.a, b: to } : cellSel(grid.id, to.r, to.c));
    } else if (e.key === 'Tab') {
      stop();
      const to = nextCell(grid, at, e.shiftKey);
      ed.selectCells(cellSel(grid.id, to.r, to.c));
    } else if (e.key === 'Enter' || e.key === 'F2') { stop(); openCell(grid, at.r, at.c); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { stop(); ed.patchGrid(clearGridCells(grid, range)); }
    else if (e.key.length === 1 && !e.altKey) { stop(); openCell(grid, at.r, at.c, e.key); }
    return;
  }
  if (e.key === 'Delete' || e.key === 'Backspace') { stop(); removeSelected(); return; }
  const dir = ARROWS[e.key];
  if (!dir || ed.selected.length === 0) return;
  stop();
  const dx = dir === 'left' ? -step : dir === 'right' ? step : 0;
  const dy = dir === 'up' ? step : dir === 'down' ? -step : 0;
  const moved = new Map(ed.selected.map((x) => [x.id, moveElement(x, dx, dy)]));
  ed.commitElements(ed.present().elements.map((x) => moved.get(x.id) ?? x));
}
