import { activeViewOf, type ActiveViewFields, type OpenView } from './openViews.ts';
import type { UiState } from './state.ts';

/**
 * Campos da barra de abas. A vista ativa (`activeViewOf`) precisa de TODOS os campos de `ActiveViewFields`: sem
 * `planViewId` duas plantas do mesmo nível viram a mesma aba (a padrão) e sem `view3dViewId` as vistas 3D salvas também.
 */
export type CamposDasAbas = ActiveViewFields & Pick<UiState, 'openViews' | 'propsOpen' | 'browserOpen'>;

/** Fatia do estado que a barra de abas lê. Fonte única do `useShallow` de `ViewTabs.tsx` e dos testes. */
export function camposDasAbas(u: UiState): CamposDasAbas {
  return {
    openViews: u.openViews,
    view: u.view,
    levelId: u.levelId,
    planKind: u.planKind,
    areaPlanId: u.areaPlanId,
    planViewId: u.planViewId,
    view3dViewId: u.view3dViewId,
    sectionId: u.sectionId,
    sheetId: u.sheetId,
    detalheElementId: u.detalheElementId,
    faceView: u.faceView,
    propsOpen: u.propsOpen,
    browserOpen: u.browserOpen,
  };
}

/** Vista ativa da barra de abas (a mesma que recebe o destaque e o `onClick` das abas). */
export function vistaAtivaDasAbas(f: ActiveViewFields): OpenView | null {
  return activeViewOf(f);
}
