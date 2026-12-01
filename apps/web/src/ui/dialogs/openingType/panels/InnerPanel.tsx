import type { ReactElement } from 'react';
import { useT } from '../../../../editor/i18n.ts';
import { Dica } from '../../../kit/index.ts';
import type { PanelProps } from './panelKit.tsx';
import { CasingRows, ClosureSideRow } from './sharedRows.tsx';

/** Lado interno: retorno do acabamento e alizar (o alizar do tipo vale para as duas faces). */
export function InnerPanel(props: PanelProps): ReactElement {
  const { t } = useT();
  return (
    <>
      <ClosureSideRow d={props.d} onChange={props.onChange} lado="interior" />
      <CasingRows {...props} />
      {props.support.threshold ? <Dica>{t('dlo_h_threshold_both_sides')}</Dica> : null}
    </>
  );
}
