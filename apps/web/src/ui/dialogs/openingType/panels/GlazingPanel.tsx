import type { ReactElement } from 'react';
import { OPENING_FRAME_DEFAULTS, type OpeningGlassKind } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { CampoNumero, LinhaCampo, Lista } from '../../../kit/index.ts';
import { GLASS_KINDS, setGlassKind, setLeafMaterialId } from '../openingTypeControls.ts';
import { MaterialSelect, usePanelKit, type PanelProps } from './panelKit.tsx';

/** Caixilho e vidro (janela): espessura da folha/caixilho e o vidro. */
export function GlazingPanel({ d, onChange, support, materials }: PanelProps): ReactElement {
  const { t } = useT();
  const k = usePanelKit(d, onChange);
  return (
    <>
      {support.leafThickness ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_leaf_thickness')} id="op-lt">
            <CampoNumero id="op-lt" value={d.leafThickness ?? OPENING_FRAME_DEFAULTS.windowLeaf} quantity="smallLength" min={0.01} onCommit={(v) => k.set({ leafThickness: v })} />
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
    </>
  );
}
