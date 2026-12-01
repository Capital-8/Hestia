import type { ReactElement } from 'react';
import { HARDWARE_LIMITS, openingHandleHeight, openingHandleInset, openingHardwareIssue, openingHardwareWarning, openingHinges, openingLeafUndercut } from '@hestia/model';
import { useT } from '../../../../editor/i18n.ts';
import { Aviso, CampoNumero, Dica, LinhaCampo } from '../../../kit/index.ts';
import { setHandleHeight, setHandleInset, setHinges, setLeafUndercut } from '../openingTypeControls.ts';
import type { PanelProps } from './panelKit.tsx';

/**
 * Folga inferior da folha e, com maçaneta, a altura e o recuo dela. Faixas e padrões vêm de `HARDWARE_LIMITS` e
 * `HARDWARE_DEFAULTS` (packages/model/src/openingHardware.ts). O modelo confere ao salvar; aqui o erro e o aviso
 * (NBR 9050) aparecem logo abaixo, como os demais campos.
 */
export function LeafHardwareRows({ d, onChange, support }: PanelProps): ReactElement | null {
  const { t } = useT();
  if (!support.leafUndercut && !support.handle) return null;
  const erro = openingHardwareIssue({ leafUndercut: d.leafUndercut, handleHeight: d.handleHeight, handleInset: d.handleInset, hinges: d.hinges }, support);
  const aviso = openingHardwareWarning(d, support);
  return (
    <>
      {support.leafUndercut ? (
        <LinhaCampo rotulo={t('dlo_f_leaf_undercut')} id="op-undercut">
          <CampoNumero id="op-undercut" value={openingLeafUndercut(d)} quantity="smallLength" min={HARDWARE_LIMITS.leafUndercut.min} max={HARDWARE_LIMITS.leafUndercut.max} title={t('dlo_f_leaf_undercut_tip')} onCommit={(v) => onChange(setLeafUndercut(d, v))} />
        </LinhaCampo>
      ) : null}
      {support.handle ? (
        <>
          <LinhaCampo rotulo={t('dlo_f_handle_height')} id="op-handle-h">
            <CampoNumero id="op-handle-h" value={openingHandleHeight(d)} quantity="smallLength" min={HARDWARE_LIMITS.handleHeight.min} max={HARDWARE_LIMITS.handleHeight.max} title={t('dlo_f_handle_height_tip')} onCommit={(v) => onChange(setHandleHeight(d, v))} />
          </LinhaCampo>
          <LinhaCampo rotulo={t('dlo_f_handle_inset')} id="op-handle-i">
            <CampoNumero id="op-handle-i" value={openingHandleInset(d)} quantity="smallLength" min={HARDWARE_LIMITS.handleInset.min} max={HARDWARE_LIMITS.handleInset.max} title={t('dlo_f_handle_inset_tip')} onCommit={(v) => onChange(setHandleInset(d, v))} />
          </LinhaCampo>
        </>
      ) : null}
      {erro ? <Aviso nivel="erro">{erro}</Aviso> : null}
      {aviso ? <Dica>{aviso}</Dica> : null}
    </>
  );
}

/** Dobradiças (quantidade, inteiro de 0 a 6; padrão 3). Só onde a tabela de suporte marca `hinges`. */
export function HingesRow({ d, onChange, support }: PanelProps): ReactElement | null {
  const { t } = useT();
  if (!support.hinges) return null;
  return (
    <LinhaCampo rotulo={t('dlo_f_hinges')} id="op-hinges">
      <CampoNumero id="op-hinges" value={openingHinges(d)} decimals={0} min={HARDWARE_LIMITS.hinges.min} max={HARDWARE_LIMITS.hinges.max} title={t('dlo_f_hinges_tip')} onCommit={(v) => onChange(setHinges(d, v))} />
    </LinhaCampo>
  );
}
