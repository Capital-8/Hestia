import { useState, type ReactElement } from 'react';
import { formatQuantity, roofTypeThickness, type Layer, type RoofType } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { duplicateRoofType, roofTypeDeleteBlock, roofTypeError, roofTypeUsage, tryDeleteRoofType } from '../../editor/roofTypeActions.ts';
import { NumField, TextField } from '../fields.tsx';
import { FamilyRow, FamilyTypeDialog } from './familia/index.ts';
import { FAMILY } from '../typeFamilies.ts';
import { RoofSectionPreview } from './RoofSectionPreview.tsx';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';
import { TabelaCamadas } from '../camadas/TabelaCamadas.tsx';
import { MaterialsDialog } from './MaterialsDialog.tsx';
import { useUnits } from '../useUnits.ts';
import { useT } from '../../editor/i18n.ts';

/** Editor de tipo de telhado: camadas do topo para baixo (mesmo editor de camadas da laje; espessura vertical). */
export function RoofTypeDialog({ typeId }: { typeId: string }): ReactElement | null {
  const units = useUnits();
  const { t } = useT();
  const p = useProject();
  const src = p.roofTypes[typeId];
  const [draft, setDraft] = useState<RoofType | null>(src ? structuredClone(src) : null);
  const [current, setCurrent] = useState(typeId);
  const [pick, setPick] = useState<number | null>(null);
  if (current !== typeId) {
    setCurrent(typeId);
    setPick(null);
    setDraft(p.roofTypes[typeId] ? structuredClone(p.roofTypes[typeId]!) : null);
  }
  if (!draft) return null;
  const usage = roofTypeUsage(p, draft.id);
  const error = roofTypeError(draft);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const setLayer = (i: number, patch: Partial<Layer>): void => setDraft({ ...draft, layers: draft.layers.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  /** Grava como o OK, mas o diálogo segue aberto com o rascunho. */
  const apply = (): void => {
    if (error) return;
    editor.store.exec({ type: 'upsertRoofType', roofType: draft }, 'undo_edit_roof_type');
  };
  const ok = (): void => {
    if (error) return;
    editor.store.exec({ type: 'upsertRoofType', roofType: draft }, 'undo_edit_roof_type');
    close();
  };
  const duplicate = (): void => {
    const id = duplicateRoofType(editor.store, draft.id);
    if (id) useUi.setState({ dialogArg: id });
  };
  const del = (): void => {
    const r = tryDeleteRoofType(editor.store, draft.id);
    if (!r.ok) {
      useUi.setState({ status: { key: 'dlt_err_delete_with_reason', args: { error: r.error } } });
      return;
    }
    const ui = useUi.getState();
    if (ui.options.roofTypeId === draft.id) useUi.setState({ options: { ...ui.options, roofTypeId: Object.keys(editor.project.roofTypes)[0] ?? ui.options.roofTypeId } });
    close();
  };
  const blocked = roofTypeDeleteBlock(p, draft.id);
  const picked = pick !== null ? draft.layers[pick] : undefined;
  return (
    <>
      <FamilyTypeDialog
        title={t('dlt_roof_title')}
        sub={t(usage === 1 ? 'dlt_roof_sub_one' : 'dlt_roof_sub_many', { n: usage })}
        onClose={close}
        size="mid"
        family={FAMILY.roof}
        types={Object.values(p.roofTypes)}
        currentId={draft.id}
        onDuplicate={duplicate}
        name={{ id: 'rt-name', value: draft.name, onCommit: (v) => setDraft({ ...draft, name: v }) }}
        footer={{ onDelete: del, deleteDisabled: blocked !== null, deleteTitle: blocked ?? t('dlt_tt_delete_type'), onApply: apply, onOk: ok, saveDisabled: error !== null, saveTitle: error ?? undefined }}
      >
        <PreviaConfig
          minConfig={440}
          minPrevia={200}
          proporcao={1.7}
          config={
            <>
              <TabelaCamadas key={draft.id} tipo="roof" layers={draft.layers} materials={p.materials} onChange={(layers) => setDraft({ ...draft, layers })} onPickMaterial={setPick} idPrefix="rt-layer" faceTopo={t('dlt_roof_top')} faceFundo={t('dlt_col_face')} rotuloAdicionar={t('dlt_add_layer')}>
                <div className="total"><span>{t('dlt_total_thickness')}</span><strong>{formatQuantity(units, 'smallLength', roofTypeThickness(draft))}</strong></div>
              </TabelaCamadas>
              {error && <p className="hint" role="alert" style={{ color: 'var(--danger, #b42318)', marginTop: 8 }}>{error}</p>}
            </>
          }
          previa={
            <>
              <RoofSectionPreview type={draft} materials={p.materials} />
              <p className="hint" style={{ padding: '8px 2px' }}>{t('dlt_roof_help')}</p>
            </>
          }
        />
        <FamilyRow label={t('dlt_col_code')} htmlFor="rt-code"><TextField id="rt-code" value={draft.code} onCommit={(v) => setDraft({ ...draft, code: v })} /></FamilyRow>
        <FamilyRow label={t('stt_f_description')} htmlFor="rt-desc"><TextField id="rt-desc" value={draft.description} onCommit={(v) => setDraft({ ...draft, description: v })} /></FamilyRow>
        <FamilyRow label={t('dlt_cost_per_area')} htmlFor="rt-cost" title={t('dlt_tt_cost_per_area')}><NumField id="rt-cost" value={draft.cost} quantity="currency" min={0} onCommit={(v) => setDraft({ ...draft, cost: v })} /></FamilyRow>
      </FamilyTypeDialog>
      {pick !== null && picked && (
        <MaterialsDialog
          pickFor={picked.materialId}
          onPick={(id) => {
            setLayer(pick, { materialId: id });
            setPick(null);
          }}
          onClose={() => setPick(null)}
        />
      )}
    </>
  );
}
