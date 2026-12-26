import { useEffect, useRef, useState, type ReactElement } from 'react';
import {
  allStampTemplates,
  aplicarEstiloDoSelo,
  inserirBloco,
  type StampBlockId,
  type StampBlockPosition,
  cellsInRange,
  customFieldKey,
  gridCellAt,
  isCustomFieldKey,
  lockedTracks,
  newGrid,
  newStampTemplateId,
  putGridCell,
  setTrackSizes,
  stampFieldValue,
  type GridAxis,
  type StampElement,
  type StampElementKind,
  type StampGridCell,
  type StampGridEl,
} from '@hestia/model';
import { stampFieldLabel } from '@hestia/render';
import { STAMP_GRID_DEFAULT, STAMP_GRID_STEPS, alignElements, freshElementId, moveElement, newStampElement, snapMm, type StampAlignMode } from '../../editor/stampEditorModel.ts';
import { gridActions, type GridAction } from '../../editor/stampCellActions.ts';
import { copyCells, pasteCells, type CellClip } from '../../editor/stampClipboard.ts';
import { fillCell, type PaletteItem } from '../../editor/stampFieldDrop.ts';
import { fitTrack } from '../../editor/stampFit.ts';
import { stampFieldChoice, stampFieldKeysFor } from '../../editor/stampFieldNames.ts';
import { cellSel, neighbourCell, nextCell } from '../../editor/stampSelection.ts';
import { stampTemplateLabel } from '../../editor/stampNames.ts';
import { useUi } from '../../editor/state.ts';
import { useT } from '../../editor/i18n.ts';
import { Abas, Alternar, Aviso, Botao, CampoNumero, CampoTexto, LinhaCampo, Lista, Rodape, Secao, Vazio } from '../kit/index.ts';
import { ADD_KINDS, ALIGN_MODES, blankTemplate, elementLabel } from './stampEditorParts.tsx';
import { BLANK_ID, PENDING_GRID, useStampDraft } from './stampDraft.ts';
import { StampCanvas, cellFrame } from './stampCanvas.tsx';
import { StampCellEditor, type EditMove } from './stampCellEditor.tsx';
import { StampCellMenu, type MenuExtra } from './stampCellMenu.tsx';
import { StampElementProps } from './stampElementProps.tsx';
import { StampFieldPalette } from './stampFieldPalette.tsx';
import { StampGridPanel } from './stampGridPanel.tsx';
import { StampTitleData } from './stampTitleData.tsx';
import { EscGuard } from './stampGuards.tsx';
import { stampKeyDown } from './stampKeys.ts';
import { stampDraftActions } from './stampDraftActions.ts';
import { StampFieldList } from './StampFields.tsx';
import { StampGallery } from './stampGallery.tsx';
import { StampStylePanel } from './stampStylePanel.tsx';
import { Dialog } from './Dialog.tsx';
import './kitMigrados.css';
import './stampEditor.css';

/**
 * Editor de carimbo: um quadro com cabeçalhos de linhas e colunas (como uma planilha), campos que se arrastam para as
 * células e elementos soltos. Salva como modelo do projeto e exporta/importa como arquivo. Os modelos embutidos abrem
 * como cópia (o original não muda).
 */
