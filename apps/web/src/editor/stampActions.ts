import {
  newSheetId,
  newSheetTemplateId,
  newStampTemplateId,
  newViewportId,
  allSheetTemplates,
  paperMmValid,
  sheetInnerBox,
  sheetOf,
  sheetTemplateOf,
  stampBoxOf,
  stampCustomFieldIds,
  stampFieldsIssue,
  stampTemplateOf,
  mergeStampFields,
  type ProjectStampField,
  type Id,
  type Project,
  type ProjectStore,
  type Sheet,
  type SheetGuide,
  type SheetStampRef,
  type SheetTemplate,
  type SheetViewport,
  type StampTemplate,
} from '@hestia/model';
import { t, useI18n } from './i18n.ts';
import { viewportModelPoint, viewportModelPointOfView } from '@hestia/render';
import { changeSheetAction, freeSpot, newSheet } from './sheetActions.ts';
import { newId } from '@hestia/model';

/**
 * Ações dos modelos de carimbo e de prancha e do layout livre (0.2.9). Cada uma é um comando com desfazer; o que é
 * função pura (prancha de um modelo, guias) fica aqui para o teste e a tela só chama.
 */

const lang = (): ReturnType<typeof useI18n.getState>['lang'] => useI18n.getState().lang;
const fail = (e: unknown, key: 'prn29_err_refused' = 'prn29_err_refused'): string => (e instanceof Error ? e.message : t(lang(), key));

/** Prancha nova com o papel, a margem e o carimbo do modelo. */
export function sheetFromTemplate(p: Pick<Project, 'sheets' | 'name' | 'sheetViewLabel' | 'stampTemplates' | 'sheetTemplates'>, tpl: SheetTemplate, today = new Date()): Sheet {
  const base = newSheet(p, today);
  return {
    ...base,
    size: tpl.size,
    orientation: tpl.orientation,
    margin: tpl.margin,
    margins: tpl.margins ? { ...tpl.margins } : undefined,
    ...(tpl.paperMm ? { paperMm: { ...tpl.paperMm } } : {}),
    stamp: { templateId: tpl.stampId, ...(tpl.anchor ? { anchor: tpl.anchor } : {}) },
  };
}

/** Cria uma prancha a partir de um modelo de prancha. Devolve o id ou a recusa em texto. */
export function addSheetFromTemplateAction(store: ProjectStore, templateId: Id): { id: Id } | { error: string } {
  const tpl = sheetTemplateOf(store.project, templateId);
  if (!tpl) return { error: t(lang(), 'prn29_err_template_missing') };
  const sheet = sheetFromTemplate(store.project, tpl);
  try {
    store.exec({ type: 'addSheet', sheet }, t(lang(), 'prn29_undo_sheet_from_template'));
    return { id: sheet.id };
  } catch (e) {
    return { error: fail(e) };
  }
}

/** Troca o modelo de uma prancha (papel, margem, carimbo e posição) mantendo as vistas, que se reencaixam se preciso. */
export function applySheetTemplateAction(store: ProjectStore, sheetId: Id, templateId: Id): string | null {
  const tpl = sheetTemplateOf(store.project, templateId);
  if (!tpl) return t(lang(), 'prn29_err_template_missing');
  return changeSheetAction(store, sheetId, {
    size: tpl.size,
    orientation: tpl.orientation,
    margin: tpl.margin,
    margins: tpl.margins ? { ...tpl.margins } : undefined,
    paperMm: tpl.paperMm ? { ...tpl.paperMm } : undefined,
    stamp: { templateId: tpl.stampId, ...(tpl.anchor ? { anchor: tpl.anchor } : {}) },
  });
}

/** Escolhe o carimbo (modelo e posição) de uma prancha. As vistas que ficariam sob o carimbo não se movem. */
export function setSheetStampAction(store: ProjectStore, sheetId: Id, ref: SheetStampRef): string | null {
  if (!stampTemplateOf(store.project, ref.templateId)) return t(lang(), 'prn29_err_template_missing');
  try {
    store.exec({ type: 'updateSheet', id: sheetId, patch: { stamp: ref } }, t(lang(), 'prn29_undo_set_stamp'));
    return null;
  } catch (e) {
    return fail(e);
  }
}

