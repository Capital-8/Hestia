import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { alertaPendente, fecharAlerta } from '../../editor/alertaPrompt.ts';
import { Aviso, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';

/**
 * Alerta de recusa que o usuário precisa confirmar. A operação já foi recusada quando o alerta abre (nada mudou);
 * o OK só confirma que a pessoa leu o motivo — por isso um botão só.
 */
export function AlertaDialog(): ReactElement | null {
  const { t } = useT();
  const mensagem = alertaPendente();
  if (!mensagem) return null;
  return (
    <Dialog
      title={t('dlm_warning')}
      size="narrow"
      onClose={fecharAlerta}
      footer={<Rodape onOk={fecharAlerta} />}
    >
      <Aviso nivel="erro">{mensagem}</Aviso>
    </Dialog>
  );
}
