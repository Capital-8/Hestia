import type { ReactElement } from 'react';
import { openingLeafPlan, openingPlanDisplay, openingSwingStyle } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { Alternar, LinhaCampo, Lista } from '../../../kit/index.ts';
import { usePanelKit, type PanelProps } from './panelKit.tsx';

/** Planta e corte: exibição, arco (só famílias que giram) e nível de detalhe 2D/3D. */
export function PlanPanel({ d, onChange, support }: PanelProps): ReactElement {
  const { t } = useT();
  const k = usePanelKit(d, onChange);
  return (
    <>
      <LinhaCampo rotulo={t('dlo_f_plan_display')} id="op-plan">
        <Lista id="op-plan" value={openingPlanDisplay(d)} onChange={(v) => k.setField('planDisplay', v, openingPlanDisplay({}))} opcoes={[
          { valor: 'symbolic', rotulo: t('dlo_o_plan_symbolic') },
          { valor: 'projected', rotulo: t('dlo_o_plan_projected') },
        ]} />
      </LinhaCampo>
      {support.angle ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_leaf_plan')} id="op-leaf-plan">
            <Lista id="op-leaf-plan" value={openingLeafPlan(d)} onChange={(v) => k.setField('leafPlan', v, 'open')} opcoes={[
              { valor: 'open', rotulo: t('dlo_o_leaf_plan_open') },
              { valor: 'closed', rotulo: t('dlo_o_leaf_plan_closed') },
              { valor: 'both', rotulo: t('dlo_o_leaf_plan_both') },
            ]} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_show_swing')} id="op-swing">
            <Alternar id="op-swing" checked={d.showSwing !== false} onChange={(v) => { if (v) k.limpar('showSwing'); else k.set({ showSwing: false }); }} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_swing_style')} id="op-swing-style">
            <Lista id="op-swing-style" value={openingSwingStyle(d)} onChange={(v) => k.setField('swingStyle', v, openingSwingStyle({}))} opcoes={[
              { valor: 'arc', rotulo: t('dlo_o_swing_arc') },
              { valor: 'dash', rotulo: t('dlo_o_swing_dash') },
              { valor: 'line', rotulo: t('dlo_o_swing_line') },
            ]} />
          </LinhaCampo>
        </>
      ) : null}
      <LinhaCampo rotulo={t('dlo_f_detail2d')} id="op-d2">
        <Lista id="op-d2" value={k.detail2d} onChange={(v) => k.setField('detail2d', v, k.detail2dFallback)} opcoes={[
          { valor: 'scale', rotulo: t('dlo_o_detail_scale') },
          { valor: 'low', rotulo: t('dlo_o_detail_low') },
          { valor: 'mid', rotulo: t('dlo_o_detail_mid') },
          { valor: 'high', rotulo: t('dlo_o_detail_high') },
          { valor: 'off', rotulo: t('dlo_o_detail_off') },
        ]} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_detail3d')} id="op-d3">
        <Lista id="op-d3" value={k.detail3d} onChange={(v) => k.setField('detail3d', v, k.detail3dFallback)} opcoes={[
          { valor: 'view', rotulo: t('dlo_o_detail3d_view') },
          { valor: 'schematic', rotulo: t('dlo_o_detail3d_schematic') },
          { valor: 'simple', rotulo: t('dlo_o_detail3d_simple') },
          { valor: 'full', rotulo: t('dlo_o_detail3d_full') },
          { valor: 'off', rotulo: t('dlo_o_detail_off') },
        ]} />
      </LinhaCampo>
    </>
  );
}
