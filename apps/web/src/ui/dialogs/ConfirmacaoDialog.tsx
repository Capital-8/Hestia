import type { ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { pedidoConfirmacao, responderConfirmacao } from '../../editor/confirmacaoPrompt.ts';
import { Aviso, Rodape } from '../kit/index.ts';
import { Dialog } from './Dialog.tsx';

/** Pergunta de sim ou não de uma ferramenta: confirmar segue a operação; cancelar não muda nada. */
export function ConfirmacaoDialog(): ReactElement | null {
  const { t } = useT();
  const mensagem = pedidoConfirmacao();
  if (mensagem === null) return null;
  return (
    <Dialog
      title={t('dlm_confirm_title')}
      size="narrow"
      onClose={() => responderConfirmacao(false)}
      footer={<Rodape onCancelar={() => responderConfirmacao(false)} onOk={() => responderConfirmacao(true)} rotuloOk={t('dlm_confirm_ok')} />}
    >
      <Aviso nivel="erro">{mensagem}</Aviso>
    </Dialog>
  );
}