export function StampEditorDialog({ templateId }: { templateId: string }): ReactElement {
  const { t, lang } = useT();
  const ed = useStampDraft(templateId);
  /** Sem um selo pedido, a janela começa pela galeria. */
  const [gallery, setGallery] = useState(templateId === '');
  const { p, tpl, grid, range, one, sel, selected, cells, pending, drawing, shape } = ed;
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const [gridStep, setGridStep] = useState<number>(STAMP_GRID_DEFAULT);
  const [snapOn, setSnapOn] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [msg, setMsg] = useState<{ level: 'erro' | 'ok'; text: string } | null>(null);
  const [tab, setTab] = useState<'fields' | 'style' | 'stamp'>('fields');
  const [obra, setObra] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [editingTrack, setEditingTrack] = useState<{ axis: GridAxis; index: number } | null>(null);
  const [editingCell, setEditingCell] = useState<{ id: string; r: number; c: number; initial: string } | null>(null);
  const clip = useRef<CellClip | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const logoRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  useEffect(() => wrapRef.current?.focus(), []);
  const focusArea = (): void => wrapRef.current?.focus({ preventScroll: true });
  const fields = p.stampFields ?? [];
  const error = (text: string): void => setMsg({ level: 'erro', text });
  const inUse = one?.kind === 'field' ? one.field : grid && range ? gridCellAt(grid, range.r0, range.c0).field : undefined;
  const fieldOptions = [...stampFieldKeysFor(inUse).map((k) => ({ valor: k as string, rotulo: stampFieldChoice(k, lang) })), ...fields.map((f) => ({ valor: customFieldKey(f.id) as string, rotulo: f.name }))];

  // ---- quadro ------------------------------------------------------------------------------------------------------
  const actions = grid && range && cells ? gridActions(grid, cells, range) : [];
  const runAction = (a: GridAction): void => {
    const r = a.run();
    if (r.limit) return error(t('se31_limit'));
    setMsg(null);
    ed.patchGrid(r.grid);
    ed.selectCells(r.sel);
    focusArea();
  };
  const textOf = (c: StampGridCell): { label: string; value: string } => {
    if (c.field === undefined) return { label: '', value: c.text ?? '' };
    const value = stampFieldValue(c.field, ed.sheet, '1:100', '01/01', fields) || (isCustomFieldKey(c.field) ? `‹${stampFieldLabel(c.field, lang, fields)}›` : '');
    return { label: c.label ?? stampFieldLabel(c.field, lang, fields), value };
  };
  const fit = (axis: GridAxis, index: number): void => {
    if (!grid || lockedTracks(grid, axis).includes(index)) return;
    const mm = fitTrack(grid, axis, index, textOf);
    if (mm !== null) ed.patchGrid(setTrackSizes(grid, axis, [index], mm));
  };
  const dropItem = (target: StampGridEl, r: number, c: number, item: PaletteItem): void => {
    ed.patchGrid(fillCell(target, r, c, item));
    ed.selectCell(target.id, r, c);
    setMsg(null);
    focusArea();
  };
  const pickItem = (item: PaletteItem): void => {
    if (!grid || !range) return error(t('se31_no_cell'));
    ed.patchGrid(cellsInRange(grid, range).reduce((g, cell) => fillCell(g, cell.r, cell.c, item), grid));
    setMsg(null);
    focusArea();
  };

  // ---- texto direto na célula --------------------------------------------------------------------------------------
  const openCell = (target: StampGridEl, r: number, c: number, typed?: string): void => {
    const cell = gridCellAt(target, r, c);
    ed.selectCell(target.id, cell.r, cell.c);
    if (cell.special) return;
    const current = cell.field !== undefined ? (cell.label ?? stampFieldLabel(cell.field, lang, fields)) : (cell.text ?? '');
    setEditingCell({ id: target.id, r: cell.r, c: cell.c, initial: typed ?? current });
  };
  const commitCell = (text: string, move: EditMove): void => {
    const at = editingCell;
    setEditingCell(null);
    const target = ed.present().elements.find((e): e is StampGridEl => e.id === at?.id && e.kind === 'grid');
    if (!at || !target) return;
    const cell: StampGridCell = { ...gridCellAt(target, at.r, at.c) };
    if (cell.field !== undefined) {
      if (text === stampFieldLabel(cell.field, lang, fields)) delete cell.label;
      else cell.label = text;
    } else if (text) cell.text = text;
    else delete cell.text;
    const before = gridCellAt(target, at.r, at.c);
    if (cell.text !== before.text || cell.label !== before.label) ed.patchGrid(putGridCell(target, cell));
    if (move === 'none') return;
    const to = move === 'down' ? neighbourCell(target, at, 'down') : nextCell(target, at, move === 'back');
    ed.selectCells(cellSel(target.id, to.r, to.c));
    focusArea();
  };

  const addBlock = (block: StampBlockId, position: StampBlockPosition): void => {
    const current = ed.present();
    const next = inserirBloco(current, block, position);
    if (next === current) return error(t('se31_block_full'));
    setMsg(null);
    ed.commit(next);
    ed.setCells(null);
    ed.setSel([]);
    focusArea();
  };

  // ---- elementos ---------------------------------------------------------------------------------------------------
  const add = (kind: StampElementKind): void => {
    const id = freshElementId(tpl, kind);
    const off = (tpl.elements.length % 6) * 2;
    ed.commitElements([...ed.present().elements, newStampElement(kind, id, { x: snapMm(4 + off, gridStep), y: snapMm(4 + off, gridStep) })]);
    ed.setCells(null);
    ed.setSel([id]);
  };
  const removeSelected = (): void => {
    const ids = sel.length ? sel : grid ? [grid.id] : [];
    if (ids.length === 0) return;
    ed.commitElements(ed.present().elements.filter((e) => !ids.includes(e.id)));
    ed.setSel([]);
    ed.setCells(null);
  };
  const duplicate = (): void => {
    if (selected.length === 0) return;
    const copies = selected.map((e) => moveElement({ ...e, id: freshElementId(tpl, e.kind) + `-${e.id}` }, 2, -2));
    ed.commitElements([...ed.present().elements, ...copies]);
    ed.setSel(copies.map((c) => c.id));
    ed.setCells(null);
  };
  const patchEl = (id: string, patch: Partial<StampElement>): void => ed.commitElements(ed.present().elements.map((e) => (e.id === id ? ({ ...e, ...patch } as StampElement) : e)));
  const align = (mode: StampAlignMode): void => {
    const done = new Map(alignElements(selected, mode).map((e) => [e.id, e]));
    ed.commitElements(ed.present().elements.map((e) => done.get(e.id) ?? e));
  };

  // ---- área do quadro novo -----------------------------------------------------------------------------------------
  const cancelGrid = (): void => {
    ed.setDrawing(false);
    ed.setPending(null);
  };
  const startGrid = (): void => {
    ed.setPending(null);
    ed.setSel([]);
    ed.setCells(null);
    ed.setDrawing(!drawing);
  };
  const createGrid = (): void => {
    if (!pending) return;
    const id = freshElementId(ed.present(), 'grid');
    ed.commitElements([...ed.present().elements, newGrid(id, pending, shape.rows, shape.cols)]);
    cancelGrid();
    ed.selectCell(id, 0, 0);
  };

  // ---- modelo ------------------------------------------------------------------------------------------------------
  const choices = allStampTemplates(p);
  const open = (id: string): void => {
    setMsg(null);
    if (id === BLANK_ID) return ed.open(BLANK_ID);
    if (id === '__empty__') return ed.reset({ ...blankTemplate(newStampTemplateId(), t('prn29_new_template_name')), elements: [] });
    ed.open(id);
  };
  const { editKept, keep, save, removeStored, exportFile, importFile, pickLogo } = stampDraftActions({ ed, lang, t, setMsg, close, openEditor: () => setGallery(false) });

  const escape = (): boolean => {
    const active = document.activeElement as HTMLElement | null;
    if (menu) setMenu(null);
    else if (editingCell) { if (active) active.dataset['cancelled'] = '1'; setEditingCell(null); }
    else if (editingTrack) { if (active) active.dataset['cancelled'] = '1'; setEditingTrack(null); }
    else if (drawing || pending) cancelGrid();
    else return false;
    focusArea();
    return true;
  };

  const extras: MenuExtra[] = grid && range ? [
    { key: 'copy', label: t('se31_copy'), run: () => { clip.current = copyCells(grid, range); } },
    { key: 'paste', label: t('se31_paste'), disabled: !clip.current, run: () => { if (clip.current) ed.patchGrid(pasteCells(grid, range, clip.current)); } },
  ] : [];

  const editGrid = editingCell ? tpl.elements.find((e): e is StampGridEl => e.id === editingCell.id && e.kind === 'grid') : undefined;

  const props = selected.length > 1 ? (
    <Secao titulo={t('prn29_align_title')}>
      <div className="km-row">
        {ALIGN_MODES.map((m) => <Botao key={m} variante="small" onClick={() => align(m)}>{t(`prn29_align_${m}` as const)}</Botao>)}
      </div>
    </Secao>
  ) : grid || one ? (
    <>
      {grid ? <StampGridPanel grid={grid} range={range} actions={actions} fieldOptions={fieldOptions} fields={fields} onChange={ed.patchGrid} onAction={runAction} /> : null}
      {one ? <StampElementProps el={one} fieldOptions={fieldOptions} onPatch={(patch) => patchEl(one.id, patch)} onImageError={() => error(t('prn29_err_image'))} /> : null}
    </>
  ) : (
    <Vazio>{t('prn29_select_hint')}</Vazio>
  );

  const num = (id: string, label: string, value: number, onCommit: (v: number) => void, min: number): ReactElement => (
    <LinhaCampo rotulo={label} id={id}>
      <CampoNumero id={id} value={value} decimals={2} unit="mm" min={min} onCommit={onCommit} /> {/* units-ok: medida do carimbo em mm de papel */}
    </LinhaCampo>
  );

  if (gallery) return <StampGallery onClose={close} onEdit={(id) => { open(id); setGallery(false); }} onEditKept={editKept} />;

  return (
    <Dialog
      id="stamp-editor"
      title={t('prn29_stamp_editor')}
      sub={stampTemplateLabel(tpl, lang)}
      onClose={close}
      size="XG"
      footer={
        <Rodape
          onExcluir={ed.stored ? removeStored : undefined}
          esquerda={
            <>
              <Botao onClick={() => importRef.current?.click()}>{t('prn29_import')}</Botao>
              <Botao onClick={() => void exportFile()}>{t('prn29_export')}</Botao>
              <Botao data-acao="guardar" onClick={keep}>{t('se31_keep_all')}</Botao>
            </>
          }
          onCancelar={close}
          onOk={save}
          rotuloOk={t('prn29_save_template')}
        />
      }
    >
      <EscGuard onEscape={escape} />
      <input ref={logoRef} type="file" accept="image/png,image/jpeg" hidden data-logo-input aria-label={t('se31_logo')} onChange={(e) => { void pickLogo(e.target.files?.[0]); e.target.value = ''; }} />
      <input ref={importRef} type="file" accept=".json,application/json" hidden aria-label={t('prn29_import')} onChange={(e) => { void importFile(e.target.files?.[0]); e.target.value = ''; }} />
      <div
        className="pr29-editor"
        ref={wrapRef}
        tabIndex={0}
        onKeyDown={(e) => stampKeyDown(e, { ed, step: gridStep, clip, openCell, removeSelected })}
      >
        <div className="pr29-side">
          <Abas ariaLabel={t('prn29_template')} ativa={tab} onChange={(v) => setTab(v as 'fields' | 'style' | 'stamp')} abas={[{ id: 'fields', rotulo: t('se31_tab_fields') }, { id: 'style', rotulo: t('se31_styles') }, { id: 'stamp', rotulo: t('se31_tab_stamp') }]} />
          {tab === 'fields' ? (
            <>
              <StampFieldPalette fields={fields} onPick={pickItem} />
              <Secao titulo={t('carimbo_fields')}>
                <StampFieldList idPrefix="se-f" onRemoved={ed.dropField} />
              </Secao>
            </>
          ) : null}
          {tab === 'style' ? <StampStylePanel p={p} tpl={tpl} sheet={ed.sheet} onStyle={(id) => ed.commit(aplicarEstiloDoSelo(ed.present(), id))} onBlock={(id) => addBlock(id, 'bottom')} /> : null}
          {/* A aba fica montada escondida: o modelo e os elementos continuam ao alcance do teclado e da busca da página. */}
          <div className="pr29-tabbody" hidden={tab !== 'stamp'}>
            <Secao titulo={t('prn29_template')}>
              <LinhaCampo rotulo={t('prn29_open_other')} id="se-open">
                <Lista id="se-open" value={ed.stored ? tpl.id : ''} opcoes={[{ valor: '', rotulo: t('prn29_unsaved') }, { valor: BLANK_ID, rotulo: t('se31_blank_new') }, { valor: '__empty__', rotulo: t('carimbo_blank') }, ...choices.map((c) => ({ valor: c.id, rotulo: stampTemplateLabel(c, lang) }))]} onChange={open} />
              </LinhaCampo>
              <LinhaCampo rotulo={t('col_name')} id="se-name">
                <CampoTexto id="se-name" value={tpl.name} onCommit={(v) => ed.commit({ ...ed.present(), name: v || tpl.name })} />
              </LinhaCampo>
              {num('se-w', t('prn29_width'), tpl.w, (v) => ed.commit({ ...ed.present(), w: Math.max(10, v) }), 10)}
              {num('se-h', t('prn29_height'), tpl.h, (v) => ed.commit({ ...ed.present(), h: Math.max(5, v) }), 5)}
              <LinhaCampo rotulo={t('prn29_stretch')} id="se-stretch">
                <Lista id="se-stretch" value={tpl.stretch ?? ''} opcoes={[{ valor: '', rotulo: t('prn29_stretch_none') }, { valor: 'width', rotulo: t('prn29_stretch_width') }, { valor: 'height', rotulo: t('prn29_stretch_height') }]} onChange={(v) => ed.commit({ ...ed.present(), stretch: v === '' ? undefined : (v as 'width' | 'height') })} />
              </LinhaCampo>
              <div className="km-row">
                <Alternar id="se-rev" checked={tpl.revisions !== undefined} onChange={(v) => ed.commit({ ...ed.present(), revisions: v ? { rowMm: 6, sizeMm: 2.2, cols: [3, 22, 48] } : undefined })}>{t('prn29_revision_table')}</Alternar>
              </div>
            </Secao>
            <Secao titulo={t('prn29_elements')}>
              <div className="km-row">
                <Botao variante="small" ligado={drawing || pending !== null} onClick={startGrid}>{t('carimbo_grid')}</Botao>
                {ADD_KINDS.map((k) => <Botao key={k} variante="small" onClick={() => add(k)}>{t(`prn29_add_${k}` as const)}</Botao>)}
              </div>
              <ul className="pr29-list" aria-label={t('prn29_elements')}>
                {tpl.elements.filter((e) => e.id !== PENDING_GRID).map((e) => (
                  <li key={e.id}>
                    <button type="button" className={`pr29-item${sel.includes(e.id) ? ' on' : ''}`} onClick={() => { ed.setSel([e.id]); ed.setCells(null); }}>
                      {elementLabel(e, lang, t, fields)}
                    </button>
                  </li>
                ))}
              </ul>
            </Secao>
          </div>
        </div>
        <div className="pr29-main">
          <div className="pr29-toolbar km-row-tight">
            <Botao variante="small" onClick={() => setGallery(true)}>{t('se31_gallery')}</Botao>
            <Botao variante="small" onClick={() => setObra((v) => !v)} ligado={obra}>{t('se31_obra')}</Botao>
            <Botao variante="small" onClick={() => logoRef.current?.click()}>{t('se31_logo')}</Botao>
            <span className="pr29-sep" />
            <Botao variante="small" disabled={ed.hist.past.length === 0} onClick={ed.undo}>{t('prn29_undo')}</Botao>
            <Botao variante="small" disabled={ed.hist.future.length === 0} onClick={ed.redo}>{t('prn29_redo')}</Botao>
            <Botao variante="small" disabled={selected.length === 0} onClick={duplicate}>{t('kit_duplicar')}</Botao>
            <Botao variante="small" disabled={selected.length === 0} onClick={removeSelected}>{t('kit_excluir')}</Botao>
            <span className="pr29-sep" />
            <Alternar id="se-snap" checked={snapOn} onChange={setSnapOn}>{t('prn29_snap')}</Alternar>
            <Lista id="se-zoom" ariaLabel={t('prn29_zoom')} value={String(zoom)} opcoes={[1, 2, 3, 4].map((z) => ({ valor: String(z), rotulo: z === 1 ? t('pro_sheet_fit') : `${z * 100}%` }))} onChange={(v) => setZoom(Number(v))} />
            <Lista id="se-grid" ariaLabel={t('prn29_grid')} value={String(gridStep)} opcoes={STAMP_GRID_STEPS.map((g) => ({ valor: String(g), rotulo: `${g} mm` }))} onChange={(v) => setGridStep(Number(v))} />
          </div>
          {drawing ? <Aviso>{t('carimbo_grid_hint')}</Aviso> : null}
          {pending && !drawing ? (
            <div className="pr29-gridbar km-row">
              <label htmlFor="se-grows">{t('carimbo_rows')}</label>
              <CampoNumero id="se-grows" value={shape.rows} decimals={0} min={1} max={50} onCommit={(v) => ed.setShape((s) => ({ ...s, rows: Math.round(v) }))} />
              <label htmlFor="se-gcols">{t('carimbo_cols')}</label>
              <CampoNumero id="se-gcols" value={shape.cols} decimals={0} min={1} max={30} onCommit={(v) => ed.setShape((s) => ({ ...s, cols: Math.round(v) }))} />
              <Botao variante="primary" onClick={createGrid}>{t('carimbo_create')}</Botao>
              <Botao onClick={cancelGrid}>{t('kit_cancelar')}</Botao>
            </div>
          ) : null}
          <div className="pr29-scroll">
            <StampCanvas
              ed={ed}
              zoom={zoom}
              step={gridStep}
              snapOn={snapOn}
              svgRef={svgRef}
              onFit={fit}
              onMenu={(x, y) => setMenu({ x, y })}
              onDropItem={dropItem}
              onDropBlock={addBlock}
              onCellOpen={openCell}
              onFocusArea={focusArea}
              editingTrack={editingTrack}
              onEditingTrack={setEditingTrack}
              cellEditor={editingCell && editGrid ? <StampCellEditor key={`${editingCell.id}:${editingCell.r}:${editingCell.c}`} initial={editingCell.initial} frame={cellFrame(tpl, editGrid, editingCell.r, editingCell.c)} onCommit={commitCell} /> : null}
            />
          </div>
          {msg ? <Aviso nivel={msg.level === 'erro' ? 'erro' : 'info'}>{msg.text}</Aviso> : null}
        </div>
        <div className="pr29-props">
          {obra ? (
            <>
              <Botao variante="small" onClick={() => setObra(false)}>{t('se31_close_panel')}</Botao>
              <StampTitleData idPrefix="se-td" />
            </>
          ) : props}
        </div>
      </div>
      {menu && grid && range ? <StampCellMenu x={menu.x} y={menu.y} actions={actions} extras={extras} onPick={runAction} onClose={() => setMenu(null)} /> : null}
    </Dialog>
  );
}
