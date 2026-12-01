import type { ReactElement } from 'react';
import { CASING_RULES, compositionIssue, openingCompositionOf, type CasingFaces, type OpeningComposition } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { Aviso, CampoNumero, Dica, LinhaCampo, Lista } from '../../../kit/index.ts';
import type { PanelProps } from '../panels/panelKit.tsx';
import { ALIZAR_FACES, alizarLigado, comAlizar } from './profileControls.ts';
import { useOpeningProfiles } from './ProfilePanel.tsx';

/**
 * Alizar do conjunto: faces, largura, espessura e recuo. Contorna a envoltória do conjunto (não os divisores internos).
 * Com alizar ligado, o retorno do acabamento (`closure`) fica desabilitado: o alizar cobre a face.
 */
export function CasingPanel({ d, onChange }: PanelProps): ReactElement {
  const { t } = useT();
  const perfis = useOpeningProfiles();
  const c: OpeningComposition = openingCompositionOf(d);
  const grava = (next: OpeningComposition): void => onChange({ ...d, composition: next });
  const k = c.casing;
  const ligado = alizarLigado(c);
  const erro = compositionIssue(c, perfis);
  return (
    <>
      <LinhaCampo rotulo={t('dlo_f_casing_faces')} id="op-cas-faces">
        <Lista id="op-cas-faces" value={k?.faces ?? 'none'} onChange={(v) => grava(comAlizar(c, { faces: v as CasingFaces }))} opcoes={ALIZAR_FACES.map(([v, labelKey]) => ({ valor: v, rotulo: t(labelKey) }))} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('col_width')} id="op-cas-w">
        <CampoNumero id="op-cas-w" value={k?.width ?? CASING_RULES.defaultWidth} quantity="smallLength" min={0.001} disabled={!ligado} title={t('dlo_tip_casing_width')} onCommit={(v) => grava(comAlizar(c, { width: v }))} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('col_thickness')} id="op-cas-t">
        <CampoNumero id="op-cas-t" value={k?.thickness ?? CASING_RULES.defaultThickness} quantity="smallLength" min={0.001} disabled={!ligado} title={t('dlo_tip_casing_thickness')} onCommit={(v) => grava(comAlizar(c, { thickness: v }))} />
      </LinhaCampo>
      <LinhaCampo rotulo={t('dlo_f_casing_setback')} id="op-cas-sb">
        <CampoNumero id="op-cas-sb" value={k?.setback ?? CASING_RULES.defaultSetback} quantity="smallLength" min={0} disabled={!ligado} title={t('dlo_f_casing_setback_tip')} onCommit={(v) => grava(comAlizar(c, { setback: v }))} />
      </LinhaCampo>
      {ligado ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_closure')} id="op-cas-closure">
            <Lista id="op-cas-closure" value="off" disabled opcoes={[{ valor: 'off', rotulo: t('dlo_o_closure_off') }]} onChange={() => undefined} />
          </LinhaCampo>
          <Dica>{t('dlo_h_casing_no_closure')}</Dica>
        </>
      ) : null}
      <Dica>{t('dlo_h_casing_outline')}</Dica>
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
    </>
  );
}
