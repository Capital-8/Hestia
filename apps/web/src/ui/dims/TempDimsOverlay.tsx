import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactElement } from 'react';
import { screenToWorld, worldToScreen } from '@hestia/render';
import { hitCustomDimTarget, pickRefCommands, toPermanent, type TempDim, type Tool, type ToolId } from '@hestia/tools';
import { dimRefAt, type Id, type Project } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { clearDimTarget, setDimOverride, setDimTarget, suspendSelectionDims, useUi, type ViewKind } from '../../editor/state.ts';
import { currentUnits, useFormat } from '../useUnits.ts';
import { INVALID_FLASH_MS, resolveDimEdit, suspensionAfterConversion } from './dimsActions.ts';
import { larguraDoCampo } from './dimsBox.ts';
import { capturaCota, holdsLastPreview, rectAround, swallowsPointerButton, type ScreenRect } from './dimsHit.ts';
import { commitLevelElevation } from '../../editor/commitLevelElevation.ts';
import { ehCotaDeNivel, resolveSectionLevelDimEdit } from './sectionLevelDims.ts';
import { placeConvertButton, valueRect } from './dimsLayout.ts';
import { chaveValorEditando, dimAcionavel, dimText, ehPermanente, ehPermanenteAnexada, ocultaDesenhoPermanente, podeConverter, viewOfDim, type GripView } from './dimsView.ts';
import { toolDims, useDimContext, useSelectionDims } from './useSelectionDims.ts';

const DANGER = 'var(--danger, #d33)';

const BOX: CSSProperties = {
  position: 'absolute',
  width: 62,
  height: 22,
  padding: 0,
  textAlign: 'center',
  fontSize: 11,
  fontFamily: 'var(--font-mono)',
  border: 'none',
  borderRadius: 0,
  background: 'transparent',
  boxShadow: 'none',
  outline: 'none',
  color: 'var(--accent)',
  pointerEvents: 'auto',
  zIndex: 13,
};

const GRIP: CSSProperties = {
  position: 'absolute',
  width: 10,
  height: 10,
  padding: 0,
  borderRadius: '50%',
  border: '1px solid var(--accent)',
  background: 'var(--accent)',
  transform: 'translate(-50%, -50%)',
  pointerEvents: 'auto',
  cursor: 'pointer',
};

/** Engole só o clique principal; botão do meio e direito seguem para o canvas (pan e menu sobre uma cota). */
const stop = (e: { stopPropagation(): void; button?: number }): void => {
  if (swallowsPointerButton(e.button ?? 0)) e.stopPropagation();
};
const auto = (captures: boolean): 'auto' | 'none' => (captures ? 'auto' : 'none');
/**
 * Passar o mouse sobre a cota não move o cursor da ferramenta: senão a prévia (e a cota, que a segue) fugiria do ponteiro
 * e o clique acabaria no canvas (C05/C06). Com botão pressionado (pan) o movimento segue para o canvas.
 */
const hover = (e: { buttons: number; stopPropagation(): void }): void => {
  if (e.buttons === 0) e.stopPropagation();
};

/**
 * Última prévia guardada (C05): segura as cotas enquanto o cursor vai da prévia até o valor ou o "I". A chave inclui a
 * instância da ferramenta (`editor.activeTool` é recriada a cada `activate()`) e o escopo (nível, vista, projeto):
 * reativar a mesma ferramenta ou trocar de escopo zera o fantasma em vez de deixar caixas antigas sobre o desenho.
 */
interface PreviewCache {
  tool: Tool | null;
  toolId: ToolId;
  levelId: Id;
  view: ViewKind;
  project: Project | null;
  dims: TempDim[];
}

interface DragGripState {
  dim: TempDim;
  grip: GripView;
  anchorPx: { x: number; y: number };
  startPx: { x: number; y: number };
  currPx: { x: number; y: number };
  moved: boolean;
  snapPx: { x: number; y: number } | null;
}

const semPrevia = (): PreviewCache => ({ tool: null, toolId: 'select', levelId: '', view: 'plan', project: null, dims: [] });

