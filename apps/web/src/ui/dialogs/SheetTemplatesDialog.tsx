import { useState, type ReactElement } from 'react';
import {
  SHEET_ORIENTATIONS,
  SHEET_PAPER_MM,
  SHEET_SIZES,
  STAMP_ANCHORS,
  allSheetTemplates,
  allStampTemplates,
  isBuiltinId,
  newSheetTemplateId,
  paperMmValid,
  sheetDimsMm,
  sheetOf,
  sheetTemplateIssue,
  stampPlacement,
  type SheetTemplate,
  type StampAnchor, sheetMargins } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import {
  addSheetFromTemplateAction,
  applySheetTemplateAction,
  removeSheetTemplateAction,
  saveSheetTemplateAction,
  sheetTemplateFromSheet,
} from '../../editor/stampActions.ts';
import { sheetTemplateLabel, stampTemplateLabel } from '../../editor/stampNames.ts';
import { activateView } from '../../editor/viewTabActions.ts';
import { useUi } from '../../editor/state.ts';
import { useT } from '../../editor/i18n.ts';
import { Aviso, Botao, CampoNumero, CampoTexto, LinhaCampo, Lista, Rodape, Secao } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import './kitMigrados.css';
import './stampEditor.css';

/** Miniatura do modelo: a folha em proporção e o retângulo do carimbo na posição escolhida. */
function Thumb({ tpl, stampName }: { tpl: SheetTemplate; stampName: string }): ReactElement {
  const p = useProject();
  const stamp = allStampTemplates(p).find((s) => s.id === tpl.stampId);
  const d = sheetDimsMm(tpl);
  const box = stamp ? stampPlacement(stamp, { ...tpl, revisions: undefined, stamp: { templateId: tpl.stampId, anchor: tpl.anchor } }).box : null;
  return (
    <svg className="pr29-thumb" viewBox={`-4 -4 ${d.w + 8} ${d.h + 8}`} preserveAspectRatio="xMidYMid meet" role="img" aria-label={stampName}>
      <rect className="pr29-thumb-paper" x={0} y={0} width={d.w} height={d.h} />
      <rect className="pr29-thumb-paper" x={sheetMargins(tpl).left} y={sheetMargins(tpl).top} width={d.w - sheetMargins(tpl).left - sheetMargins(tpl).right} height={d.h - sheetMargins(tpl).top - sheetMargins(tpl).bottom} />
      {box ? <rect className="pr29-thumb-stamp" x={box.x} y={d.h - box.y - box.h} width={box.w} height={box.h} /> : null}
    </svg>
  );
}

/**
 * Modelos de prancha (0.2.9): papel (A0 a A4 ou personalizado), margens, carimbo e posição. Cria uma prancha nova a
 * partir de um modelo, troca o modelo de uma prancha existente mantendo as vistas e guarda o formato de uma prancha como
 * modelo do projeto. Os modelos embutidos não se alteram: duplique para editar.
 */
