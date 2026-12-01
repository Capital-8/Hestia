import type { ReactElement } from 'react';
import { OPENING_FRAME_DEFAULTS, type OpeningFrameDepthMode } from '@hestia/model';
import { useT, type Dict } from '../../../../editor/i18n.ts';
import { CampoNumero, LinhaCampo, Lista } from '../../../kit/index.ts';
import { setRevealDepth } from '../openingTypeControls.ts';
import { FIELD_FRAME, MaterialSelect, usePanelKit, type PanelProps } from './panelKit.tsx';

const MODOS: ReadonlyArray<readonly [OpeningFrameDepthMode, keyof Dict]> = [
  ['wall', 'dlo_o_frame_depth_wall'],
  ['core', 'dlo_o_frame_depth_core'],
  ['fixed', 'dlo_o_frame_depth_fixed'],
];

/** Batente: estilo, perfil, profundidade (e como ela se liga à parede) e material. */
export function FramePanel({ d, onChange, materials, travados }: PanelProps): ReactElement {
  const { t } = useT();
  const estiloTravado = travados?.has('frameStyle') ?? false;
  const k = usePanelKit(d, onChange);
  const modo = d.frameDepthMode ?? 'wall';
  return (
    <>
      <LinhaCampo rotulo={t('dlo_f_frame_style')} id="op-frame">
        <Lista
          id="op-frame"
          value={k.frameStyle}
          disabled={estiloTravado}
          onChange={(v) => k.setField('frameStyle', v, k.frameFallback)}
          opcoes={FIELD_FRAME.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))}
        />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_frame_width')} id="op-fw">
        <CampoNumero id="op-fw" value={d.frameWidth ?? OPENING_FRAME_DEFAULTS.frameWidth} quantity="smallLength" min={0.01} title={t('dlo_f_frame_width_tip')} onCommit={(v) => k.set({ frameWidth: v })} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_frame_depth')} id="op-fdm">
        <Lista
          id="op-fdm"
          value={modo}
          onChange={(v) => (v === 'wall' ? k.limpar('frameDepthMode') : k.set({ frameDepthMode: v as OpeningFrameDepthMode }))}
          opcoes={MODOS.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))}
        />
      </LinhaCampo>
      {modo === 'fixed' ? (
        <LinhaCampo rotulo={t('dlo_f_frame_depth')} id="op-fd">
          <CampoNumero id="op-fd" value={d.frameDepth ?? OPENING_FRAME_DEFAULTS.frameDepth} quantity="smallLength" min={0.01} title={t('dlo_f_frame_depth_tip')} onCommit={(v) => k.set({ frameDepth: v })} />
        </LinhaCampo>
      ) : null}
      {modo !== 'wall' ? (
        <LinhaCampo rotulo={t('dlo_f_frame_reveal')} id="op-reveal">
          <CampoNumero id="op-reveal" value={d.reveal?.depth ?? 0} quantity="smallLength" min={0} title={t('dlo_f_frame_reveal_tip')} onCommit={(v) => onChange(setRevealDepth(d, v))} />
        </LinhaCampo>
      ) : null}
      <MaterialSelect id="op-mat" labelKey="dlo_f_frame_material" value={d.frameMaterialId} materials={materials} travado={travados?.has('frameMaterialId')} onPick={(id) => k.set({ frameMaterialId: id })} />
    </>
  );
}
