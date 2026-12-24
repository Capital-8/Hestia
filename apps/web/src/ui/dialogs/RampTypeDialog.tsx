import { useState, type ReactElement } from 'react';
import {
  DEFAULT_RAMP_NORM_ACESSIVEL,
  DEFAULT_RAMP_NORM_PADRAO,
  rampTypeUsage,
  type Id,
  type RampNormProfile,
  type RampNormRow,
  type RampType,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useI18n, dictOf } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { duplicateRampType, rampTypeDeleteBlock, rampTypeError, tryDeleteRampType } from '../../editor/rampTypeActions.ts';
import { NumField, TextField } from '../fields.tsx';
import { Aviso, Botao, Dica, Lista } from '../kit/index.ts';
import { Icon } from '../Icon.tsx';
import { CamposNegativa } from './CamposNegativa.tsx';
import { ExcecaoNegativaDoElemento } from './ExcecaoNegativa.tsx';
import { FamilyCheck, FamilyRow, FamilySection, FamilyTypeDialog } from './familia/index.ts';
import { FAMILY } from '../typeFamilies.ts';
import { RampSectionPreview } from './RampSectionPreview.tsx';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';

const PROFILES: ReadonlyArray<RampNormProfile> = ['custom', 'padrao', 'acessivel'];

const fill = (s: string, params: Record<string, string>): string => s.replace(/\{(\w+)\}/g, (_, k: string) => params[k] ?? '');

/**
 * Editor de tipo de rampa: identificação, dimensões, material e a tabela de norma editável (que nasce "a conferir" e
 * só perde o selo quando a caixa "Norma conferida" é marcada). A validação fica em `rampTypeError`/`rampTypeIssue`.
 *
 * O modal usa a janela inteira como o do tipo de escada (`size="wide"`: `.rtt-grid` em duas colunas e a tabela de norma
 * abaixo, com a prévia fixa no topo da coluna direita; em tela estreita vira uma coluna). Antes era uma coluna só e o
 * final ("Norma") ficava cortado.
 */
