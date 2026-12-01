import type { ReactElement } from 'react';
import { OPENING_FRAME_DEFAULTS, type OpeningGlassKind, type OpeningType } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { CampoNumero, LinhaCampo, Lista } from '../../../kit/index.ts';
import { GLASS_KINDS, setGlassKind, setLeafMaterialId } from '../openingTypeControls.ts';
import { FIELD_HANDLE, FIELD_LEAF, MaterialSelect, Miniaturas, usePanelKit, type PanelProps } from './panelKit.tsx';
import { HingesRow, LeafHardwareRows } from './hardwareRows.tsx';
import { AngleRows, TransomRows } from './sharedRows.tsx';

/** Folha (só portas): estilo, nº de folhas, espessura, vidro, maçaneta, ângulos e bandeiras, conforme a família. */
export function LeafPanel(props: PanelProps): ReactElement {
  const { d, onChange, support, leaves, materials } = props;
  const { t } = useT();
  const k = usePanelKit(d, onChange);
  return (
    <>
      {support.leafStyle ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_leaf_style')} id="op-leaf">
            <Lista id="op-leaf" value={k.leafStyle} onChange={(v) => k.setField('leafStyle', v, k.leafFallback)} opcoes={FIELD_LEAF.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))} />
          </LinhaCampo>
          <Miniaturas value={k.leafStyle} options={FIELD_LEAF} onPick={(v) => k.setField('leafStyle', v, k.leafFallback)} preview={(v) => ({ ...k.thumbnailType, leafStyle: v })} />
        </>
      ) : null}
      {leaves.length > 1 ? (
        <LinhaCampo rotulo={t('dlo_f_leaves')} id="op-leaves">
          <Lista id="op-leaves" value={String(d.leaves)} onChange={(v) => k.set({ leaves: Number(v) as OpeningType['leaves'] })} opcoes={leaves.map((o) => ({ valor: String(o.value), rotulo: o.label }))} />
        </LinhaCampo>
      ) : null}
      {support.leafThickness ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_leaf_thickness')} id="op-lt">
            <CampoNumero id="op-lt" value={d.leafThickness ?? OPENING_FRAME_DEFAULTS.doorLeaf} quantity="smallLength" min={0.01} onCommit={(v) => k.set({ leafThickness: v })} />
          </LinhaCampo>
          <MaterialSelect id="op-leaf-mat" labelKey="dlo_f_leaf_material" value={d.leafMaterialId ?? d.frameMaterialId} materials={materials} onPick={(id) => onChange(setLeafMaterialId(d, id))} />
        </>
      ) : null}
      {support.glassKind ? (
        <>
          <MaterialSelect id="op-glass" labelKey="dlo_f_glass_material" value={d.glassMaterialId} materials={materials} onPick={(id) => k.set({ glassMaterialId: id })} />
          <LinhaCampo rotulo={t('dlo_f_glass_kind')} id="op-glass-kind">
            <Lista id="op-glass-kind" value={d.glassKind ?? 'clear'} onChange={(v) => onChange(setGlassKind(d, v as OpeningGlassKind))} opcoes={GLASS_KINDS.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_glass_thickness')} id="op-gt">
            <CampoNumero id="op-gt" value={d.glassThickness ?? OPENING_FRAME_DEFAULTS.glass} quantity="smallLength" min={0.001} onCommit={(v) => k.set({ glassThickness: v })} />
          </LinhaCampo>
        </>
      ) : null}
      {support.handle ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_handle')} id="op-handle">
            <Lista id="op-handle" value={k.handle} onChange={(v) => k.setField('handle', v, k.handleFallback)} opcoes={FIELD_HANDLE.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))} />
          </LinhaCampo>
          <Miniaturas value={k.handle} options={FIELD_HANDLE} onPick={(v) => k.setField('handle', v, k.handleFallback)} preview={(v) => ({ ...k.thumbnailType, handle: v })} />
        </>
      ) : null}
      <LeafHardwareRows {...props} />
      <HingesRow {...props} />
      <AngleRows {...props} />
      <TransomRows {...props} />
    </>
  );
}
