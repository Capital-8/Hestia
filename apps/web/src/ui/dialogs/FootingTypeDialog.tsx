import { useState, type ReactElement } from 'react';
import {
  DEFAULT_PILE_TYPES,
  ESTACA_PENETRACAO_PADRAO_M,
  findPileType,
  footingTypeMap,
  newId,
  pileTypeMap,
  validarArmadura,
  type FootingShape,
  type FootingType,
  type Id,
  type PileType,
} from '@hestia/model';
import { editor, useProject } from '../../editor/controller.ts';
import { useT } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { decodificarDialogoDeTipo } from '../../editor/dialogoDeTipo.ts';
import {
  deleteFootingType,
  duplicateFootingType,
  footingTypeDeleteBlock,
  footingTypeError,
  footingTypeUsage,
  persistFootingWithPiles,
  pileTypeDeleteBlock,
} from '../../editor/structuralTypeActions.ts';
import { NumField, TextField } from '../fields.tsx';
import { Aviso, Lista } from '../kit/index.ts';
import { TypePreview } from '../TypePreview.tsx';
import { FAMILY } from '../typeFamilies.ts';
import { FamilyRow, FamilyTypeDialog } from './familia/index.ts';
import { PreviaConfig } from '../camadas/PreviaConfig.tsx';
import { SecaoArmadura, comArmadura } from '../SecaoArmadura.tsx';
import { ExcecaoDoElementoDialogo } from '../SecaoArmaduraElemento.tsx';
import { SecaoEstacas } from '../SecaoEstacas.tsx';

