import {
  customFieldId,
  customFieldKey,
  isCustomFieldKey,
  mapStampFieldRefs,
  newStampTemplateId,
  projectSheets,
  stampTemplateOf,
  type Id,
  type ProjectStore,
  type StampTemplate,
} from '@hestia/model';
import { importStampFieldsAction, saveStampTemplateAction } from './stampActions.ts';
import { freeName, type KeptStamp } from './stampLocal.ts';
import { t, useI18n } from './i18n.ts';

/** Usar um selo da galeria nas folhas, trazendo para o projeto o que ele precisa. Um passo de desfazer. */
export type StampSource = { kind: 'project'; id: Id } | { kind: 'kept'; stamp: KeptStamp };

const same = (a: StampTemplate, b: StampTemplate): boolean => JSON.stringify({ ...a, id: '', name: '' }) === JSON.stringify({ ...b, id: '', name: '' });

/** Copia um selo guardado para o projeto (campos pelo nome, sem repetir); o que já está lá igual é reaproveitado. */
function bringKept(store: ProjectStore, kept: KeptStamp): Id {
  const merged = importStampFieldsAction(store, kept.fields);
  if ('error' in merged) throw new Error(merged.error);
  const tpl = mapStampFieldRefs(kept.template, (k) => (isCustomFieldKey(k) ? customFieldKey(merged.idMap[customFieldId(k)] ?? customFieldId(k)) : k));
  const own = store.project.stampTemplates ?? [];
  const found = own.find((x) => same(x, tpl));
  if (found) return found.id;
  const id = newStampTemplateId();
  const error = saveStampTemplateAction(store, { ...tpl, id, name: freeName(tpl.name, own.map((x) => x.name)) });
  if (error) throw new Error(error);
  return id;
}

/** Aplica o selo às folhas pedidas (ou a todas). Devolve quantas mudaram, ou o motivo da recusa. */
export function applyStamp(store: ProjectStore, source: StampSource, sheetIds: readonly Id[] | 'all'): { id: Id; sheets: number } | { error: string } {
  const lang = useI18n.getState().lang;
  const targets = sheetIds === 'all' ? projectSheets(store.project).map((s) => s.id) : [...sheetIds];
  let id: Id = '';
  try {
    store.transaction(t(lang, 'se31_undo_use'), () => {
      id = source.kind === 'kept' ? bringKept(store, source.stamp) : source.id;
      if (!stampTemplateOf(store.project, id)) throw new Error(t(lang, 'prn29_err_template_missing'));
      for (const sheetId of targets) {
        const sheet = projectSheets(store.project).find((s) => s.id === sheetId);
        if (!sheet) continue;
        store.exec({ type: 'updateSheet', id: sheetId, patch: { stamp: { templateId: id, ...(sheet.stamp?.anchor ? { anchor: sheet.stamp.anchor } : {}) } } }, t(lang, 'se31_undo_use'));
      }
    });
  } catch (e) {
    return { error: e instanceof Error ? e.message : t(lang, 'prn29_err_refused') };
  }
  return { id, sheets: targets.length };
}
