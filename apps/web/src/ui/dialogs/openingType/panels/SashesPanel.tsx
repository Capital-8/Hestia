import type { ReactElement } from 'react';
import { openingTiltAxis, type OpeningType } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { CampoNumero, LinhaCampo, Lista } from '../../../kit/index.ts';
import { setTiltAxis } from '../openingTypeControls.ts';
import { usePanelKit, type PanelProps } from './panelKit.tsx';
import { HingesRow } from './hardwareRows.tsx';
import { AngleRows, TransomRows } from './sharedRows.tsx';

/** Folhas e divisões (só janelas): tipo de abertura, nº de folhas, ângulos, grade, bandeira e luzes laterais. */
export function SashesPanel(props: PanelProps): ReactElement {
  const { d, onChange, family, support, leaves } = props;
  const { t } = useT();
  const k = usePanelKit(d, onChange);
  return (
    <>
      <LinhaCampo rotulo={t('dlo_f_opening_type')} id="op-kind">
        <span id="op-kind">{family?.name ?? t('dlo_family_other')}</span>
      </LinhaCampo>
      {leaves.length > 1 ? (
        <LinhaCampo rotulo={t('dlo_f_leaves')} id="op-leaves">
          <Lista id="op-leaves" value={String(d.leaves)} onChange={(v) => k.set({ leaves: Number(v) as OpeningType['leaves'] })} opcoes={leaves.map((o) => ({ valor: String(o.value), rotulo: o.label }))} />
        </LinhaCampo>
      ) : null}
      <AngleRows {...props} />
      {support.tiltAxis ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_tilt_axis')} id="op-tilt-axis">
            <Lista
              id="op-tilt-axis"
              value={openingTiltAxis(d) === 0.5 ? 'central' : 'eccentric'}
              onChange={(v) => onChange(setTiltAxis(d, v === 'central' ? 0.5 : openingTiltAxis(d) === 0.5 ? 0.4 : openingTiltAxis(d)))}
              opcoes={[
                { valor: 'central', rotulo: t('dlo_o_tilt_center') },
                { valor: 'eccentric', rotulo: t('dlo_o_tilt_eccentric') },
              ]}
            />
          </LinhaCampo>
          {openingTiltAxis(d) !== 0.5 ? (
            <LinhaCampo rotulo={t('dlo_f_tilt_axis_height')} id="op-tilt-axis-value">
              <CampoNumero id="op-tilt-axis-value" value={openingTiltAxis(d) * 100} decimals={0} suffix="%" min={20} max={80} onCommit={(v) => onChange(setTiltAxis(d, v / 100))} />
            </LinhaCampo>
          ) : null}
        </>
      ) : null}
      {support.grid ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_grid_cols')} id="op-grid-c">
            <CampoNumero id="op-grid-c" value={k.grid.cols} decimals={0} onCommit={(v) => k.setField('grid', { cols: v, rows: k.grid.rows }, k.gridFallback)} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_grid_rows')} id="op-grid-r">
            <CampoNumero id="op-grid-r" value={k.grid.rows} decimals={0} onCommit={(v) => k.setField('grid', { cols: k.grid.cols, rows: v }, k.gridFallback)} />
          </LinhaCampo>
        </>
      ) : null}
      <HingesRow {...props} />
      <TransomRows {...props} />
    </>
  );
}
