import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { gridLines, lockedTracks, dividerFree, replaceStampGrid, setTrackSizes, trackSizes, type GridAxis, type StampGridEl } from '@hestia/model';
import { useT } from '../../editor/i18n.ts';
import { formatMm, parseMm, dragTrackLine } from '../../editor/stampResize.ts';
import { trackSel } from '../../editor/stampSelection.ts';
import { vars } from '../kit/vars.ts';
import { Icon } from '../Icon.tsx';
import type { StampDraft } from './stampDraft.ts';

/** Área desenhada (mm do viewBox): a folga em volta do bloco e o tamanho total. */
export interface StampView {
  pad: number;
  vbW: number;
  vbH: number;
}

interface Props {
  ed: StampDraft;
  grid: StampGridEl;
  axis: GridAxis;
  view: StampView;
  /** Passo da grade (mm); 0 = livre. */
  step: number;
  onFit: (axis: GridAxis, index: number) => void;
  onMenu: (x: number, y: number) => void;
  /** Coluna/linha cuja medida está sendo digitada. */
  editing: number | null;
  onEditing: (index: number | null) => void;
}

const columnName = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : `A${String.fromCharCode(65 + i - 26)}`);
const pct = (v: number): string => `${Math.round(v * 1e5) / 1e3}%`;

/** Régua de colunas (no alto) ou de linhas (à esquerda): seleciona, mede, digita e arrasta. */
export function StampRuler({ ed, grid, axis, view, step, onFit, onMenu, editing, onEditing }: Props): ReactElement {
  const { t, lang } = useT();
  const ref = useRef<HTMLDivElement>(null);
  const drag = useRef<{ index: number; start: number; mmPerPx: number; grid: StampGridEl; id: number } | null>(null);
  const col = axis === 'col';
  const sizes = trackSizes(grid, axis);
  const lines = gridLines(grid);
  const locks = lockedTracks(grid, axis);
  const total = col ? view.vbW : view.vbH;
  /** Posição da linha `i` na régua (fração do viewBox). */
  const at = (i: number): number => (view.pad + (col ? lines.xs[i]! : ed.tpl.h - lines.ys[i]!)) / total;
  const picked = (i: number): boolean => !!ed.range && ed.cells?.id === grid.id && (col ? ed.cells.kind !== 'row' && i >= ed.range.c0 && i <= ed.range.c1 : ed.cells.kind !== 'col' && i >= ed.range.r0 && i <= ed.range.r1);

  const select = (i: number, extend: boolean): void => {
    const from = extend && ed.cells?.id === grid.id && ed.cells.kind === axis ? (col ? ed.cells.a.c : ed.cells.a.r) : i;
    ed.selectCells(trackSel(grid.id, axis, from, i));
  };
  const openInput = (i: number): void => {
    if (!(ed.cells?.kind === axis && picked(i))) select(i, false);
    onEditing(i);
  };
  const apply = (i: number, text: string): void => {
    const mm = parseMm(text);
    if (mm === null) return;
    const many = ed.cells?.kind === axis && picked(i);
    const current = ed.present().elements.find((e): e is StampGridEl => e.id === grid.id && e.kind === 'grid') ?? grid;
    const chosen = many && ed.range ? Array.from({ length: (col ? ed.range.c1 - ed.range.c0 : ed.range.r1 - ed.range.r0) + 1 }, (_, k) => (col ? ed.range!.c0 : ed.range!.r0) + k) : [i];
    ed.patchGrid(setTrackSizes(current, axis, chosen, mm));
  };

  const down = (index: number) => (e: PointerEvent<HTMLDivElement>): void => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const box = ref.current!.getBoundingClientRect();
    drag.current = { index, start: col ? e.clientX : e.clientY, mmPerPx: total / (col ? box.width : box.height), grid, id: e.pointerId };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const moved = (e: PointerEvent<HTMLDivElement>): StampGridEl | null => {
    const d = drag.current;
    if (!d) return null;
    return dragTrackLine(d.grid, axis, d.index, ((col ? e.clientX : e.clientY) - d.start) * d.mmPerPx, step, e.shiftKey);
  };
  const move = (e: PointerEvent<HTMLDivElement>): void => {
    const next = moved(e);
    if (next) ed.setLive(replaceStampGrid(ed.present(), next));
  };
  const up = (e: PointerEvent<HTMLDivElement>): void => {
    const next = moved(e);
    const origin = drag.current?.grid;
    drag.current = null;
    ed.setLive(null);
    if (next && next !== origin) ed.patchGrid(next);
  };

  return (
    <div ref={ref} className={`pr29-ruler ${axis}`} role="group" aria-label={t(col ? 'se31_ruler_cols' : 'se31_ruler_rows')}>
      {sizes.map((mm, i) => {
        const label = formatMm(mm, lang);
        const locked = locks.includes(i);
        const title = `${t(col ? 'se31_track_col' : 'se31_track_row', { n: col ? columnName(i) : i + 1, mm: label })}${locked ? ` · ${t('se31_locked')}` : ''}`;
        return (
          <div
            key={i}
            data-track={`${axis}:${i}`}
            className={`pr29-track${picked(i) ? ' on' : ''}${locked ? ' locked' : ''}`}
            style={vars({ '--a': pct(at(i)), '--l': pct(at(i + 1) - at(i)) })}
            title={title}
            onPointerDown={(e) => { if (e.button === 0) { e.preventDefault(); onEditing(null); select(i, e.shiftKey); } }}
            onContextMenu={(e) => { e.preventDefault(); if (!picked(i)) select(i, false); onMenu(e.clientX, e.clientY); }}
          >
            <span className="pr29-track-name">
              {col ? columnName(i) : i + 1}
              {locked ? <Icon name="lock" size={11} /> : null}
            </span>
            {editing === i ? (
              <MeasureInput
                key={i}
                initial={label}
                ariaLabel={t(col ? 'se31_measure_col' : 'se31_measure_row', { n: col ? columnName(i) : i + 1 })}
                onApply={(v) => apply(i, v)}
                onClose={(next) => onEditing(next === 0 ? null : Math.min(sizes.length - 1, Math.max(0, i + next)))}
              />
            ) : (
              <button type="button" className="pr29-track-mm" aria-label={title} onPointerDown={(e) => { e.stopPropagation(); if (e.shiftKey) { e.preventDefault(); select(i, true); } }} onClick={(e) => { if (!e.shiftKey) openInput(i); }}>{label}</button>
            )}
          </div>
        );
      })}
      {sizes.map((_, k) => {
        const i = k + 1;
        const edge = i === sizes.length;
        const free = edge ? !locks.includes(k) : dividerFree(grid, axis, i);
        /** Com Shift basta a faixa antes da divisa estar livre. */
        const grab = (e: PointerEvent<HTMLDivElement>): void => (free || (e.shiftKey && !locks.includes(k)) ? down(i)(e) : e.stopPropagation());
        return (
          <div
            key={`d${i}`}
            data-ruler-line={`${axis}:${i}`}
            className={`pr29-handle-line${free ? '' : ' blocked'}${edge ? ' edge' : ''}`}
            style={vars({ '--a': pct(at(i)) })}
            title={t(!free ? 'se31_divider_locked' : edge ? 'se31_edge' : 'se31_divider')}
            onPointerDown={grab}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onDoubleClick={() => onFit(axis, k)}
          />
        );
      })}
    </div>
  );
}

