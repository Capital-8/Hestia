/**
 * Aviso flutuante de pedido pendente: fica por cima de menus e janelas e aparece com o painel fechado, para um pedido
 * de alteração nunca vencer sem a pessoa saber.
 */

import { type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useChat } from '../../chat/store.ts';
import { useT } from '../../editor/i18n.ts';
import { Botao } from '../kit/index.ts';
import { Cartao } from './ChatGravacao.tsx';
import { useLinhasDoPedido } from './textoPedido.ts';
import './chatPanel.css';

export function PedidoExterno(): ReactElement | null {
  const { t } = useT();
  const linhas = useLinhasDoPedido();
  const externo = useChat((st) => st.propostaExterna);
  // O cartão do chat com chave fica no painel; com o painel fechado, sobe para cá.
  const escondido = useChat((st) => (st.painelAberto ? null : st.proposta));
  const vencido = useChat((st) => st.avisoVencido);
  const pedido = externo ?? escondido;
  if ((!pedido && !vencido) || typeof document === 'undefined') return null;
  return createPortal(
    <div className="chat-flutuante">
      {pedido ? (
        <Cartao pedido={pedido} externo={pedido === externo} />
      ) : vencido ? (
        <div role="alert" className="chat-proposta">
          <div className="chat-proposta-tit">{t('ia_pedido_vencido_aviso')}</div>
          <div className="chat-proposta-res">
            {linhas(vencido).map((linha) => (
              <div key={linha}>{linha}</div>
            ))}
          </div>
          <Botao variante="small" onClick={() => useChat.getState().dispensarAvisoVencido()}>
            {t('ia_pedido_entendi')}
          </Botao>
        </div>
      ) : null}
    </div>,
    document.body,
  );
}
