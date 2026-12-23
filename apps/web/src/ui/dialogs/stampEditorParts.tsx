import type { ReactElement } from 'react';
import { gridLines, type Project, type ProjectStampField, type Sheet, type StampElement, type StampElementKind, type StampGridEl, type StampTemplate } from '@hestia/model';
import { stampFieldLabel } from '@hestia/render';
import { newSheet } from '../../editor/sheetActions.ts';
import { elementBox, type StampAlignMode, type StampHandle } from '../../editor/stampEditorModel.ts';
import type { Lang, useT } from '../../editor/i18n.ts';

export const ADD_KINDS: readonly Exclude<StampElementKind, 'grid'>[] = ['line', 'rect', 'text', 'field', 'logo'];
export const ALIGN_MODES: readonly StampAlignMode[] = ['left', 'centerX', 'right', 'bottom', 'centerY', 'top'];
/** Distância (em px de tela) em que um elemento "gruda" nos outros ao mover. */
export const SNAP_PX = 6;

export type Gesture =
  /** `px` é o ponto de tela do início: um clique com tremida não desloca nada. */
  | { kind: 'move'; start: { x: number; y: number }; px: { x: number; y: number }; ids: string[]; moved: boolean }
  | { kind: 'resize'; start: { x: number; y: number }; id: string; handle: StampHandle }
  | { kind: 'draw'; start: { x: number; y: number } }
  | { kind: 'divider'; start: { x: number; y: number }; id: string; axis: 'col' | 'row'; index: number };

/** Faixas de arraste sobre as divisórias do quadro selecionado (`t` = espessura de toque em mm). */
export function GridDividers({ grid, blockH, t }: { grid: StampGridEl; blockH: number; t: number }): ReactElement {
  const { xs, ys } = gridLines(grid);
  return (
    <g>
      {xs.slice(1, -1).map((x, i) => <rect key={`c${i}`} data-div={`col:${i + 1}`} className="pr29-div col" x={x - t / 2} y={blockH - grid.y - grid.h} width={t} height={grid.h} />)}
      {ys.slice(1, -1).map((y, i) => <rect key={`r${i}`} data-div={`row:${i + 1}`} className="pr29-div row" x={grid.x} y={blockH - y - t / 2} width={grid.w} height={t} />)}
    </g>
  );
}

/** Prancha de exemplo para a prévia: dados fictícios no idioma ativo. */
export function sampleSheet(p: Project, tr: (k: 'prn29_sample_project' | 'prn29_sample_client' | 'prn29_sample_author' | 'prn29_sample_responsible' | 'prn29_sample_address' | 'prn29_sample_status' | 'prn29_sample_free' | 'prn29_sample_discipline') => string): Sheet {
  const base = newSheet({ ...p, sheets: [] }, new Date(2026, 0, 15));
  return {
    ...base,
    number: 'A-101',
    name: base.name,
    discipline: tr('prn29_sample_discipline'),
    titleBlock: {
      project: tr('prn29_sample_project'),
      client: tr('prn29_sample_client'),
      author: tr('prn29_sample_author'),
      date: base.titleBlock.date,
      revision: 'R01',
      address: tr('prn29_sample_address'),
      responsible: tr('prn29_sample_responsible'),
      status: tr('prn29_sample_status'),
      free: tr('prn29_sample_free'),
    },
    viewports: [],
  };
}

export function blankTemplate(id: string, name: string): StampTemplate {
  return {
    id,
    name,
    w: 120,
    h: 40,
    frameMm: 0.5,
    elements: [
      { id: 'field-1', kind: 'field', field: 'project', x: 3, y: 26, w: 114, h: 10, sizeMm: 4, fit: true },
      { id: 'field-2', kind: 'field', field: 'sheetTitle', x: 3, y: 14, w: 114, h: 8, sizeMm: 3, fit: true },
      { id: 'field-3', kind: 'field', field: 'date', x: 3, y: 3, w: 56, h: 6, sizeMm: 2.5, fit: true },
    ],
  };
}

export function unionBox(els: readonly StampElement[]): { x: number; y: number; w: number; h: number } {
  const bs = els.map(elementBox);
  const x0 = Math.min(...bs.map((b) => b.x));
  const y0 = Math.min(...bs.map((b) => b.y));
  const x1 = Math.max(...bs.map((b) => b.x + b.w));
  const y1 = Math.max(...bs.map((b) => b.y + b.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

type TFn = ReturnType<typeof useT>['t'];

export function elementLabel(e: StampElement, lang: Lang, t: TFn, fields?: readonly ProjectStampField[]): string {
  switch (e.kind) {
    case 'line': return t('prn29_add_line');
    case 'rect': return t('prn29_add_rect');
    case 'text': return `${t('prn29_add_text')}: ${e.textKey ? stampFieldLabel(e.textKey, lang) : e.text}`;
    case 'field': return `${t('prn29_add_field')}: ${stampFieldLabel(e.field, lang, fields) || t('carimbo_field_missing')}`;
    case 'logo': return t('prn29_add_logo');
    case 'grid': return `${t('carimbo_grid')} ${e.rows.length} × ${e.cols.length}`;
  }
}

/** Grade de mm de papel: linhas finas a cada passo (se couberem) e mais forte a cada 10 mm. */
export function GridMm({ w, h, step, mmPerPx }: { w: number; h: number; step: number; mmPerPx: number }): ReactElement {
  const fine = step / mmPerPx >= 5;
  const xs: number[] = [];
  const ys: number[] = [];
  const stepEff = fine ? step : 10;
  for (let x = 0; x <= w + 1e-9; x += stepEff) xs.push(Math.round(x * 1e6) / 1e6);
  for (let y = 0; y <= h + 1e-9; y += stepEff) ys.push(Math.round(y * 1e6) / 1e6);
  return (
    <g className="pr29-grid" pointerEvents="none">
      {xs.map((x) => <line key={`x${x}`} className={x % 10 === 0 ? 'major' : undefined} x1={x} y1={0} x2={x} y2={h} />)}
      {ys.map((y) => <line key={`y${y}`} className={y % 10 === 0 ? 'major' : undefined} x1={0} y1={h - y} x2={w} y2={h - y} />)}
    </g>
  );
}
