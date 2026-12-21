import { createContext, useContext, useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import type { FaceLayerTarget, FaceSlot, Id } from '@hestia/model';
import { planKindOf, type ActiveViewFields, type PlanKind } from './openViews.ts';
import { findPane, type PaneId, type PaneView } from './panes.ts';
import { usePanes } from './paneStore.ts';
import { useUi } from './state.ts';

/** Campos de vista de um painel: o mesmo subconjunto de `UiState` que define a vista (ver `ActiveViewFields`). */
export interface PaneViewFields {
  view: 'plan' | '3d' | 'section' | 'sheet' | 'detalhe' | 'face';
  levelId: Id;
  sectionId: Id | null;
  sheetId: Id | null;
  /** Elemento aberto na aba de desenho do detalhamento (só com `view` 'detalhe'). */
  detalheElementId?: Id | null;
  planKind: PlanKind;
  areaPlanId: Id | null;
  /** Planta de disciplina (só com `planKind` 'floor'); ausente = planta padrão. Só aparece quando definida. */
  planViewId?: Id | null;
  /** Vista 3D salva; ausente/nulo = 3D padrão. */
  view3dViewId?: Id | null;
  faceView?: { elementId: Id; face: FaceSlot; layer: FaceLayerTarget } | null;
}

/** Contexto do painel que o canvas instancia: de qual painel é e se é o ativo. */
export interface PaneContextValue {
  paneId: PaneId;
  isActive: boolean;
}
export const PaneContext = createContext<PaneContextValue | null>(null);

/**
 * Campos de vista de uma `PaneView`. `fallbackLevelId` preenche o nível das vistas que não têm nível próprio (3D, corte, prancha):
 * a 3D e o corte ainda usam o nível ativo do app.
 */
export function fieldsOfView(v: PaneView, fallbackLevelId: Id): PaneViewFields {
  switch (v.kind) {
    case 'plan':
      return { view: 'plan', levelId: v.levelId, sectionId: null, sheetId: null, planKind: planKindOf(v), areaPlanId: planKindOf(v) === 'area' ? (v.areaPlanId ?? null) : null, faceView: null, ...(planKindOf(v) === 'floor' && v.planViewId ? { planViewId: v.planViewId } : {}) };
    case '3d':
      return { view: '3d', levelId: fallbackLevelId, sectionId: null, sheetId: null, planKind: 'floor', areaPlanId: null, faceView: null, ...(v.viewId ? { view3dViewId: v.viewId } : {}) };
    case 'section':
      return { view: 'section', levelId: fallbackLevelId, sectionId: v.viewId, sheetId: null, planKind: 'floor', areaPlanId: null, faceView: null };
    case 'sheet':
      return { view: 'sheet', levelId: fallbackLevelId, sectionId: null, sheetId: v.sheetId, planKind: 'floor', areaPlanId: null, faceView: null };
    case 'detalhe':
      return { view: 'detalhe', levelId: fallbackLevelId, sectionId: null, sheetId: null, detalheElementId: v.elementId, planKind: 'floor', areaPlanId: null, faceView: null };
    case 'face':
      return { view: 'face', levelId: fallbackLevelId, sectionId: null, sheetId: null, planKind: 'floor', areaPlanId: null, faceView: { elementId: v.elementId, face: v.face, layer: v.layer } };
  }
}

/** Os campos de vista de um estado da interface (descarta o resto). Render não é vista de painel: cai na planta. */
export function pickViewFields(s: ActiveViewFields): PaneViewFields {
  const planKind = s.planKind ?? 'floor';
  const view = s.view === 'render' ? 'plan' : s.view;
  return { view, levelId: s.levelId, sectionId: s.sectionId, sheetId: s.sheetId, planKind, areaPlanId: s.areaPlanId ?? null, faceView: s.faceView ?? null, ...(view === 'detalhe' && s.detalheElementId ? { detalheElementId: s.detalheElementId } : {}), ...(planKind === 'floor' && s.planViewId ? { planViewId: s.planViewId } : {}), ...(view === '3d' && s.view3dViewId ? { view3dViewId: s.view3dViewId } : {}) };
}

/** Estado da interface com a vista sobreposta pela do painel (leituras do canvas de um painel inativo). */
export function withViewFields<T extends ActiveViewFields>(ui: T, f: PaneViewFields): T {
  const out = { ...ui, ...f };
  // Painel 3D padrão (ou vista que não é 3D): o id de uma vista salva do app não pode vazar para o painel.
  return (f.view === '3d' && f.view3dViewId ? out : { ...out, view3dViewId: undefined }) as T;
}

/**
 * Campos de vista do painel agora (sem assinatura). Painel ativo, indefinido ou desconhecido: os do `useUi`, como hoje;
 * painel inativo: os da `PaneView` guardada nele.
 */
export function paneViewFieldsNow(paneId?: PaneId): PaneViewFields {
  const ui = useUi.getState();
  const layout = usePanes.getState().layout;
  if (paneId === undefined || paneId === layout.activeId) return pickViewFields(ui);
  const pane = findPane(layout, paneId);
  return pane ? fieldsOfView(pane.view, ui.levelId) : pickViewFields(ui);
}

/** Descritor de vista do painel, reativo. Sem `paneId` (ou painel ativo) lê de `useUi`; inativo, lê o `PaneView` guardado. */
export function usePaneView(paneId?: PaneId): PaneViewFields {
  const ctx = useContext(PaneContext);
  const id = paneId ?? ctx?.paneId;
  const activeId = usePanes((s) => s.layout.activeId);
  const fromUi = useUi(useShallow((s) => pickViewFields(s)));
  const pane = usePanes((s) => (id === undefined ? null : findPane(s.layout, id)));
  const fallbackLevel = fromUi.levelId;
  return useMemo(
    () => (id === undefined || id === activeId || !pane ? fromUi : fieldsOfView(pane.view, fallbackLevel)),
    [id, activeId, pane, fromUi, fallbackLevel],
  );
}
