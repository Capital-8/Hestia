import { useState, type ReactElement } from 'react';
import {
  findPileType,
  pileTypeMap,
  validarArmadura,
  type PileArmaduraSecao,
  type PileType,
  type Id,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { decodificarDialogoDeTipo } from '../../editor/dialogoDeTipo.ts';
import {
  deletePileType,
  duplicatePileType,
  pileTypeDeleteBlock,
} from '../../editor/structuralTypeActions.ts';
import { NumField, TextField } from '../fields.tsx';
import { Aviso, Lista, Segmentado } from '../kit/index.ts';
import { SecaoArmadura, comArmadura } from '../SecaoArmadura.tsx';
import { ExcecaoDoElementoDialogo } from '../SecaoArmaduraElemento.tsx';
import { FAMILY } from '../typeFamilies.ts';
import { FamilyRow, FamilyTypeDialog } from './familia/index.ts';

export function PileTypeDialog({ typeId: propTypeId, elementoId: propElementoId }: { typeId?: string; elementoId?: Id | null } = {}): ReactElement | null {
  const p = useProject();
  const { t } = useT();
  const arg = useUi((s) => s.dialogArg);
  const argInfo = decodificarDialogoDeTipo(arg);
  const typesMap = pileTypeMap(p);
  const typeId = propTypeId ?? (argInfo.typeId || (Object.keys(typesMap)[0] ?? ''));
  const elementoId = propElementoId ?? (propTypeId !== undefined ? null : argInfo.elementoId);
  const src = typesMap[typeId];
  const [draft, setDraft] = useState<PileType | null>(src ? structuredClone(src) : null);
  const [current, setCurrent] = useState(typeId);

  if (current !== typeId) {
    setCurrent(typeId);
    const next = typesMap[typeId] ?? (typeId ? findPileType(p, typeId) : undefined);
    setDraft(next ? structuredClone(next) : null);
  }
  if (!draft) return null;

  const set = (patch: Partial<PileType>): void => setDraft({ ...draft, ...patch });
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const usage = Object.values(p.elements).filter((e) => e.kind === 'pile' && e.typeId === draft.id).length;
  const nameError = draft.name.trim() ? null : t('eds_msg_type_needs_name');
  const radiusError = draft.radiusM > 0 ? null : t('str_msg_pile_invalid');
  const armaduraError = validarArmadura(draft.armadura ?? [], 'armadura')[0] ?? null;
  const saveError = nameError ?? radiusError ?? armaduraError ?? null;
  const blocked = pileTypeDeleteBlock(p, draft.id);
  const niveis = p.levels.map((l) => ({ id: l.id, name: l.name, elevation: l.elevation }));

  const apply = (): void => {
    if (saveError) return;
    editor.store.exec({ type: 'upsertPileType', pileType: draft });
  };
  const ok = (): void => {
    if (saveError) return;
    apply();
    close();
  };
  const duplicate = (): void => {
    const id = duplicatePileType(editor.store, draft.id);
    if (id) useUi.setState({ dialogArg: id });
  };
  const del = (): void => {
    const r = deletePileType(editor.store, draft.id);
    if (!r.ok) {
      useUi.setState({ status: { key: 'dlt_err_delete_with_reason', args: { error: r.error } } });
      return;
    }
    const ui = useUi.getState();
    if (ui.options.pileTypeId === draft.id) {
      const remaining = Object.keys(pileTypeMap(editor.project))[0];
      useUi.setState({ options: { ...ui.options, pileTypeId: remaining } });
    }
    close();
  };

  const geometria = {
    shape: 'round' as const,
    widthM: draft.radiusM * 2,
    depthM: draft.radiusM * 2,
    ...(draft.secaoArmadura ? { secaoArmadura: draft.secaoArmadura } : {}),
  };
  const materialOptions = Object.values(p.materials).map((m) => ({ valor: m.id, rotulo: m.name }));
  const materiais = materialOptions.some((o) => o.valor === draft.materialId)
    ? materialOptions
    : [...materialOptions, { valor: draft.materialId, rotulo: draft.materialId }];

  return (
    <FamilyTypeDialog
      title={t('str_dlg_pile_type')}
      sub={t(usage === 1 ? 'str_sel_pile_one' : 'str_sel_pile_many')}
      onClose={close}
      size="wide"
      family={FAMILY.pile}
      types={Object.values(typesMap)}
      currentId={draft.id}
      onDuplicate={duplicate}
      name={{ id: 'pt-name', value: draft.name, onCommit: (v) => set({ name: v }) }}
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
      <ExcecaoDoElementoDialogo elementoId={elementoId} typeId={draft.id} idPrefix="pt-excecao" />
      <FamilyRow label={t('str_pile_code')} htmlFor="pt-code">
        <TextField id="pt-code" value={draft.code} onCommit={(v) => set({ code: v })} />
      </FamilyRow>
      <FamilyRow label={t('stt_f_description')} htmlFor="pt-desc">
        <TextField id="pt-desc" value={draft.description ?? ''} onCommit={(v) => set({ description: v })} />
      </FamilyRow>
      <FamilyRow label={t('str_pile_radius')} htmlFor="pt-radius">
        <NumField id="pt-radius" value={draft.radiusM} quantity="smallLength" min={0.05} onCommit={(v) => set({ radiusM: v })} />
      </FamilyRow>
      <FamilyRow label={t('stt_f_materialId')} htmlFor="pt-mat">
        <Lista id="pt-mat" value={draft.materialId} opcoes={materiais} onChange={(v) => set({ materialId: v })} />
      </FamilyRow>
      <FamilyRow label={t('str_pile_section')}>
        <Segmentado<PileArmaduraSecao>
          value={draft.secaoArmadura === 'quadrada' ? 'quadrada' : 'circular'}
          ariaLabel={t('str_pile_section')}
          opcoes={[
            { valor: 'circular', rotulo: t('str_pile_section_circular') },
            { valor: 'quadrada', rotulo: t('str_pile_section_quadrada') },
          ]}
          onChange={(v) => set({ secaoArmadura: v })}
        />
      </FamilyRow>
      <SecaoArmadura
        tipo="column"
        regras={draft.armadura ?? []}
        onChange={(regras) => setDraft((d) => (d ? comArmadura(d, regras) : d))}
        idPrefix={`pt-arm-${draft.id}`}
        geometria={geometria}
        niveis={niveis}
      />
      {saveError && <Aviso nivel="erro">{saveError}</Aviso>}
    </FamilyTypeDialog>
  );
}
