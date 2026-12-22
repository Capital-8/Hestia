import { useCallback, useEffect, useState, type DragEvent } from 'react';
import { projectSheets, sheetDimsMm, sheetInnerBox, sheetOf, type Sheet, type SheetViewSource } from '@hestia/model';
import { prefetchViewportParts } from '@hestia/render';
import { editor } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { useI18n, type TextLike } from '../../editor/i18n.ts';
import { addViewportAtAction, dragPlacement, type DragPlacement } from '../../editor/sheetInsert.ts';
import { draggedSheetView, endSheetDrag, SHEET_VIEW_MIME } from '../../editor/sheetDrag.ts';
import { prepararArraste, soltarDetalhe, type PreparoDeArraste } from '../../editor/detalheArraste.ts';
import { encodeInsertArg } from '../../editor/sheetInsertArg.ts';
import { warmLayerStrings } from './SheetGroupContent.tsx';
import { snapMove, type SnapGuide } from './sheetSnap.ts';
import { clampBoxToInner, type InnerBox, type PaperPoint } from './sheetSelection.ts';

const say = (status: TextLike): void => useUi.setState({ status });

/** Última vista/escala/caixa já preparada no cache durante o arraste (o `dragover` dispara dezenas de vezes por segundo). */
let prefetched = '';
let prefetchedProject: unknown = null;

/**
 * Durante o arraste do Navegador calcula o desenho da vista na escala prevista e o deixa no cache: ao soltar, a vista
 * entra por acerto de cache (só o desenho na tela), sem esperar o cálculo do corte/planta.
 */
function prefetchDraggedView(sheet: Sheet, view: SheetViewSource, plan: DragPlacement): void {
  const project = editor.project;
  const key = JSON.stringify([view, plan.scale, plan.size]);
  if (key === prefetched && project === prefetchedProject) return;
  prefetched = key;
  prefetchedProject = project;
  window.setTimeout(() => {
    try {
      const parts = prefetchViewportParts(project, { id: 'prefetch', view, at: { x: 0, y: 0 }, size: plan.size, scale: plan.scale }, useI18n.getState().lang);
      warmLayerStrings(parts, sheetDimsMm(sheet).h);
    } catch {
      /* o soltar recalcula e mostra o erro de verdade */
    }
  }, 0);
}

export interface SheetDropPreview {
  box: { x: number; y: number; w: number; h: number };
  label: string;
  scale: number;
  adjusted: boolean;
  /** Arraste de detalhamento: as vistas do bloco (mm de papel); ausente no arraste de uma vista só. */
  partes?: { x: number; y: number; w: number; h: number }[];
}

type Bloco = Extract<PreparoDeArraste, { tipo: 'bloco' }>;

/** Área útil onde o bloco vai entrar: a da folha, ou a do formato maior que ela vai assumir. */
const caixaUtil = (bloco: Bloco, sheet: Sheet, inner: InnerBox): InnerBox => (bloco.formato ? sheetInnerBox({ ...sheet, size: bloco.formato }) : inner);

/** Lugar do bloco centrado no ponteiro, com o mesmo encaixe e limite da área útil do arraste de uma vista. */
function posicionar(bloco: { w: number; h: number }, sheet: Sheet, pt: PaperPoint, inner: InnerBox, snap: boolean, grid: boolean, zoom: number): { at: PaperPoint; guides: SnapGuide[] } {
  const raw = { x: pt.x - bloco.w / 2, y: pt.y - bloco.h / 2, w: bloco.w, h: bloco.h };
  const targets = sheet.viewports.map((v) => ({ x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h }));
  const sn = snap ? snapMove(raw, { boxes: targets, inner, step: grid ? 5 : undefined }, { tolMm: 6 / zoom }) : { box: raw, guides: [] as SnapGuide[] };
  const box = clampBoxToInner(sn.box, inner);
  return { at: { x: box.x, y: box.y }, guides: sn.guides };
}

