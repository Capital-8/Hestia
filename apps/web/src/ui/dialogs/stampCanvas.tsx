import { useMemo, useRef, useState, type DragEvent, type PointerEvent, type ReactElement, type ReactNode, type RefObject } from 'react';
import { gridCellBox, gridCellAt, gridHit, gridLines, replaceStampGrid, resizeGridTracks, type GridAxis, type StampBlockId, type StampBlockPosition, type StampElement, type StampGridEl } from '@hestia/model';
import { stampPreviewParts } from '@hestia/render';
import { useT } from '../../editor/i18n.ts';
import { dragBox, elementBox, handlePoint, handlesOf, moveElement, resizeElement, snapElement, snapMm, snapMoveToTargets, snapTargets, type StampHandle } from '../../editor/stampEditorModel.ts';
import { stampFieldChoice } from '../../editor/stampFieldNames.ts';
import { dragTrackLine } from '../../editor/stampResize.ts';
import { cellSel } from '../../editor/stampSelection.ts';
import { PALETTE_MIME, dragged, type PaletteItem } from '../../editor/stampFieldDrop.ts';
import { GroupContent } from '../sheet/SheetGroupContent.tsx';
import { vars } from '../kit/vars.ts';
import { GridDividers, GridMm, SNAP_PX, unionBox } from './stampEditorParts.tsx';
import { StampRuler, type StampView } from './stampRulers.tsx';
import { BLOCK_MIME } from './stampStylePanel.tsx';
import type { StampDraft } from './stampDraft.ts';

type Gesture =
  | { kind: 'draw'; start: Point }
  /** `px` é o ponto de tela do início: um clique com tremida não desloca nada. */
  | { kind: 'move'; start: Point; px: Point; ids: string[]; moved: boolean }
  | { kind: 'resize'; start: Point; id: string; handle: StampHandle }
  | { kind: 'divider'; start: Point; id: string; axis: GridAxis; index: number }
  | { kind: 'cells'; id: string; a: { r: number; c: number } };
interface Point {
  x: number;
  y: number;
}

/** Folga (mm) em volta do selo: só o bastante para as alças, para as réguas encostarem no quadro. */
const viewPad = (s: { w: number; h: number }): number => Math.max(s.w, s.h) * 0.01 + 2;

interface DragGhost {
  box: { x: number; y: number; w: number; h: number };
  at: Point;
  label: string;
  /** Milímetros por pixel de tela, para o nome ter o mesmo tamanho em qualquer zoom. */
  px: number;
}

function Ghost({ ghost: { box, at, label, px } }: { ghost: DragGhost }): ReactElement {
  const size = 12 * px;
  return (
    <g pointerEvents="none">
      <rect className="pr29-drop" x={box.x} y={box.y} width={box.w} height={box.h} />
      {label ? (
        <g className="pr29-ghost">
          <rect x={at.x + size} y={at.y + size * 0.4} width={label.length * size * 0.6 + size} height={size * 1.7} rx={size * 0.3} />
          <text x={at.x + size * 1.5} y={at.y + size * 1.6} fontSize={size}>{label}</text>
        </g>
      ) : null}
    </g>
  );
}

export interface CanvasProps {
  ed: StampDraft;
  zoom: number;
  step: number;
  snapOn: boolean;
  onFit: (axis: GridAxis, index: number) => void;
  onMenu: (x: number, y: number) => void;
  onDropItem: (grid: StampGridEl, r: number, c: number, item: PaletteItem) => void;
  onDropBlock: (block: StampBlockId, position: StampBlockPosition) => void;
  onCellOpen: (grid: StampGridEl, r: number, c: number) => void;
  onFocusArea: () => void;
  editingTrack: { axis: GridAxis; index: number } | null;
  onEditingTrack: (v: { axis: GridAxis; index: number } | null) => void;
  /** Caixa de texto sobre a célula em edição. */
  cellEditor: ReactNode;
  svgRef: RefObject<SVGSVGElement | null>;
}

