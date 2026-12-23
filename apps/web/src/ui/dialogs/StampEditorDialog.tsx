/* eslint-disable max-lines -- uma janela só: gestos da prévia, lista de elementos e painel de propriedades dividem o mesmo estado. */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import {
  STAMP_ALIGNS,
  STAMP_FIELD_KEYS,
  customFieldKey,
  gridCellAt,
  gridCellBox,
  gridHit,
  gridLines,
  isBuiltinId,
  isCustomFieldKey,
  mapStampFieldRefs,
  moveGridDivider,
  newGrid,
  rangeBetween,
  setGridCell,
  cellsInRange,
  newStampTemplateId,
  allStampTemplates,
  stampTemplateIssue,
  exportStampTemplate,
  parseStampTemplateFile,
  cloneStampTemplate,
  type StampElement,
  type StampElementKind,
  type GridRange,
  type StampFieldRef,
  type StampGridEl,
  type StampTemplate,
} from '@hestia/model';
import { stampFieldLabel, stampPreviewParts } from '@hestia/render';
import { editor, useProject } from '../../editor/controller.ts';
import { readImageFile } from '../../editor/sheetImages.ts';
import { saveText } from '../../editor/saveText.ts';
import { importStampFieldsAction, removeStampTemplateAction, saveStampTemplateAction } from '../../editor/stampActions.ts';
import {
  STAMP_GRID_DEFAULT,
  STAMP_GRID_STEPS,
  alignElements,
  dragBox,
  elementBox,
  freshElementId,
  handlePoint,
  handlesOf,
  moveElement,
  newHistory,
  newStampElement,
  pushHistory,
  redoHistory,
  resizeElement,
  snapElement,
  snapMm,
  snapMoveToTargets,
  snapTargets,
  undoHistory,
  type EditHistory,
  type StampAlignMode,
  type StampHandle,
} from '../../editor/stampEditorModel.ts';
import { stampTemplateLabel } from '../../editor/stampNames.ts';
import { useUi } from '../../editor/state.ts';
import { useT } from '../../editor/i18n.ts';
import { vars } from '../kit/vars.ts';
import { Alternar, Aviso, Botao, CampoNumero, CampoTexto, LinhaCampo, Lista, Rodape, Secao, Vazio } from '../kit/index.ts';
import { type Gesture, ADD_KINDS, ALIGN_MODES, SNAP_PX, GridDividers, GridMm, blankTemplate, elementLabel, sampleSheet, unionBox } from './stampEditorParts.tsx';
import { GroupContent } from '../sheet/SheetGroupContent.tsx';
import { Dialog } from './Dialog.tsx';
import { StampGridPanel } from './stampGridPanel.tsx';
import { StampFieldList } from './StampFields.tsx';
import './kitMigrados.css';
import './stampEditor.css';

const PENDING_GRID = 'grid-pending';

/**
 * Editor de carimbo (0.2.9): desenha o carimbo da prancha com linhas, retângulos, textos fixos, campos e logotipo.
 * Posição e tamanho por alças, grade de mm de papel, desfazer local; salva como modelo do projeto e exporta/importa
 * como arquivo. Os modelos embutidos abrem como cópia (o original não muda).
 */
