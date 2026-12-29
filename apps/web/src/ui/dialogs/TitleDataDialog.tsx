import type { ReactElement } from 'react';
import { useUi } from '../../editor/state.ts';
import { useT } from '../../editor/i18n.ts';
import { Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';
import { StampTitleData } from './stampTitleData.tsx';
import './kitMigrados.css';
import './stampEditor.css';

/** Dados da obra e do escritório: preenchidos uma vez no projeto e herdados pelos selos de todas as pranchas. */
export function TitleDataDialog(): ReactElement {
  const { t } = useT();
  const close = (): void => useUi.setState({ dialog: null, dialogArg: null });
  return (
    <Dialog title={t('selo_data_title')} onClose={close} size="mid" footer={<Rodape onFechar={close} />}>
      <StampTitleData idPrefix="td" />
    </Dialog>
  );
}
