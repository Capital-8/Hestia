import type { ReactElement } from 'react';
import { OPENING_SPAN_GAP_MAX, leafSizeOf, openingSpanGap, openingSpanOf } from '@hestia/model';
import { TextField } from '../../../fields.tsx';
import { useT } from '../../../../editor/i18n.ts';
import { CampoNumero, Dica, LinhaCampo, Lista } from '../../../kit/index.ts';
import { cmTexto, setSpanGap } from '../openingTypeControls.ts';
import { useUnits } from '../../../useUnits.ts';
import { usePanelKit, type PanelProps } from './panelKit.tsx';

/** Visão geral: nome e dimensões do tipo. A prévia (planta, elevação, corte, 3D) fica sempre visível à direita. */
export function OverviewPanel({ d, onChange, support }: PanelProps): ReactElement {
  const units = useUnits();
  const { t } = useT();
  const { set, setField } = usePanelKit(d, onChange);
  const gap = openingSpanGap(d);
  const vao = openingSpanOf(d);
  const folha = leafSizeOf(d);
  return (
    <>
      <LinhaCampo rotulo={t('col_name')} id="ot-name">
        <TextField id="ot-name" value={d.name} onCommit={(v) => set({ name: v })} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('col_width')} id="op-w">
        <CampoNumero id="op-w" value={d.width} quantity="smallLength" min={0.2} onCommit={(v) => set({ width: v })} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('col_height')} id="op-h">
        <CampoNumero id="op-h" value={d.height} quantity="smallLength" min={0.2} onCommit={(v) => set({ height: v })} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_sill')} id="op-s">
        <CampoNumero id="op-s" value={d.sill} quantity="smallLength" min={0} onCommit={(v) => set({ sill: v })} />
      </LinhaCampo>
      {support.nominalRef ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_nominal_ref')} id="op-nominal">
            <Lista id="op-nominal" value={d.nominalRef ?? 'opening'} onChange={(v) => setField('nominalRef', v, 'opening')} opcoes={[
              { valor: 'opening', rotulo: t('dlo_o_nominal_opening') },
              { valor: 'leaf', rotulo: t('dlo_o_nominal_leaf') },
            ]} />
          </LinhaCampo>
          <Dica>{t('dlo_h_nominal_br')}</Dica>
        </>
      ) : null}
      {support.nominalRef && d.nominalRef === 'leaf' ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_gap_width')} id="op-gap-w">
            <CampoNumero id="op-gap-w" value={gap.w} quantity="smallLength" min={0} max={OPENING_SPAN_GAP_MAX} title={t('dlo_f_gap_width_tip')} onCommit={(v) => onChange(setSpanGap(d, 'w', v))} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_gap_height')} id="op-gap-h">
            <CampoNumero id="op-gap-h" value={gap.h} quantity="smallLength" min={0} max={OPENING_SPAN_GAP_MAX} title={t('dlo_f_gap_height_tip')} onCommit={(v) => onChange(setSpanGap(d, 'h', v))} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_span_derived')} id="op-span-derived">
            <span id="op-span-derived">{cmTexto(units, vao.width)} × {cmTexto(units, vao.height)}</span>
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_leaf_size')} id="op-leaf-size">
            <span id="op-leaf-size">{cmTexto(units, folha.width)} × {cmTexto(units, folha.height)}</span>
          </LinhaCampo>
        </>
      ) : null}
    </>
  );
}
