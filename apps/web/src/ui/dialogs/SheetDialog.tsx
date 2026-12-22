import { useState, type ReactElement } from 'react';
import { SHEET_ORIENTATIONS, SHEET_PAPER_MM, SHEET_SIZES, STAMP_ANCHORS, allStampTemplates, paperMmValid, sheetMargins, resolveViewportLabel, sheetOf, type Sheet, type SheetRevision, type ProjectTitleKey, type SheetViewLabelConfig, type TitleBlock } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { nextRevisionTag } from '../../editor/sheetNumbering.ts';
import { changeSheetAction } from '../../editor/sheetActions.ts';
import { useUi } from '../../editor/state.ts';
import { stampTemplateLabel } from '../../editor/stampNames.ts';
import { fmtDate, t as translate, useT, type Dict, type Lang } from '../../editor/i18n.ts';
import { Alternar, Aviso, Botao, CampoNumero, CampoTexto, LinhaCampo, Lista, Rodape, Secao, Vazio } from '../kit/index.ts';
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
    const sheetPt = pt as Partial<Pick<Sheet, 'size' | 'orientation' | 'margin' | 'margins' | 'paperMm' | 'stamp'>>;
    const folha = 'size' in sheetPt || 'orientation' in sheetPt || 'margin' in sheetPt || 'margins' in sheetPt || 'paperMm' in sheetPt;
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
  const margins = sheetMargins(s);
  /** Dado do projeto que a prancha herda quando o campo está vazio. */
  const herdado = (k: ProjectTitleKey): string | undefined => p.titleData?.[k];
  const revs = s.revisions ?? [];
  const setRevs = (revisions: SheetRevision[]): void => patch({ revisions });
  const editRev = (i: number, pt: Partial<SheetRevision>): void => setRevs(revs.map((r, k) => (k === i ? { ...r, ...pt } : r)));
  const removeRev = (i: number): void => setRevs(revs.filter((_, k) => k !== i));
  const addRev = (): void => setRevs([...revs, { tag: nextRevisionTag(revs), date: fmtDate(lang), description: '' }]);
  const vl = resolveViewportLabel({}, s, p);
  const setViewLabel = (pt: Partial<SheetViewLabelConfig>): void => patch({
    viewLabel: {
      scalePosition: pt.scalePosition ?? vl.scalePosition,
      nameSizeMm: pt.nameSizeMm ?? vl.nameSizeMm,
      scaleSizeMm: pt.scaleSizeMm ?? vl.scaleSizeMm,
      numberSizeMm: pt.numberSizeMm ?? vl.numberSizeMm,
      showNumber: pt.showNumber ?? vl.showNumber,
      showScale: pt.showScale ?? vl.showScale,
      rule: pt.rule ?? vl.rule,
    },
  });
  return (
    <Dialog title={t('dlc_sheet_props')} sub={`${s.number} · ${s.name}`} onClose={close} size="mid" footer={<Rodape onFechar={close} />}>
      <Secao titulo={t('dlc_sheet_group')} recolhivel estadoId="prancha.propriedades">
        <LinhaCampo rotulo={t('col_number')} id="sh-number">
          <CampoTexto id="sh-number" value={s.number} onCommit={(v) => patch({ number: v || s.number })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('col_name')} id="sh-name">
          <CampoTexto id="sh-name" value={s.name} onCommit={(v) => patch({ name: v || s.name })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_discipline')} id="sh-disc">
          <CampoTexto id="sh-disc" value={s.discipline ?? ''} placeholder={t('dlc_ph_discipline')} onCommit={(v) => patch({ discipline: v || undefined })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_sheet_size')} id="sh-size">
          <Lista
            id="sh-size"
            value={s.paperMm ? 'custom' : s.size}
            opcoes={[...SHEET_SIZES.map((k) => ({ valor: k as string, rotulo: k as string })), { valor: 'custom', rotulo: t('prn29_paper_custom') }]}
            onChange={(v) => (v === 'custom' ? patch({ paperMm: { ...SHEET_PAPER_MM[s.size] } }) : patch({ size: v as Sheet['size'], paperMm: undefined }))}
          />
        </LinhaCampo>
        {s.paperMm ? (
          <>
            <LinhaCampo rotulo={t('prn29_paper_width')} id="sh-pw">
              <CampoNumero id="sh-pw" value={s.paperMm.w} decimals={0} unit="mm" min={50} max={5000} onCommit={(v) => patch({ paperMm: { w: v, h: s.paperMm!.h } })} /> {/* units-ok: papel em mm */}
            </LinhaCampo>
            <LinhaCampo rotulo={t('prn29_paper_height')} id="sh-ph">
              <CampoNumero id="sh-ph" value={s.paperMm.h} decimals={0} unit="mm" min={50} max={5000} onCommit={(v) => patch({ paperMm: { w: s.paperMm!.w, h: v } })} /> {/* units-ok: papel em mm */}
            </LinhaCampo>
            {!paperMmValid(s.paperMm) ? <Aviso nivel="aviso">{t('prn29_paper_range')}</Aviso> : null}
          </>
        ) : null}
        <LinhaCampo rotulo={t('dlc_orientation')} id="sh-orient">
          <Lista
            id="sh-orient"
            value={s.orientation}
            opcoes={SHEET_ORIENTATIONS.map((k) => ({ valor: k, rotulo: orientationLabel(k, lang) }))}
            onChange={(v) => patch({ orientation: v as Sheet['orientation'] })}
          />
        </LinhaCampo>
        {([['left', 'selo_margin_left'], ['right', 'selo_margin_right'], ['top', 'selo_margin_top'], ['bottom', 'selo_margin_bottom']] as const).map(([side, rotulo]) => (
          <LinhaCampo key={side} rotulo={t(rotulo)} id={`sh-margin-${side}`}>
            <CampoNumero id={`sh-margin-${side}`} value={margins[side]} decimals={0} unit="mm" min={0} max={200} onCommit={(v) => patch({ margins: { ...margins, [side]: v } })} /> {/* units-ok: margem em mm de papel */}
          </LinhaCampo>
        ))}
      </Secao>
      <Secao titulo={t('dlc_view_label')} recolhivel estadoId="prancha.rotulo">
        <LinhaCampo rotulo={t('dlc_view_label_scale_pos')} id="vl-scale-pos">
          <Lista
            id="vl-scale-pos"
            value={vl.scalePosition}
            opcoes={[
              { valor: 'below', rotulo: t('dlc_view_label_below') },
              { valor: 'beside', rotulo: t('dlc_view_label_beside') },
            ]}
            onChange={(v) => setViewLabel({ scalePosition: v as SheetViewLabelConfig['scalePosition'] })}
          />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_view_label_name_size')} id="vl-name-size">
          <CampoNumero id="vl-name-size" value={vl.nameSizeMm} decimals={2} unit="mm" min={0.5} max={50} onCommit={(v) => setViewLabel({ nameSizeMm: v })} /> {/* units-ok: tamanho do texto do rótulo da vista em mm de papel */}
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_view_label_scale_size')} id="vl-scale-size">
          <CampoNumero id="vl-scale-size" value={vl.scaleSizeMm} decimals={2} unit="mm" min={0.5} max={50} onCommit={(v) => setViewLabel({ scaleSizeMm: v })} /> {/* units-ok: tamanho do texto do rótulo da vista em mm de papel */}
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_view_label_number_size')} id="vl-number-size">
          <CampoNumero id="vl-number-size" value={vl.numberSizeMm} decimals={2} unit="mm" min={0.5} max={50} onCommit={(v) => setViewLabel({ numberSizeMm: v })} /> {/* units-ok: tamanho do texto do rótulo da vista em mm de papel */}
        </LinhaCampo>
        <div className="km-row">
          <Alternar id="vl-show-number" checked={vl.showNumber} onChange={(v) => setViewLabel({ showNumber: v })}>
            {t('dlc_view_label_show_number')}
          </Alternar>
        </div>
        <div className="km-row">
          <Alternar id="vl-show-scale" checked={vl.showScale} onChange={(v) => setViewLabel({ showScale: v })}>
            {t('dlc_view_label_show_scale')}
          </Alternar>
        </div>
        <div className="km-row">
          <Alternar id="vl-rule" checked={vl.rule} onChange={(v) => setViewLabel({ rule: v })}>
            {t('dlc_view_label_rule')}
          </Alternar>
        </div>
      </Secao>
      <Secao titulo={t('dlc_title_block')} recolhivel estadoId="prancha.carimbo">
        <LinhaCampo rotulo={t('prn29_stamp')} id="tb-model">
          <Lista
            id="tb-model"
            value={s.stamp?.templateId ?? 'builtin:classic'}
            opcoes={allStampTemplates(p).map((x) => ({ valor: x.id, rotulo: stampTemplateLabel(x, lang) }))}
            onChange={(v) => patch({ stamp: { templateId: v, ...(s.stamp?.anchor ? { anchor: s.stamp.anchor } : {}) } })}
          />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prn29_stamp_position')} id="tb-anchor">
          <Lista
            id="tb-anchor"
            value={s.stamp?.anchor ?? 'bottom-right'}
            opcoes={STAMP_ANCHORS.map((a) => ({ valor: a, rotulo: t(`prn29_anchor_${a}` as const) }))}
            onChange={(v) => patch({ stamp: { templateId: s.stamp?.templateId ?? 'builtin:classic', anchor: v as NonNullable<Sheet['stamp']>['anchor'] } })}
          />
        </LinhaCampo>
        <div className="km-row">
          <Botao variante="small" onClick={() => useUi.setState({ dialog: 'stampEditor', dialogArg: s.stamp?.templateId ?? 'builtin:classic' })}>{t('prn29_edit_stamp')}</Botao>
          <Botao variante="small" onClick={() => useUi.setState({ dialog: 'sheetTemplates', dialogArg: s.id })}>{t('prn29_swap_template')}</Botao>
          <Botao variante="small" onClick={() => useUi.setState({ dialog: 'sheetLayout', dialogArg: s.id })}>{t('prn29_layout_free')}</Botao>
        </div>
        <div className="km-row">
          <Botao variante="small" onClick={() => useUi.setState({ dialog: 'titleData', dialogArg: null })}>{t('selo_data_open')}</Botao>
        </div>
        <Aviso>{t('selo_override_hint')}</Aviso>
        <LinhaCampo rotulo={t('dlc_project')} id="tb-project">
          <CampoTexto id="tb-project" placeholder={herdado('project')} value={s.titleBlock.project} onCommit={(v) => tb({ project: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prevp_f_preventive_title')} id="tb-prev-title">
          <CampoTexto id="tb-prev-title" value={s.titleBlock.preventiveTitle ?? s.titleBlock.project} onCommit={(v) => tb({ preventiveTitle: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_client')} id="tb-client">
          <CampoTexto id="tb-client" placeholder={herdado('client')} value={s.titleBlock.client} onCommit={(v) => tb({ client: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_author')} id="tb-author">
          <CampoTexto id="tb-author" placeholder={herdado('author')} value={s.titleBlock.author} onCommit={(v) => tb({ author: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_date')} id="tb-date">
          <CampoTexto id="tb-date" value={s.titleBlock.date} onCommit={(v) => tb({ date: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_revision')} id="tb-rev">
          <CampoTexto id="tb-rev" value={s.titleBlock.revision} onCommit={(v) => tb({ revision: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prn29_f_address')} id="tb-address">
          <CampoTexto id="tb-address" placeholder={herdado('address')} value={s.titleBlock.address ?? ''} onCommit={(v) => tb({ address: v || undefined })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prn29_f_responsible')} id="tb-resp">
          <CampoTexto id="tb-resp" placeholder={herdado('responsible')} value={s.titleBlock.responsible ?? ''} onCommit={(v) => tb({ responsible: v || undefined })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prevp_f_responsible_reg')} id="tb-resp-reg">
          <CampoTexto id="tb-resp-reg" placeholder={herdado('responsibleRegistration')} value={s.titleBlock.responsibleRegistration ?? ''} onCommit={(v) => tb({ responsibleRegistration: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prevp_f_responsible2')} id="tb-resp2">
          <CampoTexto id="tb-resp2" placeholder={herdado('responsible2')} value={s.titleBlock.responsible2 ?? ''} onCommit={(v) => tb({ responsible2: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prevp_f_responsible2_reg')} id="tb-resp2-reg">
          <CampoTexto id="tb-resp2-reg" placeholder={herdado('responsible2Registration')} value={s.titleBlock.responsible2Registration ?? ''} onCommit={(v) => tb({ responsible2Registration: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('selo_f_office')} id="tb-office">
          <CampoTexto id="tb-office" placeholder={herdado('officeName')} value={s.titleBlock.officeName ?? ''} onCommit={(v) => tb({ officeName: v || undefined })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('selo_f_office_contact')} id="tb-office-contact">
          <CampoTexto id="tb-office-contact" placeholder={herdado('officeContact')} value={s.titleBlock.officeContact ?? ''} onCommit={(v) => tb({ officeContact: v || undefined })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('selo_f_built_area')} id="tb-built-area">
          <CampoTexto id="tb-built-area" placeholder={herdado('builtArea')} value={s.titleBlock.builtArea ?? ''} onCommit={(v) => tb({ builtArea: v || undefined })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prn29_f_status')} id="tb-status">
          <CampoTexto id="tb-status" placeholder={herdado('status')} value={s.titleBlock.status ?? ''} onCommit={(v) => tb({ status: v || undefined })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prevp_f_analysis_status')} id="tb-analysis-status">
          <CampoTexto id="tb-analysis-status" value={s.titleBlock.analysisStatus ?? s.titleBlock.status ?? ''} onCommit={(v) => tb({ analysisStatus: v })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('prn29_f_free')} id="tb-free">
          <CampoTexto id="tb-free" value={s.titleBlock.free ?? ''} onCommit={(v) => tb({ free: v || undefined })} />
        </LinhaCampo>
        <LinhaCampo rotulo={t('dlc_scale_text')} id="tb-scale">
          <CampoTexto id="tb-scale" value={s.titleBlock.scaleNote ?? ''} placeholder={t('dlc_ph_scale_note')} onCommit={(v) => tb({ scaleNote: v || undefined })} />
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
                  <td><CampoTexto id={`rev-tag-${i}`} value={r.tag} onCommit={(v) => editRev(i, { tag: v || r.tag })} /></td>
                  <td><CampoTexto id={`rev-date-${i}`} value={r.date} onCommit={(v) => editRev(i, { date: v })} /></td>
                  <td><CampoTexto id={`rev-desc-${i}`} value={r.description} onCommit={(v) => editRev(i, { description: v })} /></td>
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
