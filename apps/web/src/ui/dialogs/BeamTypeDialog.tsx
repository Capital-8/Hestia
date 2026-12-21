import { useState, type ReactElement } from 'react';
import { beamTypeMap, validarArmadura, type BeamShape, type BeamType, type Id } from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { decodificarDialogoDeTipo } from '../../editor/dialogoDeTipo.ts';
import {
  beamTypeDeleteBlock,
  beamTypeError,
  beamTypeUsage,
  deleteBeamType,
  duplicateBeamType,
} from '../../editor/structuralTypeActions.ts';
import { NumField, TextField } from '../fields.tsx';
import { Aviso, Lista } from '../kit/index.ts';
import { TypePreview } from '../TypePreview.tsx';
import { FAMILY } from '../typeFamilies.ts';
import { FamilyRow, FamilyTypeDialog } from './familia/index.ts';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';
import { SecaoArmadura, comArmadura } from '../SecaoArmadura.tsx';
import { ExcecaoDoElementoDialogo } from '../SecaoArmaduraElemento.tsx';

export function BeamTypeDialog({ typeId: propTypeId, elementoId: propElementoId }: { typeId?: string; elementoId?: Id | null } = {}): ReactElement | null {
  const p = useProject();
  const { t } = useT();
  const arg = useUi((s) => s.dialogArg);
  const argInfo = decodificarDialogoDeTipo(arg);
  const typesMap = beamTypeMap(p);
  const typeId = propTypeId ?? (argInfo.typeId || (Object.keys(typesMap)[0] ?? ''));
  const elementoId = propElementoId ?? (propTypeId !== undefined ? null : argInfo.elementoId);
  const src = typesMap[typeId];

  const [draft, setDraft] = useState<BeamType | null>(src ? structuredClone(src) : null);
  const [current, setCurrent] = useState(typeId);

  if (current !== typeId) {
    setCurrent(typeId);
    setDraft(typesMap[typeId] ? structuredClone(typesMap[typeId]!) : null);
  }

  if (!draft) return null;

  const usage = beamTypeUsage(p, draft.id);
  const error = beamTypeError(draft);
  const armaduraError = validarArmadura(draft.armadura ?? [], 'armadura');
  const saveError = error ?? armaduraError[0] ?? null;
  const blocked = beamTypeDeleteBlock(p, draft.id);

  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const set = (patch: Partial<BeamType>): void => setDraft({ ...draft, ...patch });

  const apply = (): void => {
    if (saveError) return;
    editor.store.exec({ type: 'upsertBeamType', beamType: draft });
  };

  const ok = (): void => {
    if (saveError) return;
    editor.store.exec({ type: 'upsertBeamType', beamType: draft });
    close();
  };

  const duplicate = (): void => {
    const id = duplicateBeamType(editor.store, draft.id);
    if (id) useUi.setState({ dialogArg: id });
  };

  const del = (): void => {
    const r = deleteBeamType(editor.store, draft.id);
    if (!r.ok) {
      useUi.setState({ status: { key: 'dlt_err_delete_with_reason', args: { error: r.error } } });
      return;
    }
    const ui = useUi.getState();
    if (ui.options.beamTypeId === draft.id) {
      const remaining = Object.keys(beamTypeMap(editor.project))[0];
      useUi.setState({ options: { ...ui.options, beamTypeId: remaining } });
    }
    close();
  };

  return (
    <FamilyTypeDialog
      title={t('str_dlg_beam_type')}
      sub={t(usage === 1 ? 'scx_sub_beam_one' : 'scx_sub_beam_many', { n: usage, shown: usage, total: usage })}
      onClose={close}
      size="wide"
      family={FAMILY.beam}
      types={Object.values(typesMap)}
      currentId={draft.id}
      onDuplicate={duplicate}
      name={{ id: 'bt-name', value: draft.name, onCommit: (v) => set({ name: v }) }}
      rodapeConfig={{
        onDelete: del,
        deleteDisabled: blocked !== null,
        deleteTitle: blocked ?? undefined,
        onApply: apply,
        onOk: ok,
        saveDisabled: saveError !== null,
        saveTitle: saveError ?? undefined,
      }}
    >
      <ExcecaoDoElementoDialogo elementoId={elementoId} typeId={draft.id} idPrefix="bt-excecao" />
      <PreviaConfig
        minConfig={300}
        minPrevia={220}
        proporcao={3}
        config={
          <>
            <FamilyRow label={t('dlt_col_code')} htmlFor="bt-code">
              <TextField id="bt-code" value={draft.code} onCommit={(v) => set({ code: v })} />
            </FamilyRow>
            <FamilyRow label={t('stt_f_description')} htmlFor="bt-desc">
              <TextField id="bt-desc" value={draft.description} onCommit={(v) => set({ description: v })} />
            </FamilyRow>
            <FamilyRow label={t('str_fld_section_shape')} htmlFor="bt-shape">
              <Lista
                id="bt-shape"
                value={draft.shape}
                opcoes={[
                  { valor: 'rect', rotulo: t('str_shape_rect') },
                  { valor: 't-section', rotulo: t('str_shape_tsection') },
                  { valor: 'i-section', rotulo: t('str_shape_isection') },
                ]}
                onChange={(v) => set({ shape: v as BeamShape })}
              />
            </FamilyRow>

            <FamilyRow label={t('str_fld_section_width')} htmlFor="bt-w">
              <NumField id="bt-w" value={draft.width} quantity="smallLength" min={0.01} onCommit={(v) => set({ width: v })} />
            </FamilyRow>
            <FamilyRow label={t('str_fld_section_depth')} htmlFor="bt-d">
              <NumField id="bt-d" value={draft.depth} quantity="smallLength" min={0.01} onCommit={(v) => set({ depth: v })} />
            </FamilyRow>

            {draft.shape !== 'rect' && (
              <>
                <FamilyRow label={t('str_fld_flange_width')} htmlFor="bt-fw">
                  <NumField
                    id="bt-fw"
                    value={draft.flangeWidth ?? draft.width}
                    quantity="smallLength"
                    min={0.01}
                    onCommit={(v) => set({ flangeWidth: v })}
                  />
                </FamilyRow>
                <FamilyRow label={t('str_fld_flange_thick')} htmlFor="bt-tf">
                  <NumField
                    id="bt-tf"
                    value={draft.flangeThickness ?? 0.01}
                    quantity="smallLength"
                    min={0.001}
                    onCommit={(v) => set({ flangeThickness: v })}
                  />
                </FamilyRow>
                <FamilyRow label={t('str_fld_web_thick')} htmlFor="bt-tw">
                  <NumField
                    id="bt-tw"
                    value={draft.webThickness ?? 0.006}
                    quantity="smallLength"
                    min={0.001}
                    onCommit={(v) => set({ webThickness: v })}
                  />
                </FamilyRow>
              </>
            )}

            <FamilyRow label={t('stt_f_materialId')} htmlFor="bt-mat">
              <Lista
                id="bt-mat"
                value={draft.materialId}
                opcoes={Object.values(p.materials).map((m) => ({ valor: m.id, rotulo: m.name }))}
                onChange={(v) => set({ materialId: v })}
              />
            </FamilyRow>
            <FamilyRow label={t('str_fld_cost_m3')} htmlFor="bt-cost">
              <NumField id="bt-cost" value={draft.cost} quantity="currency" min={0} onCommit={(v) => set({ cost: v })} />
            </FamilyRow>
            <SecaoArmadura
              tipo="beam"
              regras={draft.armadura ?? []}
              onChange={(regras) => setDraft((d) => (d ? comArmadura(d, regras) : d))}
              idPrefix="bt-arm"
              geometria={{ shape: draft.shape, widthM: draft.width, depthM: draft.depth }}
            />
            {error && <Aviso nivel="erro">{error}</Aviso>}
          </>
        }
        previa={
          <>
            <TypePreview subject={{ kind: 'beam', type: draft }} />
          </>
        }
      />
    </FamilyTypeDialog>
  );
}