/** Grava (cria ou substitui) um modelo de carimbo do projeto. */
export function saveStampTemplateAction(store: ProjectStore, tpl: StampTemplate): string | null {
  try {
    store.exec({ type: 'upsertStampTemplate', template: tpl }, t(lang(), 'prn29_undo_stamp_save'));
    return null;
  } catch (e) {
    return fail(e);
  }
}

export function removeStampTemplateAction(store: ProjectStore, id: Id): string | null {
  try {
    store.exec({ type: 'removeStampTemplate', id }, t(lang(), 'prn29_undo_stamp_delete'));
    return null;
  } catch {
    return t(lang(), 'prn29_err_in_use');
  }
}

/** Modelo de prancha com o papel, a margem e o carimbo de uma prancha existente. */
export function sheetTemplateFromSheet(s: Sheet, name: string, id: Id = newSheetTemplateId()): SheetTemplate {
  return {
    id,
    name,
    size: s.size,
    orientation: s.orientation,
    margin: s.margin,
    ...(s.margins ? { margins: { ...s.margins } } : {}),
    ...(s.paperMm ? { paperMm: { ...s.paperMm } } : {}),
    stampId: s.stamp?.templateId ?? 'builtin:classic',
    ...(s.stamp?.anchor ? { anchor: s.stamp.anchor } : {}),
  };
}

export function saveSheetTemplateAction(store: ProjectStore, tpl: SheetTemplate): string | null {
  try {
    store.exec({ type: 'upsertSheetTemplate', template: tpl }, t(lang(), 'prn29_undo_sheet_template_save'));
    return null;
  } catch (e) {
    return fail(e);
  }
}

export function removeSheetTemplateAction(store: ProjectStore, id: Id): string | null {
  try {
    store.exec({ type: 'removeSheetTemplate', id }, t(lang(), 'prn29_undo_sheet_template_delete'));
    return null;
  } catch (e) {
    return fail(e);
  }
}

/** Papel personalizado válido (mm, retrato)? */
export const customPaperValid = paperMmValid;

/** Modelos de prancha para escolha: embutidos primeiro, depois os do projeto. */
export const sheetTemplateChoices = (p: Project): SheetTemplate[] => allSheetTemplates(p);

// ---- layout livre ------------------------------------------------------------------------------------------------

/** Tamanho de partida de um item livre (mm de papel), reduzido para caber na área de desenho. */
function freeSize(s: Sheet, want: { w: number; h: number }): { w: number; h: number } {
  const inner = sheetInnerBox(s);
  return { w: Math.min(want.w, inner.x1 - inner.x0), h: Math.min(want.h, inner.y1 - inner.y0) };
}

function addFreeViewport(store: ProjectStore, sheetId: Id, view: SheetViewport['view'], want: { w: number; h: number }, undoKey: 'prn29_undo_free_text' | 'prn29_undo_free_image'): Id {
  const s = sheetOf(store.project, sheetId);
  if (!s) throw new Error(t(lang(), 'cvs_sheet_missing_err'));
  const size = freeSize(s, want);
  const at = freeSpot(s, size, stampBoxOf(store.project, s));
  const viewport: SheetViewport = {
    id: newViewportId(),
    view,
    at,
    size,
    scale: 1,
    anchorModel: viewportModelPointOfView(store.project, view, 1),
    frame: false,
    label: { show: false },
  };
  store.exec({ type: 'addViewport', sheetId, viewport }, t(lang(), undoKey));
  return viewport.id;
}

/** Texto livre na prancha, no primeiro lugar livre. */
export function addFreeTextAction(store: ProjectStore, sheetId: Id, text = t(lang(), 'prn29_free_text_default'), sizeMm = 3.5): Id {
  return addFreeViewport(store, sheetId, { kind: 'freeText', text, sizeMm }, { w: 70, h: 20 }, 'prn29_undo_free_text');
}

