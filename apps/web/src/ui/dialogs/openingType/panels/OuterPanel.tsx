import type { ReactElement } from 'react';
import { openingSillBoard } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { Alternar, CampoNumero, LinhaCampo, Lista } from '../../../kit/index.ts';
import { alternarAcabamento } from '../../openingTypeForm.ts';
import { THRESHOLD_KINDS, setThresholdKind, setThresholdThickness, thresholdKind, type OpeningThresholdKind } from '../openingTypeControls.ts';
import { usePanelKit, type PanelProps } from './panelKit.tsx';
import { CasingRows, ClosureSideRow } from './sharedRows.tsx';

/** Lado externo: retorno do acabamento, alizar e soleira/peitoril saliente. */
export function OuterPanel(props: PanelProps): ReactElement {
  const { d, onChange, support } = props;
  const { t } = useT();
  const { set } = usePanelKit(d, onChange);
  const sb = openingSillBoard(d);
  return (
    <>
      <ClosureSideRow d={d} onChange={onChange} lado="exterior" />
      <CasingRows {...props} />
      {support.threshold ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_threshold')} id="op-threshold">
            <Lista id="op-threshold" value={thresholdKind(d)} onChange={(v) => onChange(setThresholdKind(d, v as OpeningThresholdKind))} opcoes={THRESHOLD_KINDS.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))} />
          </LinhaCampo>
          {d.threshold ? (
            <LinhaCampo rotulo={t('dlo_f_threshold_height')} id="op-threshold-h">
              <CampoNumero id="op-threshold-h" value={d.threshold.thickness} quantity="smallLength" min={0.005} max={0.08} onCommit={(v) => onChange(setThresholdThickness(d, v))} />
            </LinhaCampo>
          ) : null}
        </>
      ) : null}
      {support.sillBoard ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_sill_board')} id="ot-ac-sb">
            <Alternar id="ot-ac-sb" checked={sb !== null} onChange={(v) => onChange(alternarAcabamento(d, 'sillBoard', v))} />
          </LinhaCampo>
          {sb ? (
            <>
              <LinhaCampo rotulo={t('dlo_f_sill_projection')} id="ot-ac-sbp">
                <CampoNumero id="ot-ac-sbp" value={sb.projection} quantity="smallLength" onCommit={(v) => set({ sillBoard: { ...sb, projection: v } })} />
              </LinhaCampo>
              <LinhaCampo rotulo={t('dlo_f_sill_thickness')} id="ot-ac-sbe">
                <CampoNumero id="ot-ac-sbe" value={sb.thickness} quantity="smallLength" onCommit={(v) => set({ sillBoard: { ...sb, thickness: v } })} />
              </LinhaCampo>
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}
