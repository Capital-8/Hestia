import type { ReactElement } from 'react';
import { ACABAMENTO_LIMITES, lintelOverWarning, openingLintel, openingSettingClearance, openingSillBeam, type OpeningSettingSystem, type OpeningType } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { Alternar, CampoNumero, Dica, LinhaCampo, Lista } from '../../../kit/index.ts';
import { alternarAcabamento } from '../../openingTypeForm.ts';
import { setSettingClearance, setSettingSystem } from '../openingTypeControls.ts';
import { usePanelKit, type PanelProps } from './panelKit.tsx';

/** Parede e vão: fechamento, vão bruto (folga), folga de assentamento por sistema e verga/contraverga. */
export function WallPanel({ d, onChange, support }: PanelProps): ReactElement {
  const { t, lang } = useT();
  const { set } = usePanelKit(d, onChange);
  const lin = openingLintel(d);
  const avisoVerga = lintelOverWarning(d, lang);
  const beam = openingSillBeam(d);
  return (
    <>
      <LinhaCampo rotulo={t('dlo_f_opening_closure')} id="op-clos">
        <Lista id="op-clos" value={d.closure} onChange={(v) => set({ closure: v as OpeningType['closure'] })} opcoes={[
          { valor: 'inherit', rotulo: t('dlo_o_closure_follow') },
          { valor: 'none', rotulo: t('dlo_o_closure_none') },
          { valor: 'both', rotulo: t('dlo_o_closure_both') },
          { valor: 'exterior', rotulo: t('dlo_o_closure_exterior') },
          { valor: 'interior', rotulo: t('dlo_o_closure_interior') },
        ]} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_rough_width')} id="ot-ac-fw">
        <CampoNumero id="ot-ac-fw" value={d.roughOversize?.w ?? 0} quantity="smallLength" title={t('dlo_f_rough_width_tip')} onCommit={(v) => set({ roughOversize: { w: v, h: d.roughOversize?.h ?? 0 } })} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_rough_height')} id="ot-ac-fh">
        <CampoNumero id="ot-ac-fh" value={d.roughOversize?.h ?? 0} quantity="smallLength" title={t('dlo_f_rough_height_tip')} onCommit={(v) => set({ roughOversize: { w: d.roughOversize?.w ?? 0, h: v } })} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_setting_system')} id="op-setting">
        <Lista id="op-setting" value={d.settingSystem ?? ''} onChange={(v) => onChange(setSettingSystem(d, v as OpeningSettingSystem | ''))} opcoes={[
          { valor: '', rotulo: t('dlo_f_setting_none') },
          { valor: 'grapa', rotulo: t('dlo_f_setting_grapa') },
          { valor: 'espuma', rotulo: t('dlo_f_setting_espuma') },
          { valor: 'contramarco', rotulo: t('dlo_f_setting_contramarco') },
        ]} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_setting_clearance')} id="op-setting-clear">
        <CampoNumero id="op-setting-clear" value={openingSettingClearance(d)} quantity="smallLength" min={0} max={ACABAMENTO_LIMITES.folgaAssentamento} title={t('dlo_f_setting_clearance_tip')} onCommit={(v) => onChange(setSettingClearance(d, v))} />
      </LinhaCampo>
      {support.lintel ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_lintel')} id="ot-ac-vg">
            <Alternar id="ot-ac-vg" checked={lin !== null} onChange={(v) => onChange(alternarAcabamento(d, 'lintel', v))} />
          </LinhaCampo>
          {lin ? (
            <>
              <LinhaCampo rotulo={t('dlo_f_lintel_over')} id="ot-ac-vgo">
                <CampoNumero id="ot-ac-vgo" value={lin.over} quantity="smallLength" onCommit={(v) => set({ lintel: { ...lin, over: v } })} />
              </LinhaCampo>
              <LinhaCampo rotulo={t('dlo_f_lintel_height')} id="ot-ac-vgh">
                <CampoNumero id="ot-ac-vgh" value={lin.height} quantity="smallLength" onCommit={(v) => set({ lintel: { ...lin, height: v } })} />
              </LinhaCampo>
              {avisoVerga ? <Dica>{avisoVerga}</Dica> : null}
            </>
          ) : null}
        </>
      ) : null}
      {support.sillBeam ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_sill_beam')} id="ot-ac-cv">
            <Alternar id="ot-ac-cv" checked={beam !== null} onChange={(v) => onChange(alternarAcabamento(d, 'sillBeam', v))} />
          </LinhaCampo>
          {beam ? (
            <>
              <LinhaCampo rotulo={t('dlo_f_sill_beam_over')} id="ot-ac-cvo">
                <CampoNumero id="ot-ac-cvo" value={beam.over} quantity="smallLength" onCommit={(v) => set({ sillBeam: { ...beam, over: v } })} />
              </LinhaCampo>
              <LinhaCampo rotulo={t('dlo_f_sill_beam_height')} id="ot-ac-cvh">
                <CampoNumero id="ot-ac-cvh" value={beam.height} quantity="smallLength" onCommit={(v) => set({ sillBeam: { ...beam, height: v } })} />
              </LinhaCampo>
            </>
          ) : null}
        </>
      ) : null}
    </>
  );
}