/** Imagem livre na prancha (data URL PNG/JPEG já reduzida). */
export function addFreeImageAction(store: ProjectStore, sheetId: Id, src: string): Id {
  return addFreeViewport(store, sheetId, { kind: 'freeImage', src }, { w: 50, h: 40 }, 'prn29_undo_free_image');
}

/** Edita o conteúdo de um texto livre. */
export function updateFreeTextAction(store: ProjectStore, sheetId: Id, vpId: Id, patch: { text?: string; sizeMm?: number; align?: 'left' | 'center' | 'right' }): string | null {
  const vp = sheetOf(store.project, sheetId)?.viewports.find((v) => v.id === vpId);
  if (!vp || vp.view.kind !== 'freeText') return t(lang(), 'cvs_view_missing');
  try {
    store.exec(
      {
        type: 'updateViewport',
        sheetId,
        id: vpId,
        patch: {
          view: { ...vp.view, ...patch },
          ...(vp.anchorModel ? {} : { anchorModel: viewportModelPoint(store.project, vp) }),
        },
      },
      t(lang(), 'prn29_undo_free_edit'),
    );
    return null;
  } catch (e) {
    return fail(e);
  }
}

/** Troca a lista de guias da prancha (um passo de desfazer). */
export function setGuidesAction(store: ProjectStore, sheetId: Id, guides: SheetGuide[]): string | null {
  try {
    store.exec({ type: 'updateSheet', id: sheetId, patch: { guides: guides.length ? guides : undefined } }, t(lang(), 'prn29_undo_guides'));
    return null;
  } catch (e) {
    return fail(e);
  }
}

export const newGuide = (axis: 'x' | 'y', at: number): SheetGuide => ({ id: newId('gde'), axis, at });

// ---- campos criados pelo usuário ---------------------------------------------------------------------------------

/** Grava a lista de campos do projeto (um passo de desfazer). Devolve a recusa em texto, ou null. */
export function setStampFieldsAction(store: ProjectStore, fields: ProjectStampField[]): string | null {
  const issue = stampFieldsIssue(fields, lang());
  if (issue) return issue;
  try {
    store.exec({ type: 'setStampFields', fields }, t(lang(), 'carimbo_undo_fields'));
    return null;
  } catch (e) {
    return fail(e);
  }
}

export function addStampFieldAction(store: ProjectStore, name: string): { id: Id } | { error: string } {
  const id = newId('fld');
  const error = setStampFieldsAction(store, [...(store.project.stampFields ?? []), { id, name }]);
  return error ? { error } : { id };
}

export const updateStampFieldAction = (store: ProjectStore, id: Id, patch: { name?: string; value?: string }): string | null =>
  setStampFieldsAction(store, (store.project.stampFields ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)));

export const removeStampFieldAction = (store: ProjectStore, id: Id): string | null =>
  setStampFieldsAction(store, (store.project.stampFields ?? []).filter((f) => f.id !== id));

/** Quantos modelos do projeto usam o campo. */
export const stampFieldUsage = (p: Pick<Project, 'stampTemplates'>, id: Id): number =>
  (p.stampTemplates ?? []).filter((tpl) => stampCustomFieldIds(tpl).includes(id)).length;

/** Traz para o projeto os campos de um modelo importado (mesmo nome = mesmo campo). */
export function importStampFieldsAction(store: ProjectStore, incoming: readonly { id: string; name: string }[]): { idMap: Record<string, string>; added: string[] } | { error: string } {
  const merged = mergeStampFields(store.project.stampFields ?? [], incoming, () => newId('fld'));
  if (merged.added.length > 0) {
    const error = setStampFieldsAction(store, merged.fields);
    if (error) return { error };
  }
  return { idMap: merged.idMap, added: merged.added };
}

/** Novo id de modelo de carimbo (para quem monta a cópia). */
export { newStampTemplateId, newSheetId };
