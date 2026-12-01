import { useState, type ReactElement } from 'react';
import { formatQuantity, type Layer, type SlabType, slabTypeThickness, temPrioridadeEmpatada } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { duplicateSlabType, slabTypeDeleteBlock, slabTypeError, slabTypeUsage, tryDeleteSlabType } from '../../editor/slabTypeActions.ts';
import { NumField, TextField } from '../fields.tsx';
import { coreHint } from './coreHint.ts';
import { FamilyRow, FamilyTypeDialog } from './familia/index.ts';
import { FAMILY } from '../typeFamilies.ts';
import { SlabSectionPreview } from './SlabSectionPreview.tsx';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';
import { TabelaCamadas } from '../camadas/TabelaCamadas.tsx';
import { MaterialsDialog } from './MaterialsDialog.tsx';
import { useUnits } from '../useUnits.ts';
import { useT } from '../../editor/i18n.ts';

/** Editor de tipo de laje: camadas do topo para baixo (editor de camadas adaptado do tipo de piso). */
export function SlabTypeDialog({ typeId }: { typeId: string }): ReactElement | null {
  const units = useUnits();
  const { t } = useT();
  const p = useProject();
  const src = p.slabTypes[typeId];
  const [draft, setDraft] = useState<SlabType | null>(src ? structuredClone(src) : null);
  const [current, setCurrent] = useState(typeId);
  const [pick, setPick] = useState<number | null>(null);
  if (current !== typeId) {
    setCurrent(typeId);
    setPick(null);
    setDraft(p.slabTypes[typeId] ? structuredClone(p.slabTypes[typeId]!) : null);
  }
  if (!draft) return null;
  const usage = slabTypeUsage(p, draft.id);
  const error = slabTypeError(draft);
  const nucleo = coreHint(draft, units);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const setLayer = (i: number, patch: Partial<Layer>): void => setDraft({ ...draft, layers: draft.layers.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  /** Grava como o OK, mas o diálogo segue aberto com o rascunho. */
  const apply = (): void => {
    if (error) return;
    editor.store.exec({ type: 'upsertSlabType', slabType: draft }, 'undo_edit_slab_type');
  };
  const ok = (): void => {
    if (error) return;
    editor.store.exec({ type: 'upsertSlabType', slabType: draft }, 'undo_edit_slab_type');
    close();
  };
  const duplicate = (): void => {
    const id = duplicateSlabType(editor.store, draft.id);
    if (id) useUi.setState({ dialogArg: id });
  };
  const del = (): void => {
    const r = tryDeleteSlabType(editor.store, draft.id);
    if (!r.ok) {
      useUi.setState({ status: { key: 'dlt_err_delete_with_reason', args: { error: r.error } } });
      return;
    }
    const ui = useUi.getState();
    if (ui.options.slabTypeId === draft.id) useUi.setState({ options: { ...ui.options, slabTypeId: Object.keys(editor.project.slabTypes)[0] ?? ui.options.slabTypeId } });
    close();
  };
  const blocked = slabTypeDeleteBlock(p, draft.id);
  const picked = pick !== null ? draft.layers[pick] : undefined;
  return (
    <>
      <FamilyTypeDialog
        title={t('dlt_slab_title')}
        sub={t(usage === 1 ? 'dlt_slab_sub_one' : 'dlt_slab_sub_many', { n: usage })}
        onClose={close}
        size="mid"
        family={FAMILY.slab}
        types={Object.values(p.slabTypes)}
        currentId={draft.id}
        onDuplicate={duplicate}
        name={{ id: 'lt-name', value: draft.name, onCommit: (v) => setDraft({ ...draft, name: v }) }}
        footer={{ onDelete: del, deleteDisabled: blocked !== null, deleteTitle: blocked ?? t('dlt_tt_delete_type'), onApply: apply, onOk: ok, saveDisabled: error !== null, saveTitle: error ?? undefined }}
      >
        <PreviaConfig
          minConfig={440}
          minPrevia={200}
          proporcao={1.7}
          config={
            <>
              <TabelaCamadas key={draft.id} tipo="slab" layers={draft.layers} materials={p.materials} onChange={(layers) => setDraft({ ...draft, layers })} onPickMaterial={setPick} idPrefix="lt-layer" faceTopo={t('dlt_slab_top')} faceFundo={t('dlt_col_face')} rotuloAdicionar={t('dlt_add_layer')}>
                <div className="total"><span>{t('dlt_total_thickness')}</span><strong>{formatQuantity(units, 'smallLength', slabTypeThickness(draft))}</strong></div>
                <p className="hint">{nucleo.text}</p>
                {temPrioridadeEmpatada(draft.layers) && <p className="hint">{t('dlt_layers_tied_priority')}</p>}
              </TabelaCamadas>
              {error && <p className="hint" role="alert" style={{ color: 'var(--danger, #b42318)', marginTop: 8 }}>{error}</p>}
            </>
          }
          previa={
            <>
              <SlabSectionPreview type={draft} materials={p.materials} />
              <p className="hint" style={{ padding: '8px 2px' }}>{t('dlt_slab_help')}</p>
            </>
          }
        />
        <FamilyRow label={t('dlt_col_code')} htmlFor="lt-code"><TextField id="lt-code" value={draft.code} onCommit={(v) => setDraft({ ...draft, code: v })} /></FamilyRow>
        <FamilyRow label={t('stt_f_description')} htmlFor="lt-desc"><TextField id="lt-desc" value={draft.description} onCommit={(v) => setDraft({ ...draft, description: v })} /></FamilyRow>
        <FamilyRow label={t('dlt_cost_per_area')} htmlFor="lt-cost" title={t('dlt_tt_cost_per_area')}><NumField id="lt-cost" value={draft.cost} quantity="currency" min={0} onCommit={(v) => setDraft({ ...draft, cost: v })} /></FamilyRow>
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
