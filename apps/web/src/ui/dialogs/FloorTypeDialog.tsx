import { useState, type ReactElement } from 'react';
import { faixaEstrutural, type FloorType, floorTypeThickness, formatQuantity, type Id, type Layer, temPrioridadeEmpatada, validarArmadura } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useUi } from '../../editor/state.ts';
import { duplicateFloorType, floorTypeDeleteBlock, floorTypeError, floorTypeUsage, tryDeleteFloorType } from '../../editor/typeActions.ts';
import { NumField, TextField } from '../fields.tsx';
import { Aviso, Dica } from '../kit/index.ts';
import { coreHint } from './coreHint.ts';
import { FamilyCheck, FamilyHint, FamilyRow, FamilyTypeDialog } from './familia/index.ts';
import { FAMILY } from '../typeFamilies.ts';
import { FloorSectionPreview } from './FloorSectionPreview.tsx';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';
import { TabelaCamadas } from '../camadas/TabelaCamadas.tsx';
import { MaterialsDialog } from './MaterialsDialog.tsx';
import { useUnits } from '../useUnits.ts';
import { useT } from '../../editor/i18n.ts';
import { SecaoArmadura, comArmadura } from '../SecaoArmadura.tsx';
import { ExcecaoDoElementoDialogo } from '../SecaoArmaduraElemento.tsx';

/** Editor de tipo de piso: camadas do topo para baixo (reusa o editor de camadas do tipo de parede). */
export function FloorTypeDialog({ typeId, elementoId }: { typeId: string; elementoId?: Id | null }): ReactElement | null {
  const units = useUnits();
  const { t } = useT();
  const p = useProject();
  const src = p.floorTypes[typeId];
  const [draft, setDraft] = useState<FloorType | null>(src ? structuredClone(src) : null);
  const [current, setCurrent] = useState(typeId);
  const [pick, setPick] = useState<number | null>(null);
  if (current !== typeId) {
    setCurrent(typeId);
    setPick(null);
    setDraft(p.floorTypes[typeId] ? structuredClone(p.floorTypes[typeId]!) : null);
  }
  if (!draft) return null;
  const usage = floorTypeUsage(p, draft.id);
  const error = floorTypeError(draft);
  const armaduraError = validarArmadura(draft.armadura ?? [], 'armadura');
  const saveDisabled = error !== null || armaduraError.length > 0;
  const saveTitle = error ?? armaduraError[0] ?? undefined;
  const nucleo = coreHint(draft, units);
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const setLayer = (i: number, patch: Partial<Layer>): void => setDraft({ ...draft, layers: draft.layers.map((l, k) => (k === i ? { ...l, ...patch } : l)) });
  /** Grava como o OK, mas o diálogo segue aberto com o rascunho. */
  const apply = (): void => {
    if (saveDisabled) return;
    editor.store.exec({ type: 'upsertFloorType', floorType: draft }, 'undo_edit_floor_type');
  };
  const ok = (): void => {
    if (saveDisabled) return;
    editor.store.exec({ type: 'upsertFloorType', floorType: draft }, 'undo_edit_floor_type');
    close();
  };
  const duplicate = (): void => {
    const id = duplicateFloorType(editor.store, draft.id);
    if (id) useUi.setState({ dialogArg: id });
  };
  const del = (): void => {
    const r = tryDeleteFloorType(editor.store, draft.id);
    if (!r.ok) {
      useUi.setState({ status: { key: 'dlt_err_delete_with_reason', args: { error: r.error } } });
      return;
    }
    const ui = useUi.getState();
    if (ui.options.floorTypeId === draft.id) useUi.setState({ options: { ...ui.options, floorTypeId: Object.keys(editor.project.floorTypes)[0] ?? ui.options.floorTypeId } });
    close();
  };
  const blocked = floorTypeDeleteBlock(p, draft.id);
  const picked = pick !== null ? draft.layers[pick] : undefined;
  return (
    <>
      <FamilyTypeDialog
        title={t('dlt_floor_title')}
        sub={t(usage === 1 ? 'dlt_floor_sub_one' : 'dlt_floor_sub_many', { n: usage })}
        onClose={close}
        size="mid"
        family={FAMILY.floor}
        types={Object.values(p.floorTypes)}
        currentId={draft.id}
        onDuplicate={duplicate}
        name={{ id: 'ft-name', value: draft.name, onCommit: (v) => setDraft({ ...draft, name: v }) }}
        rodapeConfig={{ onDelete: del, deleteDisabled: blocked !== null, deleteTitle: blocked ?? t('dlt_tt_delete_type'), onApply: apply, onOk: ok, saveDisabled, saveTitle }}
      >
        <ExcecaoDoElementoDialogo elementoId={elementoId} typeId={draft.id} idPrefix="flr-excecao" />
        <PreviaConfig
          minConfig={440}
          minPrevia={200}
          proporcao={1.7}
          config={
            <>
              <TabelaCamadas key={draft.id} tipo="floor" layers={draft.layers} materials={p.materials} onChange={(layers) => setDraft({ ...draft, layers })} onPickMaterial={setPick} idPrefix="ft-layer" faceTopo={t('dlt_floor_top')} faceFundo={t('dlt_col_face')} rotuloAdicionar={t('dlt_add_layer')}>
                <div className="total"><span>{t('dlt_total_thickness')}</span><strong>{formatQuantity(units, 'smallLength', floorTypeThickness(draft))}</strong></div>
                <Dica>{nucleo.text}</Dica>
                {temPrioridadeEmpatada(draft.layers) && <Dica>{t('dlt_layers_tied_priority')}</Dica>}
              </TabelaCamadas>
              {error && <Aviso nivel="erro">{error}</Aviso>}
            </>
          }
          previa={
            <>
              <FloorSectionPreview type={draft} materials={p.materials} />
              <Dica>{t('dlt_floor_help')}</Dica>
            </>
          }
        />
        <FamilyRow label={t('dlt_col_code')} htmlFor="ft-code"><TextField id="ft-code" value={draft.code} onCommit={(v) => setDraft({ ...draft, code: v })} /></FamilyRow>
        <FamilyRow label={t('stt_f_description')} htmlFor="ft-desc"><TextField id="ft-desc" value={draft.description} onCommit={(v) => setDraft({ ...draft, description: v })} /></FamilyRow>
        <FamilyRow label={t('dlt_cost_per_area')} htmlFor="ft-cost" title={t('dlt_tt_cost_per_area')}><NumField id="ft-cost" value={draft.cost} quantity="currency" min={0} onCommit={(v) => setDraft({ ...draft, cost: v })} /></FamilyRow>
        <FamilyCheck id="ft-estrutural" checked={draft.estrutural === true} onChange={(v) => setDraft({ ...draft, estrutural: v })}>
          {t('arm_estrutural')}
        </FamilyCheck>
        {draft.estrutural === true ? (
          <SecaoArmadura
            tipo="floor"
            regras={draft.armadura ?? []}
            onChange={(regras) => setDraft((d) => (d ? comArmadura(d, regras) : d))}
            idPrefix="flr-arm"
            geometria={{ thicknessM: faixaEstrutural(draft).espessura }}
          />
        ) : (
          <FamilyHint>{t('arm_estrutural_dica')}</FamilyHint>
        )}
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
