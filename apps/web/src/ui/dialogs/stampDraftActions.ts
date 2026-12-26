import {
  customFieldId,
  customFieldKey,
  exportStampTemplate,
  isCustomFieldKey,
  mapStampFieldRefs,
  newStampTemplateId,
  parseStampTemplateFile,
  stampImageIssue,
  stampTemplateIssue,
  structuredCloneJson,
} from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { readImageFile } from '../../editor/sheetImages.ts';
import { saveText } from '../../editor/saveText.ts';
import { importStampFieldsAction, removeStampTemplateAction, saveStampTemplateAction } from '../../editor/stampActions.ts';
import { fillCell } from '../../editor/stampFieldDrop.ts';
import { browserStorage, freeName, keepStamp, type KeptStamp } from '../../editor/stampLocal.ts';
import { useUi } from '../../editor/state.ts';
import type { Lang, useT } from '../../editor/i18n.ts';
import type { StampDraft } from './stampDraft.ts';

export interface StampMessage {
  level: 'erro' | 'ok';
  text: string;
}

interface Context {
  ed: StampDraft;
  lang: Lang;
  t: ReturnType<typeof useT>['t'];
  setMsg: (m: StampMessage) => void;
  close: () => void;
  openEditor: () => void;
}

/** Ações sobre o selo como um todo: salvar, guardar no computador, arquivo, logotipo. */
export function stampDraftActions({ ed, lang, t, setMsg, close, openEditor }: Context) {
  const { p, tpl, grid, range } = ed;
  const fields = p.stampFields ?? [];
  const error = (text: string): void => setMsg({ level: 'erro', text });
  const editKept = (stamp: KeptStamp): void => {
    const merged = importStampFieldsAction(editor.store, stamp.fields);
    if ('error' in merged) return error(merged.error);
    const own = mapStampFieldRefs(stamp.template, (k) => (isCustomFieldKey(k) ? customFieldKey(merged.idMap[customFieldId(k)] ?? customFieldId(k)) : k));
    ed.reset({ ...structuredCloneJson(own), id: newStampTemplateId(), name: freeName(stamp.name, (p.stampTemplates ?? []).map((x) => x.name)) });
    openEditor();
  };
  const keep = (): void => {
    const current = ed.present();
    const issue = stampTemplateIssue(current, lang);
    if (issue) return error(issue);
    const r = keepStamp(browserStorage(), current, fields);
    setMsg('error' in r ? { level: 'erro', text: t(r.error === 'full' ? 'se31_storage_full' : 'se31_storage_off') } : { level: 'ok', text: t('se31_kept') });
  };
  const save = (): void => {
    const current = ed.present();
    const issue = stampTemplateIssue(current, lang) ?? saveStampTemplateAction(editor.store, current);
    setMsg(issue ? { level: 'erro', text: issue } : { level: 'ok', text: t('prn29_saved') });
  };
  const removeStored = (): void => {
    const err = removeStampTemplateAction(editor.store, tpl.id);
    if (err) return error(err);
    close();
  };
  const exportFile = async (): Promise<void> => {
    const status = await saveText(`${tpl.name.trim() || 'carimbo'}.hestia-stamp.json`, exportStampTemplate(ed.present(), fields));
    useUi.setState({ status });
  };
  const importFile = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    const r = parseStampTemplateFile(await file.text(), newStampTemplateId(), lang);
    if ('error' in r) return error(r.error);
    const merged = importStampFieldsAction(editor.store, r.fields);
    if ('error' in merged) return error(merged.error);
    ed.reset(mapStampFieldRefs(r.template, (k) => (isCustomFieldKey(k) ? customFieldKey(merged.idMap[customFieldId(k)] ?? customFieldId(k)) : k)));
    setMsg({ level: 'ok', text: merged.added.length > 0 ? t('carimbo_fields_added', { names: merged.added.join(', ') }) : t('prn29_imported') });
  };
  /** Logotipo do escritório: vale para todos os selos; se este ainda não tem lugar para ele, entra na célula marcada. */
  const pickLogo = async (file: File | undefined): Promise<void> => {
    if (!file) return;
    try {
      const src = await readImageFile(file);
      const issue = stampImageIssue(src, lang);
      if (issue) return error(issue);
      editor.store.exec({ type: 'setTitleData', data: { ...(editor.store.project.titleData ?? {}), logo: src } }, t('selo_undo_data'));
      const has = tpl.elements.some((e) => e.kind === 'logo' || (e.kind === 'grid' && e.cells.some((c) => c.special === 'logo')));
      if (!has && grid && range) ed.patchGrid(fillCell(grid, range.r0, range.c0, { special: 'logo' }));
      else if (!has) error(t('se31_no_cell'));
    } catch {
      error(t('prn29_err_image'));
    }
  };
  return { editKept, keep, save, removeStored, exportFile, importFile, pickLogo };
}