function applyGripClick(g: GripView, dim: TempDim, shiftKey: boolean, undoRefLabel: string): void {
  if (shiftKey && g.pickable) {
    // Shift+clique: a próxima escolha na planta (clique numa parede, porta...) vira a referência desta ponta.
    useUi.setState({ dimRefPick: { dimId: dim.key.split(':')[1] ?? '', slot: g.slot === 'b' ? 'b' : 'a' }, status: { key: 'cvv_dim_pick_ref' } });
    return;
  }
  if (shiftKey && g.dimKey) {
    clearDimTarget(g.dimKey);
    return;
  }
  if (g.onAlternate) {
    const cmds = g.onAlternate();
    if (cmds.length > 0) editor.applyCommands(undoRefLabel, cmds);
  } else if (g.next) {
    setDimOverride(g.elementOverrideKey ?? g.overrideKey, g.next);
  }
}

/**
 * Cotas dinâmicas (temporárias) de qualquer ferramenta ou seleção: um componente só. Desenha as linhas, o texto azul
 * editável, as alças das pontas (trocam a referência) e o ícone "I" (converte em cotas permanentes). Não conhece
 * nenhum elemento: tudo vem dos provedores (`TempDim`).
 */
export function TempDimsOverlay(): ReactElement | null {
  const { t, lang } = useT();
  const ctx = useDimContext();
  const selDims = useSelectionDims();
  const tick = useUi((s) => (s.view !== '3d' && (s.selection.length > 0 || s.tool !== 'select' || s.dimEditId !== null) ? s.previewTick : 0));
  const tool = useUi((s) => s.tool);
  const view = useUi((s) => s.view);
  const cursor = useUi((s) => s.cursor);
  const format = useFormat();
  const [editing, setEditing] = useState<{ key: string; text: string } | null>(null);
  const [invalidKey, setInvalidKey] = useState<string | null>(null);
  const [dragGrip, setDragGrip] = useState<DragGripState | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragGripState | null>(null);
  // Fantasma da última prévia: segura as cotas enquanto o cursor vai da prévia até o valor ou o "I" (C05).
  const lastPreview = useRef<PreviewCache>(semPrevia());
  // `tick` entra só para recalcular quando a ferramenta ou a vista se mexem.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const viewport = useMemo(() => editor.viewport(), [tick, tool, ctx.project]);


  useEffect(() => {
    if (!invalidKey) return undefined;
    const tm = setTimeout(() => setInvalidKey(null), INVALID_FLASH_MS);
    return () => clearTimeout(tm);
  }, [invalidKey]);

  const dragging = dragGrip !== null;
  useEffect(() => {
    if (!dragging) return undefined;
    const localPoint = (ev: PointerEvent): { x: number; y: number } => {
      const rect = rootRef.current?.getBoundingClientRect();
      return rect ? { x: ev.clientX - rect.left, y: ev.clientY - rect.top } : { x: ev.clientX, y: ev.clientY };
    };
    const onMove = (ev: PointerEvent): void => {
      const cur = dragRef.current;
      const vp = editor.viewport();
      if (!cur || !vp) return;
      const currPx = localPoint(ev);
      const moved = cur.moved || Math.hypot(currPx.x - cur.startPx.x, currPx.y - cur.startPx.y) >= 4;
      let snapPx: { x: number; y: number } | null = null;
      if (moved && (cur.grip.targetDraggable || cur.grip.pickable)) {
        const worldPt = screenToWorld(vp, currPx);
        const tol = Math.max(0.15, 14 / vp.zoom);
        const ownerId = cur.dim.key.split(':')[1] ?? '';
        const hit = ehPermanente(cur.dim)
          ? dimRefAt(ctx.project, ctx.levelId, worldPt, tol)
          : hitCustomDimTarget(ctx.project, ctx.levelId, worldPt, tol, [ownerId]);
        if (hit) snapPx = worldToScreen(vp, hit.point);
      }
      const next = { ...cur, currPx, moved, snapPx };
      dragRef.current = next;
      setDragGrip(next);
    };
    const onUp = (ev: PointerEvent): void => {
      const cur = dragRef.current;
      dragRef.current = null;
      setDragGrip(null);
      if (!cur) return;
      if (!cur.moved) {
        applyGripClick(cur.grip, cur.dim, ev.shiftKey, t('cvv_dim_undo_ref'));
        return;
      }
      const vp = editor.viewport();
      if (!vp || !(cur.grip.targetDraggable || cur.grip.pickable)) return;
      const worldPt = screenToWorld(vp, localPoint(ev));
      const tol = Math.max(0.15, 14 / vp.zoom);
      if (ehPermanente(cur.dim)) {
        const slot = cur.grip.slot === 'b' ? 'b' : 'a';
        const r = pickRefCommands(ctx.project, ctx.levelId, cur.dim.key.split(':')[1] ?? '', slot, worldPt, tol, lang);
        if ('commands' in r && r.commands.length > 0) editor.applyCommands(t('cvv_dim_undo_ref'), r.commands);
        else if ('error' in r) useUi.setState({ status: r.error });
        return;
      }
      const ownerId = cur.dim.key.split(':')[1] ?? '';
      const hit = hitCustomDimTarget(ctx.project, ctx.levelId, worldPt, tol, [ownerId]);
      if (hit) setDimTarget(cur.dim.key, hit.target);
      else clearDimTarget(cur.dim.key);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [dragging, ctx.project, ctx.levelId, lang, t]);

  const previewing = tool !== 'select';
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const fresh: TempDim[] = useMemo(() => (previewing ? (ctx.settings.showOnPlacement ? toolDims(ctx.overrides) : []) : selDims), [previewing, ctx, selDims, tick]);
  // A planta tira o texto da cota com o campo aberto (a caixa daqui mostra o valor por cima): o estado vai para a interface.
  // Some com a cota da lista, com a mudança de seleção (que encerra a edição) e ao desmontar, para não ficar preso.
  const freshKeys = fresh.map((d) => d.key).join('|');
  useEffect(() => {
    useUi.setState({ dimValorEditandoKey: chaveValorEditando(editing?.key ?? null, freshKeys ? freshKeys.split('|') : []) });
  }, [editing?.key, freshKeys]);
  // Mudança de seleção encerra a edição de valor em curso.
  const selecaoKey = useUi((s) => s.selection).join(',');
  useEffect(() => { setEditing(null); }, [selecaoKey]);
  useEffect(() => () => useUi.setState({ dimValorEditandoKey: null }), []);
  if (!viewport) return null;

  const toScreen = (p: { x: number; y: number }): { x: number; y: number } => worldToScreen(viewport, p);
  const cursorPx = cursor ? toScreen(cursor) : null;
  // A prévia guardada só vale para a MESMA instância da ferramenta (`editor.activeTool` é recriada a cada `activate()`)
  // e no MESMO escopo: reativar a ferramenta, trocar de nível, de vista ou de projeto zera o fantasma.
  const sameScope =
    lastPreview.current.tool === editor.activeTool &&
    lastPreview.current.toolId === tool &&
    lastPreview.current.levelId === ctx.levelId &&
    lastPreview.current.view === view &&
    lastPreview.current.project === ctx.project;
  let dims = fresh;
  if (!previewing) lastPreview.current = semPrevia();
  // Só cota acionável (editável) sobrevive à prévia: o rascunho de parede/grade é de leitura e não pode deixar caixas
  // antigas sobre o desenho depois de terminar, cancelar ou reiniciar a ferramenta.
  else if (fresh.length > 0) {
    lastPreview.current = fresh.some(dimAcionavel) ? { tool: editor.activeTool, toolId: tool, levelId: ctx.levelId, view, project: ctx.project, dims: fresh } : semPrevia();
  } else if (sameScope && holdsLastPreview(0, lastPreview.current.dims.map((d) => valueRect(viewOfDim(d, toScreen, 1 / viewport.zoom, null, lang).textAt)), cursorPx)) {
    dims = lastPreview.current.dims;
  } else lastPreview.current = semPrevia();
  if (dims.length === 0) return null;
  const views = dims.map((d) => ({ dim: d, view: viewOfDim(d, toScreen, 1 / viewport.zoom, invalidKey, lang) }));

  const commit = (dim: TempDim, text: string): void => {
    if (ehCotaDeNivel(dim)) {
      // Cota do nível selecionado no corte: move o nível pelo mesmo caminho do painel (conflitos de escada/rampa incluídos).
      const n = resolveSectionLevelDimEdit(ctx.project, dim, text, currentUnits(), lang);
      setEditing(null);
      if (n.kind === 'error') {
        useUi.setState({ status: n.message });
        setInvalidKey(dim.key);
        return;
      }
      commitLevelElevation(n.levelId, n.elevation);
      return;
    }
    const r = resolveDimEdit(dim, text, currentUnits(), lang);
    setEditing(null);
    if (r.kind === 'error') {
      useUi.setState({ status: r.message });
      setInvalidKey(dim.key);
      return;
    }
    if (r.commands.length === 0) return;
    const applied = editor.applyCommands(t('cvv_dim_undo_edit'), r.commands);
    if (applied.status === 'cancelled') return;
    if (applied.status === 'pending') {
      useUi.setState({ status: { key: 'cvv_dim_confirm_dialog' } });
      return;
    }
    useUi.setState({ status: r.note ?? t('cvv_dim_updated') });
  };

  const makePermanent = (): void => {
    const cmds = toPermanent(ctx.levelId, dims.filter(podeConverter), editor.plantaDonaDasAnotacoes() ?? undefined);
    const before = editor.store.version;
    editor.store.transaction(t('cvv_dim_undo_make_permanent'), () => cmds.forEach((c) => editor.store.exec(c)));
    const suspended = suspensionAfterConversion(before, editor.store.version);
    if (suspended === null) {
      useUi.setState({ status: { key: 'cvv_dim_nothing_convert' } });
      return;
    }
    // As temporárias da seleção somem junto: as pretas nascem no mesmo lugar e não podem se sobrepor. O undo muda a
    // versão e devolve as temporárias (ver `selectionDimsSuspended`).
    suspendSelectionDims(suspended);
    useUi.setState({ status: { key: 'cvv_dim_created' } });
  };

  // Pontas vivas (em tela): só nelas o clique da prévia é do canvas; valor e "I" nunca deixam o clique criar geometria.
  const liveEnds = dims.flatMap((d) => d.ends.map((e) => toScreen(e.at)));
  // Alça: folga para o imã (o cursor fica ao lado do ponto). Valor e "I": só passam ao canvas se cobrem o cursor (trecho
  // curto). Cota de leitura não tem ação: `pointerEvents: none` e o clique atravessa até a ferramenta.
  const captures = (rect: ScreenRect, acionavel: boolean, clearance?: number): 'auto' | 'none' =>
    auto(capturaCota(rect, cursorPx, previewing, liveEnds, acionavel, clearance));
  const widthOf = (d: TempDim): number => larguraDoCampo(editing?.key === d.key ? editing.text : dimText(d, format));
  const valueRects = views.map(({ dim, view }) => valueRect(view.textAt, widthOf(dim)));
  const gripRects = views.flatMap(({ view }) => view.grips.map((g) => rectAround(g.at, 10)));
  const convIdx = views.findIndex(({ dim }) => podeConverter(dim));
  const convert = placeConvertButton(valueRects[convIdx >= 0 ? convIdx : 0]!, [...valueRects, ...gripRects]);
  return (
    <div ref={rootRef} style={{ position: 'absolute', inset: 0, zIndex: 12, pointerEvents: 'none' }}>
      <svg width={viewport.width} height={viewport.height} style={{ position: 'absolute', inset: 0, pointerEvents: 'none' }} aria-hidden="true">
        {views.map(({ dim, view }) => (
          <g key={view.key} stroke={view.invalid ? DANGER : 'var(--accent)'} fill="none" strokeWidth={1} opacity={ocultaDesenhoPermanente(dim, editing?.key ?? null) ? 0 : 1}>
            <line x1={view.line[0].x} y1={view.line[0].y} x2={view.line[1].x} y2={view.line[1].y} />
            {view.extensions.map(([a, b], i) => (
              <line key={`e${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeDasharray="3 2" />
            ))}
            {view.ticks.map(([a, b], i) => (
              <line key={`t${i}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} strokeWidth={1.5} />
            ))}
          </g>
        ))}
        {dragGrip?.moved && (
          <g stroke="var(--accent)" fill="none" strokeWidth={1.25}>
            <line
              x1={dragGrip.anchorPx.x}
              y1={dragGrip.anchorPx.y}
              x2={(dragGrip.snapPx ?? dragGrip.currPx).x}
              y2={(dragGrip.snapPx ?? dragGrip.currPx).y}
              strokeDasharray="4 3"
            />
            {dragGrip.snapPx && <circle cx={dragGrip.snapPx.x} cy={dragGrip.snapPx.y} r={6} />}
          </g>
        )}
      </svg>
      {views.map(({ dim, view }) => {
        const shown = dimText(dim, format);
        const texto = editing?.key === dim.key ? editing.text : shown;
        const width = larguraDoCampo(texto);
        return (
          <div key={view.key}>
            <input
              className="input num"
              aria-label={t('cvv_dim_field_aria', { id: dim.key.split(':').pop() ?? '' })}
              title={view.editable ? t('cvv_dim_edit_tip') : t('cvv_dim_readonly_tip')}
              readOnly={!view.editable}
              style={{ ...BOX, width, left: view.textAt.x, top: view.textAt.y, transform: `translate(-50%, -50%) rotate(${-(view.textRotation ?? 0)}deg)`, appearance: 'none', lineHeight: '22px', textShadow: '0 0 2px var(--panel), 0 0 3px var(--panel)', pointerEvents: captures(valueRect(view.textAt, width), view.editable, 0), ...(view.invalid ? { color: DANGER } : {}), ...(ehPermanenteAnexada(dim) && editing?.key === dim.key ? { background: 'var(--panel)', borderRadius: 3, padding: '0 3px' } : {}), ...(ocultaDesenhoPermanente(dim, editing?.key ?? null) ? { color: 'transparent', textShadow: 'none' } : {}) }}
              value={texto}
              onPointerDown={stop}
              onPointerUp={stop}
              onPointerMove={hover}
              onClick={stop}
              // Campo de leitura não toma o foco: a digitação (ex.: o deslocamento do Mover) segue para a ferramenta (C06).
              onMouseDown={(e) => { if (!view.editable) e.preventDefault(); }}
              onFocus={(e) => {
                if (view.editable) setEditing({ key: dim.key, text: shown });
                e.currentTarget.select();
              }}
              onBlur={() => setEditing(null)}
              onChange={(e) => setEditing({ key: dim.key, text: e.target.value })}
              onKeyDown={(e) => {
                stop(e);
                if (e.key === 'Enter') {
                  commit(dim, e.currentTarget.value);
                  e.currentTarget.blur();
                } else if (e.key === 'Escape') {
                  setEditing(null);
                  e.currentTarget.blur();
                }
              }}
            />
            {view.grips.map((g) => (
              <button
                key={g.overrideKey}
                type="button"
                aria-label={g.title}
                title={g.title}
                style={{ ...GRIP, left: g.at.x, top: g.at.y, pointerEvents: captures(rectAround(g.at, 10), view.editable) }}
                onPointerDown={(e) => {
                  stop(e);
                  if (e.button !== 0) return;
                  const rect = rootRef.current?.getBoundingClientRect();
                  const startPx = rect ? { x: e.clientX - rect.left, y: e.clientY - rect.top } : { x: e.clientX, y: e.clientY };
                  const anchorPx = toScreen(g.slot === dim.ends[0].slot ? dim.b : dim.a);
                  const state: DragGripState = { dim, grip: g, anchorPx, startPx, currPx: startPx, moved: false, snapPx: null };
                  dragRef.current = state;
                  setDragGrip(state);
                }}
                onPointerUp={stop}
                onPointerMove={hover}
                onClick={(e) => {
                  stop(e);
                  if (e.detail === 0) applyGripClick(g, dim, e.shiftKey, t('cvv_dim_undo_ref'));
                }}
              />
            ))}
          </div>
        );
      })}
      {/* Cota permanente já é permanente: o "I" só converte cotas dinâmicas (parede, porta...). */}
      {views.some(({ dim }) => podeConverter(dim)) && (
      <button
        type="button"
        className="btn"
        aria-label={t('cvv_dim_convert_permanent')}
        title={t('cvv_dim_convert_permanent')}
        style={{ position: 'absolute', left: convert.x, top: convert.y, width: convert.w, height: convert.h, padding: 0, pointerEvents: captures(convert, true, 0), zIndex: 13 }}
        onPointerDown={stop}
        onPointerUp={stop}
        onPointerMove={hover}
        onClick={(e) => {
          stop(e);
          makePermanent();
        }}
      >
        I
      </button>
      )}
    </div>
  );
}