export function StampEditorDialog({ templateId }: { templateId: string }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const [hist, setHist] = useState<EditHistory<StampTemplate>>(() => {
    const found = templateId ? allStampTemplates(p).find((x) => x.id === templateId) : undefined;
    if (!found) return newHistory(blankTemplate(newStampTemplateId(), t('prn29_new_template_name')));
    if (isBuiltinId(found.id)) return newHistory(cloneStampTemplate(found, newStampTemplateId(), `${stampTemplateLabel(found, lang)} ${t('prn29_copy_suffix')}`));
    return newHistory(JSON.parse(JSON.stringify(found)) as StampTemplate);
  });
  const [live, setLive] = useState<StampTemplate | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [gridStep, setGridStep] = useState<number>(STAMP_GRID_DEFAULT);
  const [snapOn, setSnapOn] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [msg, setMsg] = useState<{ level: 'erro' | 'ok'; text: string } | null>(null);
  /** Ferramenta Quadro: arrastando a área (`drawing`) e depois informando linhas e colunas (`pending`). */
  const [drawing, setDrawing] = useState(false);
  const [pending, setPending] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [shape, setShape] = useState({ rows: 3, cols: 2 });
  /** Células marcadas no quadro selecionado: onde o clique começou e onde a seleção foi estendida. */
  const [cells, setCells] = useState<{ id: string; a: { r: number; c: number }; b: { r: number; c: number } } | null>(null);
  const gesture = useRef<Gesture | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const base = live ?? hist.present;
  // O quadro ainda não criado aparece na prévia, para as linhas e colunas serem vistas antes de confirmar.
  const tpl = useMemo(() => (pending && pending.w > 0 && pending.h > 0 ? { ...base, elements: [...base.elements, newGrid(PENDING_GRID, pending, shape.rows, shape.cols)] } : base), [base, pending, shape]);
  const sheet = useMemo(() => sampleSheet(p, (k) => t(k)), [p, t]);
  const parts = useMemo(() => stampPreviewParts(p, tpl, sheet, lang), [p, tpl, sheet, lang]);
  const stored = (p.stampTemplates ?? []).some((x) => x.id === tpl.id);
  const selected = tpl.elements.filter((e) => sel.includes(e.id));
  const one = selected.length === 1 ? selected[0]! : null;
  const grid = one?.kind === 'grid' ? one : null;
  const inside = grid && cells?.id === grid.id && Math.max(cells.a.r, cells.b.r) < grid.rows.length && Math.max(cells.a.c, cells.b.c) < grid.cols.length;
  const range: GridRange | null = inside ? rangeBetween(grid, gridCellAt(grid, cells.a.r, cells.a.c), gridCellAt(grid, cells.b.r, cells.b.c)) : null;
  const fields = p.stampFields ?? [];

  // O quadro da prévia (ainda não criado) nunca entra no histórico.
  const commit = (next: StampTemplate): void => setHist((h) => pushHistory(h, next.elements.some((e) => e.id === PENDING_GRID) ? { ...next, elements: next.elements.filter((e) => e.id !== PENDING_GRID) } : next));
  const withElements = (base: StampTemplate, els: StampElement[]): StampTemplate => ({ ...base, elements: els });
  const patchEl = (id: string, patch: Partial<StampElement>): void => commit(withElements(tpl, tpl.elements.map((e) => (e.id === id ? ({ ...e, ...patch } as StampElement) : e))));

  // Zoom da prévia: o desenho cabe na área; o que vale para alças e captura é o tamanho do mm em pixels.
  const pad = Math.max(tpl.w, tpl.h) * 0.05 + 4;
  const vbW = tpl.w + pad * 2;
  const vbH = tpl.h + pad * 2;
  const mmPerPx = (): number => {
    const r = svgRef.current?.getBoundingClientRect();
    return r && r.width > 0 ? Math.max(vbW / r.width, vbH / r.height) : 0.2;
  };
  const handleSize = Math.max(vbW, vbH) / 90;

  const toMm = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const q = pt.matrixTransform(ctm.inverse());
    return { x: q.x, y: tpl.h - q.y };
  };

  const onDown = (e: PointerEvent<SVGSVGElement>): void => {
    // Leva o foco para a área: grava o campo que estava sendo digitado e liga os atalhos.
    wrapRef.current?.focus({ preventScroll: true });
    const target = e.target as Element;
    const handleEl = target.closest('[data-handle]');
    const divEl = target.closest('[data-div]');
    const elEl = target.closest('[data-el]');
    const mm = toMm(e);
    if (drawing) {
      gesture.current = { kind: 'draw', start: mm };
      setSel([]);
      setPending({ ...mm, w: 0, h: 0 });
    } else if (pending) {
      return;
    } else if (handleEl && one) {
      gesture.current = { kind: 'resize', start: mm, id: one.id, handle: handleEl.getAttribute('data-handle') as StampHandle };
    } else if (divEl && grid) {
      const [axis, index] = divEl.getAttribute('data-div')!.split(':');
      gesture.current = { kind: 'divider', start: mm, id: grid.id, axis: axis as 'col' | 'row', index: Number(index) };
    } else if (elEl) {
      const id = elEl.getAttribute('data-el')!;
      const el = tpl.elements.find((x) => x.id === id);
      const hit = el?.kind === 'grid' ? gridHit(el, mm) : null;
      // Shift no quadro já selecionado estende a seleção de células.
      if (e.shiftKey && hit && grid?.id === id && cells?.id === id) {
        setCells({ ...cells, b: { r: hit.r, c: hit.c } });
        return;
      }
      const next = e.shiftKey ? (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]) : sel.includes(id) ? sel : [id];
      setSel(next);
      setCells(hit ? { id, a: { r: hit.r, c: hit.c }, b: { r: hit.r, c: hit.c } } : null);
      gesture.current = { kind: 'move', start: mm, px: { x: e.clientX, y: e.clientY }, ids: next, moved: false };
    } else {
      setSel([]);
      setCells(null);
      return;
    }
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onMove = (e: PointerEvent<SVGSVGElement>): void => {
    const g = gesture.current;
    if (!g) return;
    const mm = toMm(e);
    const rawX = mm.x - g.start.x;
    const rawY = mm.y - g.start.y;
    const from = hist.present;
    const step = snapOn ? gridStep : 0;
    if (g.kind === 'draw') {
      setPending(dragBox(g.start, mm, from, step));
    } else if (g.kind === 'move') {
      if (!g.moved && Math.hypot(e.clientX - g.px.x, e.clientY - g.px.y) < 4) return;
      g.moved = true;
      const orig = from.elements.filter((x) => g.ids.includes(x.id));
      if (orig.length === 0) return;
      let dx = rawX;
      let dy = rawY;
      if (snapOn) {
        const box = unionBox(orig);
        const s = snapMoveToTargets(box, dx, dy, snapTargets(from, g.ids), mmPerPx() * SNAP_PX);
        const gx = snapMm(box.x + dx, gridStep) - box.x;
        const gy = snapMm(box.y + dy, gridStep) - box.y;
        dx = s.dx !== dx ? s.dx : gx;
        dy = s.dy !== dy ? s.dy : gy;
      }
      setLive(withElements(from, from.elements.map((x) => (g.ids.includes(x.id) ? moveElement(x, dx, dy) : x))));
    } else if (g.kind === 'resize') {
      setLive(withElements(from, from.elements.map((x) => {
        if (x.id !== g.id) return x;
        const next = resizeElement(x, g.handle, rawX, rawY);
        return snapOn ? snapElement(next, gridStep) : next;
      })));
    } else {
      setLive(withElements(from, from.elements.map((x) => {
        if (x.id !== g.id || x.kind !== 'grid') return x;
        const lines = gridLines(x);
        const at = g.axis === 'col' ? lines.xs[g.index]! : lines.ys[g.index]!;
        const to = snapMm(at + (g.axis === 'col' ? rawX : rawY), step);
        // Linhas contam de cima para baixo e o y do bloco sobe.
        return moveGridDivider(x, g.axis, g.index, g.axis === 'col' ? to - at : at - to);
      })));
    }
  };

  const onUp = (): void => {
    const g = gesture.current;
    gesture.current = null;
    if (g?.kind === 'draw') {
      setDrawing(false);
      if (!pending || pending.w < 4 || pending.h < 3) setPending(null);
      return;
    }
    if (live) commit(live);
    setLive(null);
  };

  const startGrid = (): void => {
    setPending(null);
    setSel([]);
    setCells(null);
    setDrawing((v) => !v);
  };
  const cancelGrid = (): void => {
    setDrawing(false);
    setPending(null);
  };
  const createGrid = (): void => {
    if (!pending) return;
    const id = freshElementId(hist.present, 'grid');
    commit(withElements(hist.present, [...hist.present.elements, newGrid(id, pending, shape.rows, shape.cols)]));
    cancelGrid();
    setSel([id]);
    setCells({ id, a: { r: 0, c: 0 }, b: { r: 0, c: 0 } });
  };
  const patchGrid = (next: StampGridEl): void => commit(withElements(hist.present, hist.present.elements.map((e) => (e.id === next.id ? next : e))));
  /** Campo excluído do projeto: sai também do rascunho e do que o desfazer guarda. */
  const dropField = (id: string): void => {
    const key = customFieldKey(id);
    const clean = (x: StampTemplate): StampTemplate => mapStampFieldRefs(x, (k) => (k === key ? undefined : k));
    setHist((h) => ({ past: h.past.map(clean), present: clean(h.present), future: h.future.map(clean) }));
  };

  const add = (kind: StampElementKind): void => {
    const id = freshElementId(tpl, kind);
    const off = (tpl.elements.length % 6) * 2;
    const el = newStampElement(kind, id, { x: snapMm(4 + off, gridStep), y: snapMm(4 + off, gridStep) });
    commit(withElements(tpl, [...tpl.elements, el]));
    setSel([id]);
  };
  const removeSel = (): void => {
    if (sel.length === 0) return;
    commit(withElements(tpl, tpl.elements.filter((e) => !sel.includes(e.id))));
    setSel([]);
  };
  const duplicateSel = (): void => {
    if (selected.length === 0) return;
    const copies = selected.map((e) => moveElement({ ...e, id: freshElementId({ elements: [...tpl.elements] }, e.kind) + `-${e.id}` }, 2, -2));
    commit(withElements(tpl, [...tpl.elements, ...copies]));
    setSel(copies.map((c) => c.id));
  };
  const align = (mode: StampAlignMode): void => {
    const done = new Map(alignElements(selected, mode).map((e) => [e.id, e]));
    commit(withElements(tpl, tpl.elements.map((e) => done.get(e.id) ?? e)));
  };
  const nudge = (dx: number, dy: number): void => {
    if (selected.length === 0) return;
    const moved = new Map(selected.map((e) => [e.id, moveElement(e, dx, dy)]));
    commit(withElements(tpl, tpl.elements.map((e) => moved.get(e.id) ?? e)));
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const tag = (e.target as HTMLElement).tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape' && (drawing || pending)) {
      e.preventDefault();
      e.stopPropagation();
      cancelGrid();
      return;
    }
    const step = gridStep;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      setHist((h) => (e.shiftKey ? redoHistory(h) : undoHistory(h)));
    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      setHist((h) => redoHistory(h));
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      // Com células preenchidas marcadas, apaga o conteúdo; senão apaga o elemento.
      const filled = grid && range ? cellsInRange(grid, range).filter((c) => c.field !== undefined || c.text) : [];
      if (grid && filled.length > 0) {
        patchGrid(filled.reduce((g, c) => {
          const empty = { ...c };
          delete empty.text;
          delete empty.field;
          delete empty.label;
          return setGridCell(g, empty);
        }, grid));
      } else removeSel();
    } else if (e.key === 'ArrowLeft') nudge(-step, 0);
    else if (e.key === 'ArrowRight') nudge(step, 0);
    else if (e.key === 'ArrowUp') nudge(0, step);
    else if (e.key === 'ArrowDown') nudge(0, -step);
    else return;
    if (e.key.startsWith('Arrow')) e.preventDefault();
  };

  // Troca de modelo na lista: abre outro no mesmo editor (cópia, se for embutido).
  const choices = allStampTemplates(p);
  const open = (id: string): void => {
    const found = id === '__blank__' ? { ...blankTemplate(newStampTemplateId(), t('prn29_new_template_name')), elements: [] } : choices.find((x) => x.id === id);
    if (!found) return;
    setSel([]);
    setCells(null);
    cancelGrid();
    setLive(null);
    setMsg(null);
    setHist(newHistory(isBuiltinId(found.id) ? cloneStampTemplate(found, newStampTemplateId(), `${stampTemplateLabel(found, lang)} ${t('prn29_copy_suffix')}`) : (JSON.parse(JSON.stringify(found)) as StampTemplate)));
  };

  const save = (): void => {
    const issue = stampTemplateIssue(base, lang);
    if (issue) return setMsg({ level: 'erro', text: issue });
    const err = saveStampTemplateAction(editor.store, base);
    if (err) return setMsg({ level: 'erro', text: err });
    setMsg({ level: 'ok', text: t('prn29_saved') });
  };
  const removeStored = (): void => {
    const err = removeStampTemplateAction(editor.store, tpl.id);
    if (err) return setMsg({ level: 'erro', text: err });
    close();
  };
  const exportFile = async (): Promise<void> => {
    const status = await saveText(`${tpl.name.trim() || 'carimbo'}.hestia-stamp.json`, exportStampTemplate(base, fields));
    useUi.setState({ status });
  };
  const importFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    const r = parseStampTemplateFile(await file.text(), newStampTemplateId(), lang);
    if ('error' in r) return setMsg({ level: 'erro', text: r.error });
    const merged = importStampFieldsAction(editor.store, r.fields);
    if ('error' in merged) return setMsg({ level: 'erro', text: merged.error });
    setSel([]);
    setCells(null);
    cancelGrid();
    setHist(newHistory(mapStampFieldRefs(r.template, (k) => (isCustomFieldKey(k) ? customFieldKey(merged.idMap[k.slice(k.indexOf(':') + 1)] ?? k.slice(k.indexOf(':') + 1)) : k))));
    setMsg({ level: 'ok', text: merged.added.length > 0 ? t('carimbo_fields_added', { names: merged.added.join(', ') }) : t('prn29_imported') });
  };
  const pickLogo = async (file: File | undefined): Promise<void> => {
    if (!file || !one || one.kind !== 'logo') return;
    try {
      patchEl(one.id, { src: await readImageFile(file) });
    } catch {
      setMsg({ level: 'erro', text: t('prn29_err_image') });
    }
  };

  // Atalhos globais de Ctrl+Z quando o foco está no corpo do diálogo, sem depender do foco na área de desenho.
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => wrapRef.current?.focus(), []);

  const num = (id: string, label: string, value: number, onCommit: (v: number) => void, min = 0): ReactElement => (
    <LinhaCampo rotulo={label} id={id}>
      <CampoNumero id={id} value={value} decimals={2} unit="mm" min={min} onCommit={onCommit} /> {/* units-ok: medida do carimbo em mm de papel */}
    </LinhaCampo>
  );
  const fieldOptions: { valor: string; rotulo: string }[] = [...STAMP_FIELD_KEYS.map((k) => ({ valor: k as string, rotulo: stampFieldLabel(k, lang) })), ...fields.map((f) => ({ valor: customFieldKey(f.id) as string, rotulo: f.name }))];

  const props = one ? (
    <>
    {grid ? <StampGridPanel grid={grid} range={range} fieldOptions={fieldOptions} fields={fields} onChange={patchGrid} onRange={(r) => setCells({ id: grid.id, a: { r: r.r0, c: r.c0 }, b: { r: r.r0, c: r.c0 } })} /> : null}
    <Secao titulo={t('prn29_props_element')}>
      {one.kind === 'line' ? (
        <>
          {num('pe-x1', 'X1', one.x1, (v) => patchEl(one.id, { x1: v }), -9999)}
          {num('pe-y1', 'Y1', one.y1, (v) => patchEl(one.id, { y1: v }), -9999)}
          {num('pe-x2', 'X2', one.x2, (v) => patchEl(one.id, { x2: v }), -9999)}
          {num('pe-y2', 'Y2', one.y2, (v) => patchEl(one.id, { y2: v }), -9999)}
          {num('pe-wd', t('prn29_line_width'), one.widthMm, (v) => patchEl(one.id, { widthMm: v }))}
        </>
      ) : (
        <>
          {num('pe-x', 'X', one.x, (v) => patchEl(one.id, { x: v }), -9999)}
          {num('pe-y', 'Y', one.y, (v) => patchEl(one.id, { y: v }), -9999)}
          {num('pe-w', t('prn29_width'), one.w, (v) => patchEl(one.id, { w: Math.max(1, v) }), 1)}
          {num('pe-h', t('prn29_height'), one.h, (v) => patchEl(one.id, { h: Math.max(1, v) }), 1)}
        </>
      )}
      {one.kind === 'rect' ? num('pe-rwd', t('prn29_line_width'), one.widthMm, (v) => patchEl(one.id, { widthMm: v })) : null}
      {one.kind === 'text' ? (
        <LinhaCampo rotulo={t('prn29_text')} id="pe-text">
          <CampoTexto id="pe-text" value={one.text} onCommit={(v) => patchEl(one.id, { text: v, textKey: undefined })} />
        </LinhaCampo>
      ) : null}
      {one.kind === 'field' ? (
        <>
          <LinhaCampo rotulo={t('prn29_field')} id="pe-field">
            <Lista id="pe-field" value={one.field} opcoes={fieldOptions} onChange={(v) => patchEl(one.id, { field: v as StampFieldRef })} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('prn29_field_label')} id="pe-label" dica={t('prn29_field_label_hint')}>
            <CampoTexto id="pe-label" value={one.label ?? ''} placeholder={t('prn29_field_label_default')} onCommit={(v) => patchEl(one.id, { label: v === '' ? undefined : v })} />
          </LinhaCampo>
          <div className="km-row">
            <Alternar id="pe-nolabel" checked={one.label === ''} onChange={(v) => patchEl(one.id, { label: v ? '' : undefined })}>{t('prn29_value_only')}</Alternar>
          </div>
        </>
      ) : null}
      {one.kind === 'text' || one.kind === 'field' ? (
        <>
          {num('pe-size', t('prn29_text_size'), one.sizeMm, (v) => patchEl(one.id, { sizeMm: Math.max(0.5, v) }), 0.5)}
          <LinhaCampo rotulo={t('prn29_align')} id="pe-align">
            <Lista id="pe-align" value={one.align ?? 'left'} opcoes={STAMP_ALIGNS.map((a) => ({ valor: a, rotulo: t(`prn29_align_${a}` as const) }))} onChange={(v) => patchEl(one.id, { align: v as 'left' | 'center' | 'right' })} />
          </LinhaCampo>
          <div className="km-row">
            <Alternar id="pe-fit" checked={one.fit === true} onChange={(v) => patchEl(one.id, { fit: v })}>{t('prn29_fit')}</Alternar>
          </div>
        </>
      ) : null}
      {one.kind === 'logo' ? (
        <div className="km-row">
          <Botao onClick={() => fileRef.current?.click()}>{t('prn29_choose_image')}</Botao>
          {one.src ? <Botao onClick={() => patchEl(one.id, { src: undefined })}>{t('prn29_remove_image')}</Botao> : null}
          <span className="km-faint">{one.src ? t('prn29_image_own') : t('prn29_image_sheet')}</span>
        </div>
      ) : null}
    </Secao>
    </>
  ) : selected.length > 1 ? (
    <Secao titulo={t('prn29_align_title')}>
      <div className="km-row">
        {ALIGN_MODES.map((m) => (
          <Botao key={m} variante="small" onClick={() => align(m)}>{t(`prn29_align_${m}` as const)}</Botao>
        ))}
      </div>
    </Secao>
  ) : (
    <Vazio>{t('prn29_select_hint')}</Vazio>
  );

  return (
    <Dialog
      id="stamp-editor"
      title={t('prn29_stamp_editor')}
      sub={stampTemplateLabel(tpl, lang)}
      onClose={close}
      size="XG"
      footer={
        <Rodape
          onExcluir={stored ? removeStored : undefined}
          esquerda={
            <>
              <Botao onClick={() => importRef.current?.click()}>{t('prn29_import')}</Botao>
              <Botao onClick={() => void exportFile()}>{t('prn29_export')}</Botao>
            </>
          }
          onCancelar={close}
          onOk={save}
          rotuloOk={t('prn29_save_template')}
        />
      }
    >
      <input ref={fileRef} type="file" accept="image/png,image/jpeg" hidden aria-label={t('prn29_choose_image')} onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={importRef} type="file" accept=".json,application/json" hidden aria-label={t('prn29_import')} onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
      <div className="pr29-editor" ref={wrapRef} tabIndex={0} onKeyDown={onKey}>
        <div className="pr29-side">
          <Secao titulo={t('prn29_template')}>
            <LinhaCampo rotulo={t('prn29_open_other')} id="se-open">
              <Lista id="se-open" value={stored ? tpl.id : ''} opcoes={[{ valor: '', rotulo: t('prn29_unsaved') }, { valor: '__blank__', rotulo: t('carimbo_blank') }, ...choices.map((c) => ({ valor: c.id, rotulo: stampTemplateLabel(c, lang) }))]} onChange={open} />
            </LinhaCampo>
            <LinhaCampo rotulo={t('col_name')} id="se-name">
              <CampoTexto id="se-name" value={tpl.name} onCommit={(v) => commit({ ...tpl, name: v || tpl.name })} />
            </LinhaCampo>
            {num('se-w', t('prn29_width'), tpl.w, (v) => commit({ ...tpl, w: Math.max(10, v) }), 10)}
            {num('se-h', t('prn29_height'), tpl.h, (v) => commit({ ...tpl, h: Math.max(5, v) }), 5)}
            <LinhaCampo rotulo={t('prn29_stretch')} id="se-stretch">
              <Lista id="se-stretch" value={tpl.stretch ?? ''} opcoes={[{ valor: '', rotulo: t('prn29_stretch_none') }, { valor: 'width', rotulo: t('prn29_stretch_width') }, { valor: 'height', rotulo: t('prn29_stretch_height') }]} onChange={(v) => commit({ ...tpl, stretch: v === '' ? undefined : (v as 'width' | 'height') })} />
            </LinhaCampo>
            <div className="km-row">
              <Alternar id="se-rev" checked={tpl.revisions !== undefined} onChange={(v) => commit({ ...tpl, revisions: v ? { rowMm: 6, sizeMm: 2.2, cols: [3, 22, 48] } : undefined })}>{t('prn29_revision_table')}</Alternar>
            </div>
          </Secao>
          <Secao titulo={t('prn29_elements')}>
            <div className="km-row">
              <Botao variante="small" ligado={drawing || pending !== null} onClick={startGrid}>{t('carimbo_grid')}</Botao>
              {ADD_KINDS.map((k) => (
                <Botao key={k} variante="small" onClick={() => add(k)}>{t(`prn29_add_${k}` as const)}</Botao>
              ))}
            </div>
            <ul className="pr29-list" aria-label={t('prn29_elements')}>
              {tpl.elements.map((e) => (
                <li key={e.id}>
                  <button type="button" className={`pr29-item${sel.includes(e.id) ? ' on' : ''}`} onClick={() => { setSel([e.id]); setCells(null); }}>
                    {elementLabel(e, lang, t, fields)}
                  </button>
                </li>
              ))}
            </ul>
          </Secao>
          <Secao titulo={t('carimbo_fields')}>
            <StampFieldList idPrefix="se-f" onRemoved={dropField} />
          </Secao>
        </div>
        <div className="pr29-main">
          <div className="pr29-toolbar km-row-tight">
            <Botao variante="small" disabled={hist.past.length === 0} onClick={() => setHist(undoHistory)}>{t('prn29_undo')}</Botao>
            <Botao variante="small" disabled={hist.future.length === 0} onClick={() => setHist(redoHistory)}>{t('prn29_redo')}</Botao>
            <Botao variante="small" disabled={selected.length === 0} onClick={duplicateSel}>{t('kit_duplicar')}</Botao>
            <Botao variante="small" disabled={selected.length === 0} onClick={removeSel}>{t('kit_excluir')}</Botao>
            <span className="pr29-sep" />
            <Alternar id="se-snap" checked={snapOn} onChange={setSnapOn}>{t('prn29_snap')}</Alternar>
            <Lista id="se-zoom" ariaLabel={t('prn29_zoom')} value={String(zoom)} opcoes={[1, 2, 3, 4].map((z) => ({ valor: String(z), rotulo: `${z * 100}%` }))} onChange={(v) => setZoom(Number(v))} />
            <Lista id="se-grid" ariaLabel={t('prn29_grid')} value={String(gridStep)} opcoes={STAMP_GRID_STEPS.map((g) => ({ valor: String(g), rotulo: `${g} mm` }))} onChange={(v) => setGridStep(Number(v))} />
          </div>
          {drawing ? <Aviso>{t('carimbo_grid_hint')}</Aviso> : null}
          {pending && !drawing ? (
            <div className="pr29-gridbar km-row">
              <label htmlFor="se-grows">{t('carimbo_rows')}</label>
              <CampoNumero id="se-grows" value={shape.rows} decimals={0} min={1} max={50} onCommit={(v) => setShape((s) => ({ ...s, rows: Math.round(v) }))} />
              <label htmlFor="se-gcols">{t('carimbo_cols')}</label>
              <CampoNumero id="se-gcols" value={shape.cols} decimals={0} min={1} max={30} onCommit={(v) => setShape((s) => ({ ...s, cols: Math.round(v) }))} />
              <Botao variante="primary" onClick={createGrid}>{t('carimbo_create')}</Botao>
              <Botao onClick={cancelGrid}>{t('kit_cancelar')}</Botao>
            </div>
          ) : null}
          <div className="pr29-scroll">
          <svg
            ref={svgRef}
            className={`pr29-canvas${drawing ? ' drawing' : ''}`}
            style={vars({ '--pr29-zoom': zoom })}
            viewBox={`${-pad} ${-pad} ${vbW} ${vbH}`}
            onPointerDown={onDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            role="application"
            aria-label={t('prn29_canvas_aria')}
          >
            <GridMm w={tpl.w} h={tpl.h} step={gridStep} mmPerPx={mmPerPx()} />
            <rect className="pr29-paper" x={0} y={0} width={tpl.w} height={tpl.h} />
            <GroupContent g={parts} h={tpl.h} />
            {tpl.elements.filter((e) => e.kind === 'logo').map((e) => {
              const b = elementBox(e);
              const hasImage = e.kind === 'logo' && (e.src ?? sheet.logo);
              return hasImage ? null : (
                <g key={`ph-${e.id}`} className="pr29-logo-ph" pointerEvents="none">
                  <rect x={b.x} y={tpl.h - b.y - b.h} width={b.w} height={b.h} />
                  <line x1={b.x} y1={tpl.h - b.y - b.h} x2={b.x + b.w} y2={tpl.h - b.y} />
                  <line x1={b.x + b.w} y1={tpl.h - b.y - b.h} x2={b.x} y2={tpl.h - b.y} />
                </g>
              );
            })}
            {tpl.elements.map((e) => {
              const b = elementBox(e);
              const slack = e.kind === 'line' ? Math.max(0, 2 - Math.min(b.w, b.h)) / 2 + 0.5 : 0;
              return <rect key={`hit-${e.id}`} data-el={e.id} className={`pr29-hit${e.kind === 'grid' ? ' grid' : ''}${sel.includes(e.id) ? ' on' : ''}`} x={b.x - slack} y={tpl.h - b.y - b.h - slack} width={b.w + slack * 2} height={b.h + slack * 2} />;
            })}
            {grid && range ? (() => {
              const lines = gridLines(grid);
              const first = gridCellBox(lines, { r: range.r0, c: range.c0 });
              const last = gridCellBox(lines, { r: range.r1, c: range.c1 });
              return <rect className="pr29-cellsel" pointerEvents="none" x={first.x} y={tpl.h - first.y - first.h} width={last.x + last.w - first.x} height={first.y + first.h - last.y} />;
            })() : null}
            {grid ? <GridDividers grid={grid} blockH={tpl.h} t={Math.min(1.6, mmPerPx() * 8)} /> : null}
            {pending ? <rect className="pr29-pending" pointerEvents="none" x={pending.x} y={tpl.h - pending.y - pending.h} width={pending.w} height={pending.h} /> : null}
            {one
              ? handlesOf(one).map((hd) => {
                  const pt = handlePoint(one, hd);
                  return <rect key={hd} data-handle={hd} className="pr29-handle" x={pt.x - handleSize / 2} y={tpl.h - pt.y - handleSize / 2} width={handleSize} height={handleSize} />;
                })
              : null}
          </svg>
          </div>
          {msg ? <Aviso nivel={msg.level === 'erro' ? 'erro' : 'info'}>{msg.text}</Aviso> : null}
        </div>
        <div className="pr29-props">{props}</div>
      </div>
    </Dialog>
  );
}

