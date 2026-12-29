import { useMemo, useRef, useState } from 'react';
import {
  allStampTemplates,
  cloneStampTemplate,
  customFieldKey,
  isBuiltinId,
  mapStampFieldRefs,
  newGrid,
  newStampTemplateId,
  replaceStampGrid,
  seloComoQuadro,
  type Project,
  type StampElement,
  type StampGridEl,
  type StampTemplate,
} from '@hestia/model';
import { useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { newHistory, pushHistory, redoHistory, undoHistory, type EditHistory } from '../../editor/stampEditorModel.ts';
import { stampTemplateLabel } from '../../editor/stampNames.ts';
import { cellSel, rangeOf, type CellSel } from '../../editor/stampSelection.ts';
import { blankTemplate, sampleSheet } from './stampEditorParts.tsx';

export const PENDING_GRID = 'grid-pending';
export const BLANK_ID = '__blank__';

export interface PendingBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Selo do zero: um quadro que já ocupa o bloco, pronto para receber os campos. */
export function starterTemplate(id: string, name: string): StampTemplate {
  const box = { x: 0, y: 0, w: 180, h: 48 };
  return { id, name, w: box.w, h: box.h, frameMm: 0.5, elements: [newGrid('grid-1', box, 4, 3)] };
}

const copyOf = (v: StampTemplate): StampTemplate => JSON.parse(JSON.stringify(v)) as StampTemplate;

/** Rascunho do selo: histórico de desfazer, gesto em andamento, seleção de elementos e de células. */
export function useStampDraft(templateId: string) {
  const { t, lang } = useT();
  const p: Project = useProject();
  const load = (id: string): StampTemplate => {
    if (id === BLANK_ID) return starterTemplate(newStampTemplateId(), t('se31_new_name'));
    const found = id ? allStampTemplates(p).find((x) => x.id === id) : undefined;
    if (!found) return blankTemplate(newStampTemplateId(), t('prn29_new_template_name'));
    if (isBuiltinId(found.id)) return cloneStampTemplate(seloComoQuadro(found), newStampTemplateId(), `${stampTemplateLabel(found, lang)} ${t('prn29_copy_suffix')}`);
    return copyOf(found);
  };
  const [hist, setHist] = useState<EditHistory<StampTemplate>>(() => newHistory(load(templateId)));
  const [live, setLive] = useState<StampTemplate | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [cells, setCells] = useState<CellSel | null>(null);
  const [pending, setPending] = useState<PendingBox | null>(null);
  const [drawing, setDrawing] = useState(false);
  const [shape, setShape] = useState({ rows: 3, cols: 2 });
  /** Sempre o rascunho mais novo, para eventos que chegam antes da próxima renderização. */
  const latest = useRef(hist.present);
  latest.current = hist.present;

  const base = live ?? hist.present;
  // O quadro ainda não criado aparece na prévia, para as linhas e colunas serem vistas antes de confirmar.
  const tpl = useMemo(() => (pending && pending.w > 0 && pending.h > 0 ? { ...base, elements: [...base.elements, newGrid(PENDING_GRID, pending, shape.rows, shape.cols)] } : base), [base, pending, shape]);
  const sheet = useMemo(() => sampleSheet(p, (k) => t(k)), [p, t]);

  const commit = (next: StampTemplate): void => {
    const clean = next.elements.some((e) => e.id === PENDING_GRID) ? { ...next, elements: next.elements.filter((e) => e.id !== PENDING_GRID) } : next;
    latest.current = clean;
    setHist((h) => pushHistory(h, clean));
  };
  const commitElements = (els: StampElement[]): void => commit({ ...latest.current, elements: els });
  /** Troca o quadro; se ele mudou de tamanho, o selo acompanha. */
  const patchGrid = (next: StampGridEl): void => commit(replaceStampGrid(latest.current, next));

  const selected = tpl.elements.filter((e) => sel.includes(e.id));
  const one = selected.length === 1 ? selected[0]! : null;
  /** Quadro em edição: o selecionado; sem nada selecionado, o primeiro do selo. */
  const grid: StampGridEl | null = one?.kind === 'grid' ? one : sel.length === 0 && !pending && !drawing ? (tpl.elements.find((e): e is StampGridEl => e.kind === 'grid') ?? null) : null;
  const range = grid ? rangeOf(grid, cells) : null;

  const reset = (next: StampTemplate): void => {
    latest.current = next;
    setSel([]);
    setCells(null);
    setPending(null);
    setDrawing(false);
    setLive(null);
    setHist(newHistory(next));
  };
  const selectCells = (next: CellSel | null): void => {
    setCells(next);
    if (next) setSel([next.id]);
  };
  /** Campo excluído do projeto: sai também do rascunho e do que o desfazer guarda. */
  const dropField = (id: string): void => {
    const key = customFieldKey(id);
    const clean = (x: StampTemplate): StampTemplate => mapStampFieldRefs(x, (k) => (k === key ? undefined : k));
    setHist((h) => ({ past: h.past.map(clean), present: clean(h.present), future: h.future.map(clean) }));
  };

  return {
    p,
    hist,
    tpl,
    live,
    sheet,
    sel,
    cells,
    selected,
    one,
    grid,
    range,
    pending,
    drawing,
    shape,
    stored: (p.stampTemplates ?? []).some((x) => x.id === tpl.id),
    setSel,
    setCells,
    selectCells,
    selectCell: (id: string, r: number, c: number): void => selectCells(cellSel(id, r, c)),
    setLive,
    setPending,
    setDrawing,
    setShape,
    commit,
    commitElements,
    patchGrid,
    reset,
    dropField,
    open: (id: string): void => reset(load(id)),
    undo: (): void => setHist(undoHistory),
    redo: (): void => setHist(redoHistory),
    present: (): StampTemplate => latest.current,
  };
}

export type StampDraft = ReturnType<typeof useStampDraft>;
