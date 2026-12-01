import { useState, type ReactElement } from 'react';
import { SHEET_ORIENTATIONS, SHEET_SIZES, sheetOf, type Sheet, type SheetRevision, type TitleBlock } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { nextRevisionTag } from '../../editor/sheetNumbering.ts';
import { changeSheetAction } from '../../editor/sheetActions.ts';
import { useUi } from '../../editor/state.ts';
import { fmtDate, t as translate, useT, type Dict, type Lang } from '../../editor/i18n.ts';
import { NumField, TextField } from '../fields.tsx';
import { Aviso, Botao, LinhaCampo, Lista, Rodape, Secao, Vazio } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import './kitMigrados.css';

const ORIENTATION_LABEL_KEYS: Record<string, keyof Dict> = { landscape: 'dlc_orient_landscape', portrait: 'dlc_orient_portrait' };
const orientationLabel = (k: string, lang: Lang): string => {
  const key = ORIENTATION_LABEL_KEYS[k];
  return key ? translate(lang, key) : k;
};

/**
 * Propriedades da prancha (decisões 0022 e 0039): número, nome, disciplina, folha, margem, carimbo e revisões. Cada
 * campo grava ao sair; trocar o tamanho/orientação/margem reencaixa as vistas na nova área de desenho.
 */
export function SheetDialog({ sheetId }: { sheetId: string }): ReactElement | null {
  const { t, lang } = useT();
  const p = useProject();
  const s = sheetOf(p, sheetId);
  const [err, setErr] = useState('');
  if (!s) return null;
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const patch = (pt: Partial<Omit<Sheet, 'id' | 'viewports'>>): void => {
    const sheetPt = pt as Partial<Pick<Sheet, 'size' | 'orientation' | 'margin'>>;
    const folha = sheetPt.size !== undefined || sheetPt.orientation !== undefined || sheetPt.margin !== undefined;
    try {
      if (folha) {
        const err2 = changeSheetAction(editor.store, s.id, sheetPt);
        if (err2) throw new Error(err2);
      } else editor.store.exec({ type: 'updateSheet', id: s.id, patch: pt }, t('dlc_undo_edit_sheet'));
      setErr('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : t('dlc_err_change_refused'));
    }
  };
  const tb = (pt: Partial<TitleBlock>): void => patch({ titleBlock: { ...s.titleBlock, ...pt } });
  const revs = s.revisions ?? [];
  const setRevs = (revisions: SheetRevision[]): void => patch({ revisions });
  const editRev = (i: number, pt: Partial<SheetRevision>): void => setRevs(revs.map((r, k) => (k === i ? { ...r, ...pt } : r)));
  const removeRev = (i: number): void => setRevs(revs.filter((_, k) => k !== i));
  const addRev = (): void => setRevs([...revs, { tag: nextRevisionTag(revs), date: fmtDate(lang), description: '' }]);
  return (
    <Dialog title={t('dlc_sheet_props')} sub={`${s.number} · ${s.name}`} onClose={close} size="mid" footer={<Rodape onFechar={close} />}>
      <Secao titulo={t('dlc_sheet_group')} recolhivel estadoId="prancha.propriedades">
        <LinhaCampo rotulo={t('col_number')} id="sh-number">
          <TextField id="sh-number" value={s.number} onCommit={(v) => patch({ number: v || s.number })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('col_name')} id="sh-name">
          <TextField id="sh-name" value={s.name} onCommit={(v) => patch({ name: v || s.name })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_discipline')} id="sh-disc">
          <TextField id="sh-disc" value={s.discipline ?? ''} placeholder={t('dlc_ph_discipline')} onCommit={(v) => patch({ discipline: v || undefined })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_sheet_size')} id="sh-size">
          <Lista
            id="sh-size"
            value={s.size}
            opcoes={SHEET_SIZES.map((k) => ({ valor: k, rotulo: k }))}
            onChange={(v) => patch({ size: v as Sheet['size'] })}
          />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_orientation')} id="sh-orient">
          <Lista
            id="sh-orient"
            value={s.orientation}
            opcoes={SHEET_ORIENTATIONS.map((k) => ({ valor: k, rotulo: orientationLabel(k, lang) }))}
            onChange={(v) => patch({ orientation: v as Sheet['orientation'] })}
          />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_margin')} id="sh-margin">
          <NumField id="sh-margin" value={s.margin / 1000} quantity="length" min={0} onCommit={(v) => patch({ margin: v * 1000 })} />
        </LinhaCampo>
      </Secao>
      <Secao titulo={t('dlc_title_block')} recolhivel estadoId="prancha.carimbo">
        <LinhaCampo rotulo={t('dlc_project')} id="tb-project">
          <TextField id="tb-project" value={s.titleBlock.project} onCommit={(v) => tb({ project: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_client')} id="tb-client">
          <TextField id="tb-client" value={s.titleBlock.client} onCommit={(v) => tb({ client: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_author')} id="tb-author">
          <TextField id="tb-author" value={s.titleBlock.author} onCommit={(v) => tb({ author: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_date')} id="tb-date">
          <TextField id="tb-date" value={s.titleBlock.date} onCommit={(v) => tb({ date: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_revision')} id="tb-rev">
          <TextField id="tb-rev" value={s.titleBlock.revision} onCommit={(v) => tb({ revision: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_scale_text')} id="tb-scale">
          <TextField id="tb-scale" value={s.titleBlock.scaleNote ?? ''} placeholder={t('dlc_ph_scale_note')} onCommit={(v) => tb({ scaleNote: v || undefined })} />
        </LinhaCampo>
      </Secao>
      <Secao titulo={t('dlc_revisions')} recolhivel estadoId="prancha.revisoes">
        {revs.length ? (
          <table className="tbl">
            <thead>
              <tr>
                <th>{t('dlc_col_tag')}</th>
                <th>{t('dlc_date')}</th>
                <th>{t('dlc_col_description')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {revs.map((r, i) => (
                <tr key={i}>
                  <td><TextField id={`rev-tag-${i}`} value={r.tag} onCommit={(v) => editRev(i, { tag: v || r.tag })} /></td>
                  <td><TextField id={`rev-date-${i}`} value={r.date} onCommit={(v) => editRev(i, { date: v })} /></td>
                  <td><TextField id={`rev-desc-${i}`} value={r.description} onCommit={(v) => editRev(i, { description: v })} /></td>
                  <td><Botao variante="small" onClick={() => removeRev(i)} title={t('dlc_tip_revision_remove', { tag: r.tag })}>{t('dlc_btn_remove')}</Botao></td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <Vazio>{t('dlc_no_revisions')}</Vazio>
        )}
        <div className="km-row">
          <Botao variante="small" onClick={addRev}>{t('dlc_add_revision')}</Botao>
        </div>
      </Secao>
      {err ? <Aviso nivel="erro">{err}</Aviso> : null}
    </Dialog>
  );
}