/** Folha do selo: desenho, gestos, réguas do quadro e a caixa de edição sobre a célula. */
export function StampCanvas({ ed, zoom, step, snapOn, onFit, onMenu, onDropItem, onDropBlock, onCellOpen, onFocusArea, editingTrack, onEditingTrack, cellEditor, svgRef }: CanvasProps): ReactElement {
  const { t, lang } = useT();
  const { tpl, grid, range, one, sel, pending, drawing } = ed;
  const gesture = useRef<Gesture | null>(null);
  const parts = useMemo(() => stampPreviewParts(ed.p, tpl, ed.sheet, lang), [ed.p, tpl, ed.sheet, lang]);
  // A moldura da vista não muda no meio de um arraste: o desenho não "foge" do ponteiro.
  const base = ed.hist.present;
  const pad = viewPad(base);
  const view: StampView = { pad, vbW: base.w + pad * 2, vbH: base.h + pad * 2 };
  const mmPerPx = (): number => {
    const r = svgRef.current?.getBoundingClientRect();
    return r && r.width > 0 ? view.vbW / r.width : 0.2;
  };
  const handleSize = Math.max(view.vbW, view.vbH) / 90;

  const toMm = (e: { clientX: number; clientY: number }, h: number = tpl.h): Point => {
    const svg = svgRef.current;
    const ctm = svg?.getScreenCTM();
    if (!svg || !ctm) return { x: 0, y: 0 };
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const q = pt.matrixTransform(ctm.inverse());
    return { x: q.x, y: h - q.y };
  };
  const gridById = (id: string): StampGridEl | null => (tpl.elements.find((x): x is StampGridEl => x.id === id && x.kind === 'grid') ?? null);

  const onDown = (e: PointerEvent<SVGSVGElement>): void => {
    const target = e.target as Element;
    const handle = target.closest('[data-handle]')?.getAttribute('data-handle') as StampHandle | undefined;
    const div = target.closest('[data-div]')?.getAttribute('data-div');
    const id = target.closest('[data-el]')?.getAttribute('data-el');
    const mm = toMm(e);
    const el = id ? tpl.elements.find((x) => x.id === id) : undefined;
    const hit = el?.kind === 'grid' ? gridHit(el, mm) : null;
    if (e.button === 2) {
      // Botão direito numa célula fora da seleção marca só ela; o menu abre em seguida.
      if (hit && el && !(range && grid?.id === el.id && hit.r >= range.r0 && hit.r <= range.r1 && hit.c >= range.c0 && hit.c <= range.c1)) ed.selectCell(el.id, hit.r, hit.c);
      return;
    }
    if (e.button !== 0) return;
    e.preventDefault();
    if (drawing) {
      gesture.current = { kind: 'draw', start: mm };
      ed.setSel([]);
      ed.setPending({ ...mm, w: 0, h: 0 });
    } else if (pending) {
      return;
    } else if (handle && (one ?? grid)) {
      gesture.current = { kind: 'resize', start: mm, id: (one ?? grid)!.id, handle };
    } else if (div && grid) {
      const [axis, index] = div.split(':');
      gesture.current = { kind: 'divider', start: mm, id: grid.id, axis: axis as GridAxis, index: Number(index) };
    } else if (el && hit && !e.ctrlKey && !e.metaKey) {
      // Quadro: clica e arrasta marcando células; Shift estende a partir da primeira.
      const from = e.shiftKey && ed.cells?.id === el.id ? ed.cells.a : { r: hit.r, c: hit.c };
      ed.selectCells({ id: el.id, kind: 'cells', a: from, b: { r: hit.r, c: hit.c } });
      gesture.current = { kind: 'cells', id: el.id, a: from };
    } else if (id) {
      const next = e.shiftKey ? (sel.includes(id) ? sel.filter((x) => x !== id) : [...sel, id]) : sel.includes(id) ? sel : [id];
      ed.setSel(next);
      ed.setCells(null);
      gesture.current = { kind: 'move', start: mm, px: { x: e.clientX, y: e.clientY }, ids: next, moved: false };
    } else {
      ed.setSel([]);
      ed.setCells(null);
      return;
    }
    svgRef.current?.setPointerCapture(e.pointerId);
  };

  const onMove = (e: PointerEvent<SVGSVGElement>): void => {
    const g = gesture.current;
    if (!g) return;
    const from = ed.present();
    if (g.kind === 'cells') {
      const target = gridById(g.id);
      const hit = target ? gridHit(target, toMm(e)) : null;
      if (hit) ed.selectCells({ id: g.id, kind: 'cells', a: g.a, b: { r: hit.r, c: hit.c } });
      return;
    }
    const mm = toMm(e, from.h);
    const rawX = mm.x - g.start.x;
    const rawY = mm.y - g.start.y;
    const grain = snapOn ? step : 0;
    const only = (fn: (x: StampElement) => StampElement, ids: readonly string[]): void => ed.setLive({ ...from, elements: from.elements.map((x) => (ids.includes(x.id) ? fn(x) : x)) });
    if (g.kind === 'draw') {
      ed.setPending(dragBox(g.start, mm, from, grain));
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
        const gx = snapMm(box.x + dx, step) - box.x;
        const gy = snapMm(box.y + dy, step) - box.y;
        dx = s.dx !== dx ? s.dx : gx;
        dy = s.dy !== dy ? s.dy : gy;
      }
      only((x) => moveElement(x, dx, dy), g.ids);
    } else if (g.kind === 'resize') {
      only((x) => {
        const next = resizeElement(x, g.handle, rawX, rawY);
        const done = snapOn ? snapElement(next, step) : next;
        if (x.kind !== 'grid' || done.kind !== 'grid') return done;
        // Quadro: as faixas travadas mantêm a medida; o lado oposto à alça fica parado.
        const sized = resizeGridTracks(x, done.w, done.h);
        return { ...sized, x: g.handle.includes('w') ? x.x + x.w - sized.w : x.x, y: g.handle.includes('s') ? x.y + x.h - sized.h : x.y };
      }, [g.id]);
    } else {
      const target = from.elements.find((x): x is StampGridEl => x.id === g.id && x.kind === 'grid');
      if (!target) return;
      // Linhas contam de cima para baixo e o y do bloco sobe.
      ed.setLive(replaceStampGrid(from, dragTrackLine(target, g.axis, g.index, g.axis === 'col' ? rawX : -rawY, grain, e.shiftKey)));
    }
  };

  const onUp = (): void => {
    const g = gesture.current;
    gesture.current = null;
    if (!g || g.kind === 'cells') return;
    if (g.kind === 'draw') {
      ed.setDrawing(false);
      if (!pending || pending.w < 4 || pending.h < 3) ed.setPending(null);
      return;
    }
    if (ed.live) ed.commit(ed.live);
    ed.setLive(null);
  };

  const cellUnder = (e: { clientX: number; clientY: number }): { grid: StampGridEl; r: number; c: number } | null => {
    const mm = toMm(e);
    for (let i = tpl.elements.length - 1; i >= 0; i--) {
      const el = tpl.elements[i]!;
      const hit = el.kind === 'grid' ? gridHit(el, mm) : null;
      if (el.kind === 'grid' && hit) return { grid: el, r: hit.r, c: hit.c };
    }
    return null;
  };
  /** Onde o bloco entra: antes ou depois da linha sob o ponteiro; fora do quadro, em cima ou embaixo. */
  const blockAt = (e: { clientY: number; clientX: number }): { position: StampBlockPosition; y: number; x: number; w: number } | null => {
    const target = tpl.elements.find((x): x is StampGridEl => x.kind === 'grid');
    if (!target) return { position: 'bottom', y: tpl.h, x: 0, w: tpl.w };
    const { ys } = gridLines(target);
    const y = toMm(e).y;
    const rows = target.rows.length;
    let index = ys.findIndex((v, i) => i < rows && y >= (v + ys[i + 1]!) / 2);
    if (index < 0) index = rows;
    return { position: index === 0 ? 'top' : index === rows ? 'bottom' : index, y: tpl.h - ys[index]!, x: target.x, w: target.w };
  };
  const [mark, setMark] = useState<{ y: number; x: number; w: number } | null>(null);
  /** Campo em arraste sobre uma célula: o destino e o nome junto do ponteiro (mm do desenho, y para baixo). */
  const [ghost, setGhost] = useState<DragGhost | null>(null);
  const over = (e: DragEvent<SVGSVGElement>): void => {
    if (e.dataTransfer.types.includes(BLOCK_MIME)) {
      e.preventDefault();
      setMark(blockAt(e));
      return;
    }
    if (!e.dataTransfer.types.includes(PALETTE_MIME)) return;
    const at = cellUnder(e);
    if (!at) return setGhost(null);
    e.preventDefault();
    const box = gridCellBox(gridLines(at.grid), gridCellAt(at.grid, at.r, at.c));
    const mm = toMm(e);
    const item = dragged.item;
    const label = !item ? '' : 'special' in item ? t(`se31_special_${item.special}` as const) : stampFieldChoice(item.field, lang, ed.p.stampFields);
    setGhost({ box: { x: box.x, y: tpl.h - box.y - box.h, w: box.w, h: box.h }, at: { x: mm.x, y: tpl.h - mm.y }, label, px: mmPerPx() });
    if (!range || grid?.id !== at.grid.id || range.r0 !== at.r || range.c0 !== at.c) ed.selectCells(cellSel(at.grid.id, at.r, at.c));
  };
  const drop = (e: DragEvent<SVGSVGElement>): void => {
    setMark(null);
    setGhost(null);
    const block = e.dataTransfer.getData(BLOCK_MIME) as StampBlockId | '';
    if (block) {
      e.preventDefault();
      const to = blockAt(e);
      if (to) onDropBlock(block, to.position);
      return;
    }
    const raw = e.dataTransfer.getData(PALETTE_MIME);
    const at = cellUnder(e);
    if (!raw || !at) return;
    e.preventDefault();
    onDropItem(at.grid, at.r, at.c, JSON.parse(raw) as PaletteItem);
  };

  const selBox = grid && range ? (() => {
    const lines = gridLines(grid);
    const first = gridCellBox(lines, { r: range.r0, c: range.c0 });
    const last = gridCellBox(lines, { r: range.r1, c: range.c1 });
    return { x: first.x, y: tpl.h - first.y - first.h, w: last.x + last.w - first.x, h: first.y + first.h - last.y };
  })() : null;
  /** Alças: as do elemento selecionado; no quadro, só os cantos (as bordas são as divisas externas). */
  const handled = one ?? grid;
  const handles = handled ? handlesOf(handled).filter((h) => handled.kind !== 'grid' || h.length === 2) : [];
  const rulerProps = { ed, view, step: snapOn ? step : 0, onFit, onMenu };

  return (
    <div className={`pr29-sheet${grid ? ' ruled' : ''}`} style={vars({ '--pr29-zoom': zoom, '--pr29-aspect': view.vbW / view.vbH })} onPointerDownCapture={(e) => { if (!['INPUT', 'TEXTAREA'].includes((e.target as Element).tagName)) onFocusArea(); }}>
      {grid ? (
        <>
          <span className="pr29-corner" />
          <StampRuler {...rulerProps} grid={grid} axis="col" editing={editingTrack?.axis === 'col' ? editingTrack.index : null} onEditing={(index) => onEditingTrack(index === null ? null : { axis: 'col', index })} />
          <StampRuler {...rulerProps} grid={grid} axis="row" editing={editingTrack?.axis === 'row' ? editingTrack.index : null} onEditing={(index) => onEditingTrack(index === null ? null : { axis: 'row', index })} />
        </>
      ) : null}
      <div className="pr29-stage">
        <svg
          ref={svgRef}
          className={`pr29-canvas${drawing ? ' drawing' : ''}`}
          viewBox={`${-pad} ${-pad} ${view.vbW} ${view.vbH}`}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onUp}
          onDoubleClick={(e) => { const at = cellUnder(e); if (at) onCellOpen(at.grid, at.r, at.c); }}
          onContextMenu={(e) => { e.preventDefault(); if (cellUnder(e)) onMenu(e.clientX, e.clientY); }}
          onDragOver={over}
          onDrop={drop}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) { setMark(null); setGhost(null); } }}
          role="application"
          aria-label={t('prn29_canvas_aria')}
        >
          <GridMm w={tpl.w} h={tpl.h} step={step} mmPerPx={mmPerPx()} />
          <rect className="pr29-paper" x={0} y={0} width={tpl.w} height={tpl.h} />
          <GroupContent g={parts} h={tpl.h} />
          {tpl.elements.map((e) => {
            const b = elementBox(e);
            return e.kind === 'logo' && !(e.src ?? ed.sheet.logo) ? (
              <g key={`ph-${e.id}`} className="pr29-logo-ph" pointerEvents="none">
                <rect x={b.x} y={tpl.h - b.y - b.h} width={b.w} height={b.h} />
                <line x1={b.x} y1={tpl.h - b.y - b.h} x2={b.x + b.w} y2={tpl.h - b.y} />
                <line x1={b.x + b.w} y1={tpl.h - b.y - b.h} x2={b.x} y2={tpl.h - b.y} />
              </g>
            ) : null;
          })}
          {tpl.elements.map((e) => {
            const b = elementBox(e);
            const slack = e.kind === 'line' ? Math.max(0, 2 - Math.min(b.w, b.h)) / 2 + 0.5 : 0;
            return <rect key={`hit-${e.id}`} data-el={e.id} className={`pr29-hit${e.kind === 'grid' ? ' grid' : ''}${sel.includes(e.id) ? ' on' : ''}`} x={b.x - slack} y={tpl.h - b.y - b.h - slack} width={b.w + slack * 2} height={b.h + slack * 2} />;
          })}
          {selBox ? <rect className="pr29-cellsel" pointerEvents="none" x={selBox.x} y={selBox.y} width={selBox.w} height={selBox.h} /> : null}
          {grid ? <GridDividers grid={grid} blockH={tpl.h} t={Math.min(1.6, mmPerPx() * 8)} /> : null}
          {mark ? <line className="pr29-insert" pointerEvents="none" x1={mark.x} y1={mark.y} x2={mark.x + mark.w} y2={mark.y} /> : null}
          {ghost ? <Ghost ghost={ghost} /> : null}
          {pending ? <rect className="pr29-pending" pointerEvents="none" x={pending.x} y={tpl.h - pending.y - pending.h} width={pending.w} height={pending.h} /> : null}
          {handled
            ? handles.map((hd) => {
                const pt = handlePoint(handled, hd);
                return <rect key={hd} data-handle={hd} className="pr29-handle" x={pt.x - handleSize / 2} y={tpl.h - pt.y - handleSize / 2} width={handleSize} height={handleSize} />;
              })
            : null}
        </svg>
        {cellEditor}
      </div>
    </div>
  );
}

/** Posição (fração da área desenhada) de uma célula, para pôr a caixa de edição sobre ela. */
export function cellFrame(tpl: { w: number; h: number }, grid: StampGridEl, r: number, c: number): { left: number; top: number; width: number; height: number } {
  const pad = viewPad(tpl);
  const b = gridCellBox(gridLines(grid), gridCellAt(grid, r, c));
  return { left: (pad + b.x) / (tpl.w + pad * 2), top: (pad + tpl.h - b.y - b.h) / (tpl.h + pad * 2), width: b.w / (tpl.w + pad * 2), height: b.h / (tpl.h + pad * 2) };
}