export function FootingTypeDialog({ typeId: propTypeId, elementoId: propElementoId }: { typeId?: string; elementoId?: Id | null } = {}): ReactElement | null {
  const p = useProject();
  const { t } = useT();
  const arg = useUi((s) => s.dialogArg);
  const argInfo = decodificarDialogoDeTipo(arg);
  const typesMap = footingTypeMap(p);
  const typeId = propTypeId ?? (argInfo.typeId || (Object.keys(typesMap)[0] ?? ''));
  const elementoId = propElementoId ?? (propTypeId !== undefined ? null : argInfo.elementoId);
  const src = typesMap[typeId];

  const [draft, setDraft] = useState<FootingType | null>(src ? structuredClone(src) : null);
  const [current, setCurrent] = useState(typeId);
  const [pileMap, setPileMap] = useState<Record<Id, PileType>>(() => structuredClone(pileTypeMap(p)));
  const [pileTouched, setPileTouched] = useState<Set<Id>>(() => new Set());
  const [pileDeleted, setPileDeleted] = useState<Set<Id>>(() => new Set());
  const [pileSelected, setPileSelected] = useState<Id>(() => Object.keys(pileTypeMap(p))[0] ?? '');

  if (current !== typeId) {
    setCurrent(typeId);
    setDraft(typesMap[typeId] ? structuredClone(typesMap[typeId]!) : null);
    setPileMap(structuredClone(pileTypeMap(p)));
    setPileTouched(new Set());
    setPileDeleted(new Set());
    setPileSelected(Object.keys(pileTypeMap(p))[0] ?? '');
  }

  if (!draft) return null;

  const shape: FootingShape = draft.shape === 'piramidal' || draft.shape === 'blocoEstaca' ? draft.shape : 'retangular';
  const pileIds = Object.keys(pileMap);
  const selectedPileId = pileMap[pileSelected]
    ? pileSelected
    : (draft.piles?.[0] && pileMap[draft.piles[0].pileTypeId] ? draft.piles[0].pileTypeId : (pileIds[0] ?? ''));

  const usage = footingTypeUsage(p, draft.id);
  const error = footingTypeError(draft, { pileTypes: pileMap, project: p });
  const armaduraError = validarArmadura(draft.armadura ?? [], 'armadura');
  let pileSaveError: string | null = null;
  for (const id of pileTouched) {
    if (pileDeleted.has(id)) continue;
    const pt = pileMap[id];
    if (!pt) continue;
    if (!Number.isFinite(pt.radiusM) || pt.radiusM <= 0) {
      pileSaveError = t('str_msg_pile_invalid');
      break;
    }
    const errs = validarArmadura(pt.armadura ?? [], `${t('str_pile_type')}: ${pt.name || id}`);
    if (errs.length > 0) {
      pileSaveError = errs[0]!;
      break;
    }
  }
  const saveError = error ?? armaduraError[0] ?? pileSaveError ?? null;
  const blocked = footingTypeDeleteBlock(p, draft.id);
  const niveis = p.levels.map((l) => ({ id: l.id, name: l.name, elevation: l.elevation }));

  const geometriaSapata = {
    widthM: draft.width,
    lengthM: draft.length,
    thicknessM: draft.thickness,
    shapeSapata: shape,
    topWidthM: draft.topWidth,
    topLengthM: draft.topLength,
    baseHeightM: draft.baseHeight,
    piles: (draft.piles ?? []).map((pl) => {
      const tp = pileMap[pl.pileTypeId] ?? findPileType(p, pl.pileTypeId);
      return {
        radiusM: tp.radiusM,
        x: pl.x,
        y: pl.y,
        penetracaoM: pl.penetracaoM,
        trechoAbaixoM: pl.trechoAbaixoM,
        secaoArmadura: tp.secaoArmadura,
        armadura: tp.armadura ?? [],
      };
    }),
  };

  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  const set = (patch: Partial<FootingType>): void => setDraft({ ...draft, ...patch });

  const changeShape = (next: FootingShape): void => {
    if (next === 'piramidal') {
      setDraft((d) =>
        d
          ? {
            ...d,
            shape: next,
            topWidth: d.topWidth ?? Math.max(0.05, d.width * 0.5),
            topLength: d.topLength ?? Math.max(0.05, d.length * 0.5),
            baseHeight: d.baseHeight ?? 0,
          }
          : d,
      );
      return;
    }
    if (next === 'blocoEstaca') {
      setDraft((d) => {
        if (!d) return d;
        if (d.piles && d.piles.length > 0) return { ...d, shape: next };
        const firstTypeId = Object.keys(pileMap)[0] ?? DEFAULT_PILE_TYPES[0]!.id;
        return {
          ...d,
          shape: next,
          piles: [
            {
              id: newId('fpl'),
              pileTypeId: firstTypeId,
              x: 0,
              y: 0,
              penetracaoM: ESTACA_PENETRACAO_PADRAO_M,
              trechoAbaixoM: 4,
            },
          ],
        };
      });
      return;
    }
    set({ shape: next });
  };

  const changePileTypes = (map: Record<Id, PileType>, touchedId?: Id): void => {
    setPileMap(map);
    if (!touchedId) return;
    setPileTouched((prev) => {
      if (prev.has(touchedId)) return prev;
      const next = new Set(prev);
      next.add(touchedId);
      return next;
    });
    setPileDeleted((prev) => {
      if (!prev.has(touchedId)) return prev;
      const next = new Set(prev);
      next.delete(touchedId);
      return next;
    });
  };

  const requestDeletePile = (id: Id): void => {
    if (pileTypeDeleteBlock(p, id, draft)) return;
    setPileMap((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setPileTouched((prev) => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    setPileDeleted((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
    setPileSelected((prev) => {
      if (prev !== id) return prev;
      return Object.keys(pileMap).find((k) => k !== id) ?? '';
    });
  };

  const persist = (): boolean => {
    try {
      persistFootingWithPiles(editor.store, draft, { map: pileMap, touched: pileTouched, deleted: pileDeleted });
    } catch (e) {
      useUi.setState({
        status: {
          key: 'dlt_err_delete_with_reason',
          args: { error: e instanceof Error ? e.message : t('eds_msg_unknown_failure') },
        },
      });
      return false;
    }
    setPileTouched(new Set());
    setPileDeleted(new Set());
    return true;
  };

  const apply = (): void => {
    if (saveError) return;
    persist();
  };

  const ok = (): void => {
    if (saveError) return;
    if (!persist()) return;
    close();
  };

  const duplicate = (): void => {
    const id = duplicateFootingType(editor.store, draft.id);
    if (id) useUi.setState({ dialogArg: id });
  };

  const del = (): void => {
    const r = deleteFootingType(editor.store, draft.id);
    if (!r.ok) {
      useUi.setState({ status: { key: 'dlt_err_delete_with_reason', args: { error: r.error } } });
      return;
    }
    const ui = useUi.getState();
    if (ui.options.footingTypeId === draft.id) {
      const remaining = Object.keys(footingTypeMap(editor.project))[0];
      useUi.setState({ options: { ...ui.options, footingTypeId: remaining } });
    }
    close();
  };

  return (
    <FamilyTypeDialog
      title={t(shape === 'blocoEstaca' ? 'str_dlg_bloco_type' : 'str_dlg_footing_type')}
      sub={t(usage === 1 ? 'scx_sub_footing_one' : 'scx_sub_footing_many', { n: usage, shown: usage, total: usage })}
      onClose={close}
      size="wide"
      family={FAMILY.footing}
      types={Object.values(typesMap)}
      currentId={draft.id}
      onDuplicate={duplicate}
      name={{ id: 'ft-name', value: draft.name, onCommit: (v) => set({ name: v }) }}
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
      <ExcecaoDoElementoDialogo elementoId={elementoId} typeId={draft.id} idPrefix="ft-excecao" />
      <PreviaConfig
        minConfig={300}
        minPrevia={220}
        proporcao={3}
        config={
          <>
            <FamilyRow label={t('dlt_col_code')} htmlFor="ft-code">
              <TextField id="ft-code" value={draft.code} onCommit={(v) => set({ code: v })} />
            </FamilyRow>
            <FamilyRow label={t('stt_f_description')} htmlFor="ft-desc">
              <TextField id="ft-desc" value={draft.description} onCommit={(v) => set({ description: v })} />
            </FamilyRow>
            <FamilyRow label={t('str_fld_foot_shape')} htmlFor="ft-shape">
              <Lista
                id="ft-shape"
                value={shape}
                opcoes={[
                  { valor: 'retangular', rotulo: t('str_foot_shape_retangular') },
                  { valor: 'piramidal', rotulo: t('str_foot_shape_piramidal') },
                  { valor: 'blocoEstaca', rotulo: t('str_foot_shape_bloco_estaca') },
                ]}
                onChange={(v) => changeShape(v as FootingShape)}
              />
            </FamilyRow>
            <FamilyRow label={t('str_fld_foot_width')} htmlFor="ft-w">
              <NumField id="ft-w" value={draft.width} quantity="length" min={0.1} onCommit={(v) => set({ width: v })} />
            </FamilyRow>
            <FamilyRow label={t('str_fld_foot_length')} htmlFor="ft-l">
              <NumField id="ft-l" value={draft.length} quantity="length" min={0.1} onCommit={(v) => set({ length: v })} />
            </FamilyRow>
            <FamilyRow label={t(shape === 'blocoEstaca' ? 'str_fld_block_height' : 'str_fld_foot_thick')} htmlFor="ft-th">
              <NumField id="ft-th" value={draft.thickness} quantity="smallLength" min={0.05} onCommit={(v) => set({ thickness: v })} />
            </FamilyRow>
            {shape === 'piramidal' && (
              <>
                <FamilyRow label={t('str_fld_foot_top_width')} htmlFor="ft-top-w">
                  <NumField
                    id="ft-top-w"
                    value={draft.topWidth ?? Math.max(0.05, draft.width * 0.5)}
                    quantity="length"
                    min={0.05}
                    onCommit={(v) => set({ topWidth: v })}
                  />
                </FamilyRow>
                <FamilyRow label={t('str_fld_foot_top_length')} htmlFor="ft-top-l">
                  <NumField
                    id="ft-top-l"
                    value={draft.topLength ?? Math.max(0.05, draft.length * 0.5)}
                    quantity="length"
                    min={0.05}
                    onCommit={(v) => set({ topLength: v })}
                  />
                </FamilyRow>
                <FamilyRow label={t('str_fld_foot_base_height')} htmlFor="ft-base-h">
                  <NumField
                    id="ft-base-h"
                    value={draft.baseHeight ?? 0}
                    quantity="smallLength"
                    min={0}
                    onCommit={(v) => set({ baseHeight: v })}
                  />
                </FamilyRow>
              </>
            )}
            <FamilyRow label={t('stt_f_materialId')} htmlFor="ft-mat">
              <Lista
                id="ft-mat"
                value={draft.materialId}
                opcoes={Object.values(p.materials).map((m) => ({ valor: m.id, rotulo: m.name }))}
                onChange={(v) => set({ materialId: v })}
              />
            </FamilyRow>
            <FamilyRow label={t('str_fld_cost_m3')} htmlFor="ft-cost">
              <NumField id="ft-cost" value={draft.cost} quantity="currency" min={0} onCommit={(v) => set({ cost: v })} />
            </FamilyRow>
            {shape === 'blocoEstaca' && (
              <SecaoEstacas
                p={p}
                footing={draft}
                onFootingChange={(patch) => setDraft((d) => (d ? { ...d, ...patch } : d))}
                pileTypes={pileMap}
                selectedPileId={selectedPileId}
                onSelectPile={setPileSelected}
                onPileTypesChange={changePileTypes}
                onRequestDeletePile={requestDeletePile}
                niveis={niveis}
              />
            )}
            <SecaoArmadura
              tipo="footing"
              regras={draft.armadura ?? []}
              onChange={(regras) => setDraft((d) => (d ? comArmadura(d, regras) : d))}
              idPrefix="ft-arm"
              formaSapata={shape}
              geometria={geometriaSapata}
              niveis={niveis}
            />
            {error && <Aviso nivel="erro">{error}</Aviso>}
          </>
        }
        previa={
          <>
            <TypePreview subject={{ kind: 'footing', type: draft }} />
          </>
        }
      />
    </FamilyTypeDialog>
  );
}