export function RampTypeDialog({ typeId, elementoId }: { typeId: string; elementoId?: Id | null }): ReactElement | null {
  const p = useProject();
  const t = dictOf(useI18n((s) => s.lang));
  const profileLabel = (k: RampNormProfile): string =>
    k === 'custom' ? t.dlt_ramp_profile_custom : k === 'acessivel' ? t.dlt_ramp_profile_accessible : t.dlt_ramp_profile_standard;
  const src = p.rampTypes[typeId];
  const [draft, setDraft] = useState<RampType | null>(src ? structuredClone(src) : null);
  const [current, setCurrent] = useState(typeId);
  if (current !== typeId) {
    setCurrent(typeId);
    setDraft(p.rampTypes[typeId] ? structuredClone(p.rampTypes[typeId]!) : null);
  }
  if (!draft) return null;
  const usage = rampTypeUsage(p, draft.id);
  const error = rampTypeError(draft);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const set = (patch: Partial<RampType>): void => setDraft({ ...draft, ...patch });
  /** Grava como o OK, mas o diálogo segue aberto com o rascunho. */
  const apply = (): void => {
    if (error) return;
    editor.store.exec({ type: 'upsertRampType', rampType: draft }, 'undo_edit_ramp_type');
  };
  const ok = (): void => {
    if (error) return;
    editor.store.exec({ type: 'upsertRampType', rampType: draft }, 'undo_edit_ramp_type');
    close();
  };
  const duplicate = (): void => {
    const id = duplicateRampType(editor.store, draft.id);
    if (id) useUi.setState({ dialogArg: id });
  };
  const del = (): void => {
    const r = tryDeleteRampType(editor.store, draft.id);
    if (!r.ok) {
      useUi.setState({ status: { key: 'dlt_err_delete_with_reason', args: { error: r.error } } });
      return;
    }
    const ui = useUi.getState();
    if (ui.options.ramp?.typeId === draft.id) {
      useUi.setState({ options: { ...ui.options, ramp: { ...ui.options.ramp, typeId: Object.keys(editor.project.rampTypes)[0] } } });
    }
    close();
  };
  const blocked = rampTypeDeleteBlock(p, draft.id);
  const setRow = (i: number, patch: Partial<RampNormRow>): void =>
    set({ normProfile: 'custom', normTable: draft.normTable.map((row, k) => (k === i ? { ...row, ...patch } : row)) });
  const addRow = (): void => {
    const last = draft.normTable[draft.normTable.length - 1];
    const row: RampNormRow = last
      ? { maxSlope: last.maxSlope + 0.01, maxRise: last.maxRise, maxFlights: null }
      : { maxSlope: 0.05, maxRise: 1.5, maxFlights: null };
    set({ normProfile: 'custom', normTable: [...draft.normTable, row] });
  };
  const removeRow = (i: number): void => set({ normProfile: 'custom', normTable: draft.normTable.filter((_, k) => k !== i) });
  const setProfile = (profile: RampNormProfile): void => {
    if (profile === 'acessivel') set({ normProfile: profile, normTable: DEFAULT_RAMP_NORM_ACESSIVEL.map((row) => ({ ...row })), normChecked: true });
    else if (profile === 'padrao') set({ normProfile: profile, normTable: DEFAULT_RAMP_NORM_PADRAO.map((row) => ({ ...row })), normChecked: false });
    else set({ normProfile: profile });
  };
  return (
    <FamilyTypeDialog
      title={t.dlt_ramp_title}
      sub={fill(t[usage === 1 ? 'dlt_ramp_sub_one' : 'dlt_ramp_sub_many'], { n: String(usage) })}
      onClose={close}
      size="wide"
      family={FAMILY.stair}
      types={Object.values(p.rampTypes)}
      currentId={draft.id}
      onDuplicate={duplicate}
      name={{ id: 'rt-name', value: draft.name, onCommit: (v) => set({ name: v }) }}
      rodapeConfig={{ onDelete: del, deleteDisabled: blocked !== null, deleteTitle: blocked ?? t.stt_delete_type_tip, onApply: apply, onOk: ok, saveDisabled: error !== null, saveTitle: error ?? undefined }}
    >
      <ExcecaoNegativaDoElemento elementoId={elementoId} typeId={draft.id} />
      <PreviaConfig
        minConfig={320}
        minPrevia={300}
        proporcao={1.35}
        config={
          <>
            <FamilyRow label={t.dlt_col_code} htmlFor="rt-code"><TextField id="rt-code" value={draft.code} onCommit={(v) => set({ code: v })} /></FamilyRow>
            <FamilyRow label={t.stt_f_description} htmlFor="rt-desc"><TextField id="rt-desc" value={draft.description} onCommit={(v) => set({ description: v })} /></FamilyRow>
            <FamilyRow label={t.dlt_ramp_cost} htmlFor="rt-cost" title={t.dlt_ramp_tt_cost}><NumField id="rt-cost" value={draft.cost} decimals={2} min={0} onCommit={(v) => set({ cost: v })} /></FamilyRow>
            <FamilyRow label={t.dlt_ramp_structural_depth} htmlFor="rt-depth"><NumField id="rt-depth" value={draft.structuralDepth} quantity="smallLength" min={0.01} onCommit={(v) => set({ structuralDepth: v })} /></FamilyRow>
            <FamilyRow label={t.stt_f_landingThickness} htmlFor="rt-landth"><NumField id="rt-landth" value={draft.landingThickness} quantity="smallLength" min={0.01} onCommit={(v) => set({ landingThickness: v })} /></FamilyRow>
            <FamilyRow label={t.dlt_ramp_default_width} htmlFor="rt-width"><NumField id="rt-width" value={draft.defaultWidth} quantity="length" min={0.01} onCommit={(v) => set({ defaultWidth: v })} /></FamilyRow>
            <FamilyRow label={t.dlt_ramp_min_width} htmlFor="rt-minwidth"><NumField id="rt-minwidth" value={draft.minWidth} quantity="length" min={0.01} onCommit={(v) => set({ minWidth: v })} /></FamilyRow>
            <FamilyRow label={t.dlt_ramp_landing_min} htmlFor="rt-landsize"><NumField id="rt-landsize" value={draft.landingMinLength} quantity="length" min={0.01} onCommit={(v) => set({ landingMinLength: v })} /></FamilyRow>
            <FamilyRow label={t.stt_f_minHeadroom} htmlFor="rt-head"><NumField id="rt-head" value={draft.minHeadroom} quantity="length" min={0.01} onCommit={(v) => set({ minHeadroom: v })} /></FamilyRow>
            <FamilyRow label={t.dlt_ramp_default_slope} htmlFor="rt-slope"><NumField id="rt-slope" value={draft.defaultSlope} quantity="slope" min={0.001} onCommit={(v) => set({ defaultSlope: v })} /></FamilyRow>
            <FamilyRow label={t.stt_f_materialId} htmlFor="rt-mat">
              <Lista
                id="rt-mat"
                value={draft.materialId}
                opcoes={Object.values(p.materials).map((m) => ({ valor: m.id, rotulo: m.name }))}
                onChange={(v) => set({ materialId: v })}
              />
            </FamilyRow>
            {error && <Aviso nivel="erro">{error}</Aviso>}
          </>
        }
        previa={
          <div className="rtt-side">
            <RampSectionPreview type={draft} />
            <Dica>
              {t.dlt_ramp_help}
            </Dica>
          </div>
        }
      />
      <div className="rtt-norm">
        <FamilyRow label={t.dlt_ramp_norm_profile} htmlFor="rt-profile">
          <Lista
            id="rt-profile"
            value={draft.normProfile}
            opcoes={PROFILES.map((k) => ({ valor: k, rotulo: profileLabel(k) }))}
            onChange={(v) => setProfile(v as RampNormProfile)}
          />
        </FamilyRow>
        <FamilyCheck
          id="rt-normchecked"
          checked={draft.normChecked}
          onChange={(v) => set({ normChecked: v })}
          after={!draft.normChecked ? (
            <span className="fam-badge" role="status">
              <Icon name="soon" size={12} />
              {t.ramp_norm_unverified}
            </span>
          ) : null}
        >
          {t.ramp_norm_verified}
        </FamilyCheck>
        <table className="layers">
          <thead>
            <tr>
              <th>{t.dlt_ramp_norm_slope}</th>
              <th>{t.dlt_ramp_norm_rise}</th>
              <th>{t.dlt_ramp_norm_flights}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {draft.normTable.map((row, i) => (
              <tr key={i}>
                <td><NumField value={row.maxSlope} quantity="slope" min={0.0001} onCommit={(v) => setRow(i, { maxSlope: v })} /></td>
                <td><NumField value={row.maxRise} quantity="length" min={0.01} onCommit={(v) => setRow(i, { maxRise: v })} /></td>
                <td>
                  <NumField
                    value={row.maxFlights}
                    decimals={0}
                    min={1}
                    placeholder={t.dlt_ramp_no_limit}
                    onCommit={(v) => setRow(i, { maxFlights: Math.round(v) })}
                    onClear={() => setRow(i, { maxFlights: null })}
                  />
                </td>
                <td><Botao variante="icon" icone="close" aria-label={fill(t.dlt_a11y_remove_row, { n: String(i + 1) })} onClick={() => removeRow(i)} /></td>
              </tr>
            ))}
          </tbody>
          </table>
        <div className="rtt-actions">
          <Botao variante="small" onClick={addRow}>{t.dlt_ramp_add_row}</Botao>
          <Botao variante="small" onClick={() => removeRow(draft.normTable.length - 1)} disabled={draft.normTable.length === 0}>{t.dlt_ramp_remove_row}</Botao>
        </div>
        <Dica>{t.dlt_ramp_norm_footnote}</Dica>
      </div>
      <FamilySection id="rmp-sec-negativa" title={t.det031_neg_titulo} defaultOpen={draft.armaduraApoioSuperior !== undefined}>
        <CamposNegativa idPrefix="rmp-neg" value={draft.armaduraApoioSuperior} onChange={(v) => set({ armaduraApoioSuperior: v.saida || v.chegada ? v : undefined })} />
      </FamilySection>
    </FamilyTypeDialog>
  );
}