export function SheetTemplatesDialog({ sheetId }: { sheetId: string }): ReactElement {
  const { t, lang } = useT();
  const p = useProject();
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const all = allSheetTemplates(p);
  const sheet = sheetId ? sheetOf(p, sheetId) : undefined;
  const [selId, setSelId] = useState(all[0]!.id);
  const [draftEdit, setDraftEdit] = useState<SheetTemplate | null>(null);
  const [msg, setMsg] = useState<{ level: 'erro' | 'info'; text: string } | null>(null);
  const current = all.find((x) => x.id === selId) ?? all[0]!;
  const tpl = draftEdit ?? current;
  const builtin = isBuiltinId(current.id);
  const stamps = allStampTemplates(p);
  const edit = (patch: Partial<SheetTemplate>): void => setDraftEdit({ ...tpl, ...patch });
  const choose = (id: string): void => {
    setSelId(id);
    setDraftEdit(null);
    setMsg(null);
  };

  const save = (): void => {
    const issue = sheetTemplateIssue(tpl, stamps.some((s) => s.id === tpl.stampId), lang);
    if (issue) return setMsg({ level: 'erro', text: issue });
    const err = saveSheetTemplateAction(editor.store, tpl);
    setMsg(err ? { level: 'erro', text: err } : { level: 'info', text: t('prn29_saved') });
    if (!err) setDraftEdit(null);
  };
  const duplicate = (): void => {
    const copy: SheetTemplate = { ...JSON.parse(JSON.stringify(tpl)) as SheetTemplate, id: newSheetTemplateId(), name: `${sheetTemplateLabel(tpl, lang)} ${t('prn29_copy_suffix')}` };
    const err = saveSheetTemplateAction(editor.store, copy);
    if (err) return setMsg({ level: 'erro', text: err });
    choose(copy.id);
  };
  const remove = (): void => {
    const err = removeSheetTemplateAction(editor.store, current.id);
    if (err) return setMsg({ level: 'erro', text: err });
    choose(all[0]!.id);
  };
  const create = (): void => {
    const r = addSheetFromTemplateAction(editor.store, current.id);
    if ('error' in r) return setMsg({ level: 'erro', text: r.error });
    activateView({ kind: 'sheet', sheetId: r.id });
    close();
  };
  const apply = (): void => {
    if (!sheet) return;
    const err = applySheetTemplateAction(editor.store, sheet.id, current.id);
    if (err) return setMsg({ level: 'erro', text: err });
    setMsg({ level: 'info', text: t('prn29_applied') });
  };
  const fromSheet = (): void => {
    if (!sheet) return;
    const created = sheetTemplateFromSheet(sheet, `${sheet.number} ${sheet.name}`);
    const err = saveSheetTemplateAction(editor.store, created);
    if (err) return setMsg({ level: 'erro', text: err });
    choose(created.id);
  };
  const editStamp = (): void => useUi.setState({ dialog: 'stampEditor', dialogArg: tpl.stampId });

  const sizeValue = tpl.paperMm ? 'custom' : tpl.size;
  const dims = tpl.paperMm ?? SHEET_PAPER_MM[tpl.size];

  return (
    <Dialog
      id="sheet-templates"
      title={t('prn29_sheet_templates')}
      sub={sheet ? `${sheet.number} · ${sheet.name}` : undefined}
      onClose={close}
      size="XG"
      footer={
        <Rodape
          onExcluir={!builtin ? remove : undefined}
          onDuplicar={duplicate}
          esquerda={sheet ? <Botao onClick={fromSheet}>{t('prn29_template_from_sheet')}</Botao> : undefined}
          extras={
            <>
              {sheet ? <Botao onClick={apply}>{t('prn29_apply_to_sheet')}</Botao> : null}
              {!builtin ? <Botao onClick={save} disabled={draftEdit === null}>{t('prn29_save_template')}</Botao> : null}
            </>
          }
          onFechar={close}
        />
      }
    >
      <div className="pr29-tpl-grid">
        <ul className="pr29-tpl-list" aria-label={t('prn29_sheet_templates')}>
          {all.map((x) => (
            <li key={x.id}>
              <button type="button" className={`pr29-tpl-card${x.id === current.id ? ' on' : ''}`} onClick={() => choose(x.id)}>
                <b>{sheetTemplateLabel(x, lang)}</b>
                <small>{x.paperMm ? `${x.paperMm.w} × ${x.paperMm.h} mm` : x.size} · {t(x.orientation === 'landscape' ? 'dlc_orient_landscape' : 'dlc_orient_portrait')}</small>
                {x.id === current.id ? <Thumb tpl={tpl} stampName={stampTemplateLabel(stamps.find((s) => s.id === tpl.stampId) ?? { id: '', name: '' }, lang)} /> : null}
              </button>
            </li>
          ))}
        </ul>
        <div className="km-col">
          <Secao titulo={t('prn29_template')}>
            {builtin ? <Aviso>{t('prn29_builtin_note')}</Aviso> : null}
            <LinhaCampo rotulo={t('col_name')} id="st-name">
              <CampoTexto id="st-name" value={builtin ? sheetTemplateLabel(tpl, lang) : tpl.name} onCommit={(v) => edit({ name: v || tpl.name })} disabled={builtin} />
            </LinhaCampo>
            <LinhaCampo rotulo={t('dlc_sheet_size')} id="st-size">
              <Lista id="st-size" value={sizeValue} disabled={builtin} opcoes={[...SHEET_SIZES.map((k) => ({ valor: k as string, rotulo: k as string })), { valor: 'custom', rotulo: t('prn29_paper_custom') }]} onChange={(v) => (v === 'custom' ? edit({ paperMm: { ...SHEET_PAPER_MM[tpl.size] } }) : edit({ size: v as SheetTemplate['size'], paperMm: undefined }))} />
            </LinhaCampo>
            {tpl.paperMm ? (
              <>
                <LinhaCampo rotulo={t('prn29_paper_width')} id="st-pw">
                  <CampoNumero id="st-pw" value={dims.w} decimals={0} unit="mm" min={50} max={5000} disabled={builtin} onCommit={(v) => edit({ paperMm: { w: v, h: dims.h } })} /> {/* units-ok: papel em mm */}
                </LinhaCampo>
                <LinhaCampo rotulo={t('prn29_paper_height')} id="st-ph">
                  <CampoNumero id="st-ph" value={dims.h} decimals={0} unit="mm" min={50} max={5000} disabled={builtin} onCommit={(v) => edit({ paperMm: { w: dims.w, h: v } })} /> {/* units-ok: papel em mm */}
                </LinhaCampo>
                {!paperMmValid(dims) ? <Aviso nivel="aviso">{t('prn29_paper_range')}</Aviso> : null}
              </>
            ) : null}
            <LinhaCampo rotulo={t('dlc_orientation')} id="st-orient">
              <Lista id="st-orient" value={tpl.orientation} disabled={builtin} opcoes={SHEET_ORIENTATIONS.map((k) => ({ valor: k, rotulo: t(k === 'landscape' ? 'dlc_orient_landscape' : 'dlc_orient_portrait') }))} onChange={(v) => edit({ orientation: v as SheetTemplate['orientation'] })} />
            </LinhaCampo>
            {([['left', 'selo_margin_left'], ['right', 'selo_margin_right'], ['top', 'selo_margin_top'], ['bottom', 'selo_margin_bottom']] as const).map(([side, rotulo]) => (
              <LinhaCampo key={side} rotulo={t(rotulo)} id={`st-margin-${side}`}>
                <CampoNumero id={`st-margin-${side}`} value={sheetMargins(tpl)[side]} decimals={1} unit="mm" min={0} max={200} disabled={builtin} onCommit={(v) => edit({ margins: { ...sheetMargins(tpl), [side]: v } })} /> {/* units-ok: margem em mm de papel */}
              </LinhaCampo>
            ))}
            <LinhaCampo rotulo={t('prn29_stamp')} id="st-stamp">
              <Lista id="st-stamp" value={tpl.stampId} disabled={builtin} opcoes={stamps.map((s) => ({ valor: s.id, rotulo: stampTemplateLabel(s, lang) }))} onChange={(v) => edit({ stampId: v })} />
            </LinhaCampo>
            <LinhaCampo rotulo={t('prn29_stamp_position')} id="st-anchor">
              <Lista id="st-anchor" value={tpl.anchor ?? 'bottom-right'} disabled={builtin} opcoes={STAMP_ANCHORS.map((a) => ({ valor: a, rotulo: t(`prn29_anchor_${a}` as const) }))} onChange={(v) => edit({ anchor: v as StampAnchor })} />
            </LinhaCampo>
            <div className="km-row">
              <Botao onClick={editStamp}>{t('prn29_edit_stamp')}</Botao>
            </div>
          </Secao>
          <div className="km-row">
            <Botao variante="primary" onClick={create}>{t('prn29_new_sheet_from')}</Botao>
            {sheet ? <span className="km-faint">{t('prn29_apply_hint')}</span> : null}
          </div>
          {msg ? <Aviso nivel={msg.level}>{msg.text}</Aviso> : null}
        </div>
      </div>
    </Dialog>
  );
}