/** Por que o item não entra na folha, na barra de status. */
function recusa(preparo: Exclude<PreparoDeArraste, Bloco>, label: string): TextLike {
  if (preparo.tipo === 'naoCabe') return { key: 'cvs_drop_det_nao_cabe', args: { label } };
  if (preparo.tipo === 'vazio') return { key: 'det031_erro_sem_prancha' };
  const prancha = projectSheets(editor.project).find((s) => s.id === preparo.sheetId);
  return { key: 'cvs_drop_det_colocado', args: { label, prancha: prancha ? `${prancha.number} ${prancha.name}` : '' } };
}

export interface SheetDropApi {
  preview: SheetDropPreview | null;
  guides: readonly SnapGuide[];
  onDragOver: (e: DragEvent<HTMLDivElement>) => void;
  onDragLeave: (e: DragEvent<HTMLDivElement>) => void;
  onDrop: (e: DragEvent<HTMLDivElement>) => void;
}

/**
 * Arrastar uma vista do Navegador de projeto para a prancha (estilo Revit): durante o `dragover` desenha o retângulo
 * tracejado com nome e escala, encaixa nas outras vistas e, ao soltar, insere centrada no ponteiro na escala natural
 * (ou na maior que cabe), deixando a vista nova selecionada. Um passo de desfazer. Com Shift ao soltar, abre a janela
 * "Inserir vistas" (lista de vistas e escolha da escala), com a vista solta marcada e entrando no ponto solto.
 */