/** Campo da medida: Enter confirma, Tab passa à vizinha, Esc cancela (tratado pela guarda de Esc da janela). */
function MeasureInput({ initial, ariaLabel, onApply, onClose }: { initial: string; ariaLabel: string; onApply: (text: string) => void; onClose: (move: -1 | 0 | 1) => void }): ReactElement {
  const [text, setText] = useState(initial);
  /** Digitou algo: aplica mesmo que o número seja o desta faixa (vale para todas as selecionadas). */
  const dirty = useRef(false);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => ref.current?.select(), []);
  const finish = (move: -1 | 0 | 1, save: boolean): void => {
    if (done.current) return;
    // Esc (ver EscGuard): sai sem gravar.
    if (ref.current?.dataset['cancelled']) return;
    done.current = move === 0;
    if (save && dirty.current) onApply(text);
    dirty.current = false;
    onClose(move);
  };
  const key = (e: KeyboardEvent<HTMLInputElement>): void => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); finish(0, true); }
    else if (e.key === 'Tab') { e.preventDefault(); finish(e.shiftKey ? -1 : 1, true); }
  };
  return <input ref={ref} className="pr29-track-input" autoFocus inputMode="decimal" data-measure aria-label={ariaLabel} value={text} onChange={(e) => { dirty.current = true; setText(e.target.value); }} onKeyDown={key} onBlur={() => finish(0, true)} onPointerDown={(e) => e.stopPropagation()} />;
}