export function useSheetDrop(args: {
  sheetId: string;
  sheet: Sheet | null;
  paperAt: (e: { clientX: number; clientY: number }) => PaperPoint;
  inner: InnerBox;
  zoom: number;
  snap: boolean;
  grid: boolean;
  onAdded: (ids: string[]) => void;
}): SheetDropApi {
  const { sheetId, sheet, paperAt, inner, zoom, snap, grid, onAdded } = args;
  const [drop, setDrop] = useState<{ placement: DragPlacement; label: string; guides: SnapGuide[] } | null>(null);
  const [det, setDet] = useState<{ bloco: Bloco; at: PaperPoint; label: string; guides: SnapGuide[] } | null>(null);

  // Arraste cancelado (Esc ou solto fora): o `dragend` chega na origem, não na folha.
  useEffect(() => {
    if (!drop && !det) return;
    const clear = (): void => {
      setDrop(null);
      setDet(null);
    };
    window.addEventListener('dragend', clear);
    window.addEventListener('drop', clear);
    return () => {
      window.removeEventListener('dragend', clear);
      window.removeEventListener('drop', clear);
    };
  }, [drop, det]);

  const onDragOver = useCallback(
    (e: DragEvent<HTMLDivElement>): void => {
      if (!sheet) return;
      const src = draggedSheetView();
      if (!src || !e.dataTransfer.types.includes(SHEET_VIEW_MIME)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (src.detalhe !== undefined) {
        const preparo = prepararArraste(editor.project, sheet, src.detalhe, useI18n.getState().lang);
        if (preparo.tipo !== 'bloco') {
          // O soltar continua aceito para explicar o motivo na barra de status.
          setDet(null);
          return;
        }
        const { at, guides } = posicionar(preparo, sheet, paperAt(e), caixaUtil(preparo, sheet, inner), snap, grid, zoom);
        setDet((prev) => (prev && prev.bloco === preparo && Math.abs(prev.at.x - at.x) < 1e-6 && Math.abs(prev.at.y - at.y) < 1e-6 ? prev : { bloco: preparo, at, label: src.label, guides }));
        return;
      }
      const plan = dragPlacement(editor.project, sheet, src.view, paperAt(e));
      if (!plan) {
        setDrop(null);
        return;
      }
      prefetchDraggedView(sheet, src.view, plan);
      const targets = sheet.viewports.map((v) => ({ x: v.at.x, y: v.at.y, w: v.size.w, h: v.size.h }));
      const sn = snap
        ? snapMove({ x: plan.at.x, y: plan.at.y, w: plan.size.w, h: plan.size.h }, { boxes: targets, inner, step: grid ? 5 : undefined }, { tolMm: 6 / zoom })
        : { box: { x: plan.at.x, y: plan.at.y, w: plan.size.w, h: plan.size.h }, guides: [] as SnapGuide[] };
      const box = clampBoxToInner(sn.box, inner);
      const next = { placement: { ...plan, at: { x: box.x, y: box.y } }, label: src.label, guides: sn.guides };
      setDrop((prev) =>
        prev && Math.abs(prev.placement.at.x - next.placement.at.x) < 1e-6 && Math.abs(prev.placement.at.y - next.placement.at.y) < 1e-6 && prev.label === next.label && prev.placement.scale === next.placement.scale
          ? prev
          : next,
      );
    },
    [sheet, paperAt, snap, grid, inner, zoom],
  );

  const onDragLeave = useCallback((e: DragEvent<HTMLDivElement>): void => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setDrop(null);
    setDet(null);
  }, []);

  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>): void => {
      if (!sheet) return;
      e.preventDefault();
      const src = draggedSheetView();
      const planned = drop;
      setDrop(null);
      setDet(null);
      endSheetDrag();
      if (!src) return;
      if (src.detalhe !== undefined) {
        const lang = useI18n.getState().lang;
        try {
          const preparo = prepararArraste(editor.project, sheet, src.detalhe, lang);
          if (preparo.tipo !== 'bloco') {
            say(recusa(preparo, src.label));
            return;
          }
          const { at } = posicionar(preparo, sheet, paperAt(e), caixaUtil(preparo, sheet, inner), snap, grid, zoom);
          const ids = soltarDetalhe(editor.store, sheetId, preparo, at, lang);
          onAdded(ids);
          say(preparo.formato
            ? { key: 'cvs_drop_det_done_formato', args: { label: src.label, n: ids.length, formato: preparo.formato } }
            : { key: 'cvs_drop_det_done', args: { label: src.label, n: ids.length } });
        } catch (err) {
          say(err instanceof Error ? err.message : { key: 'cvs_drop_failed' });
        }
        return;
      }
      // Shift ao soltar: abre a janela grande com a escala a escolher, centrada onde soltou (senão insere direto, como o Revit).
      if (e.shiftKey) {
        useUi.setState({ dialog: 'addView', dialogArg: encodeInsertArg({ sheetId, view: src.view, centre: paperAt(e) }) });
        return;
      }
      const placement = planned?.placement ?? dragPlacement(editor.project, sheet, src.view, paperAt(e));
      if (!placement) {
        say({ key: 'cvs_drop_too_big' });
        return;
      }
      try {
        const id = addViewportAtAction(editor.store, sheetId, src.view, placement);
        onAdded([id]);
        say({
          key: placement.adjusted ? 'cvs_drop_done_adjusted' : 'cvs_drop_done',
          args: { label: src.label, scale: placement.scale },
        });
      } catch (err) {
        say(err instanceof Error ? err.message : { key: 'cvs_drop_failed' });
      }
    },
    [sheet, drop, paperAt, sheetId, onAdded, inner, snap, grid, zoom],
  );

  const preview = drop ? { box: { x: drop.placement.at.x, y: drop.placement.at.y, w: drop.placement.size.w, h: drop.placement.size.h }, label: drop.label, scale: drop.placement.scale, adjusted: drop.placement.adjusted } : null;
  const previewDet: SheetDropPreview | null = det
    ? {
        box: { x: det.at.x, y: det.at.y, w: det.bloco.w, h: det.bloco.h },
        label: det.label,
        scale: det.bloco.vistas[0]!.escala,
        adjusted: false,
        partes: det.bloco.vistas.map((v) => ({ x: det.at.x + v.x, y: det.at.y + v.y, w: v.w, h: v.h })),
      }
    : null;
  // Mantém o import de `sheetOf` útil para quem for depurar: garante que a prancha é a mesma do store.
  if (sheet && sheetOf(editor.project, sheetId) !== sheet) return { preview: null, guides: [], onDragOver, onDragLeave, onDrop };
  return { preview: previewDet ?? preview, guides: det?.guides ?? drop?.guides ?? [], onDragOver, onDragLeave, onDrop };
}
