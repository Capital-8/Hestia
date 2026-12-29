/**
 * Aviso flutuante de pedido pendente: fica por cima de menus e janelas e aparece com o painel fechado, para um pedido
 * de alteração nunca vencer sem a pessoa saber.
 */

import { useLayoutEffect, useRef, useState, type ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { useChat } from '../../chat/store.ts';
import { useT } from '../../editor/i18n.ts';
import { Botao, vars } from '../kit/index.ts';
import { Cartao } from './ChatGravacao.tsx';
import { useLinhasDoPedido } from './textoPedido.ts';
import { useVagaPedido } from './vagaPedido.ts';
import './chatPanel.css';

export function PedidoExterno(): ReactElement | null {
  const { t } = useT();
  const linhas = useLinhasDoPedido();
  const externo = useChat((st) => st.propostaExterna);
  // O cartão do chat com chave fica no painel; com o painel fechado, sobe para cá.
  const escondido = useChat((st) => (st.painelAberto ? null : st.proposta));
  const vencido = useChat((st) => st.avisoVencido);
  const pedido = externo ?? escondido;
  const vaga = useVagaPedido((st) => st.vaga);
  const caixa = useRef<HTMLDivElement>(null);
  const [lugar, setLugar] = useState<Record<`--${string}`, string | number | undefined>>({});
  // Com o painel aberto o cartão ocupa a vaga dele; continua num portal para ficar acima dos menus.
  useLayoutEffect(() => {
    const medir = (): void => {
      const altura = caixa.current?.offsetHeight ?? 0;
      if (altura !== useVagaPedido.getState().altura) useVagaPedido.setState({ altura });
      const r = vaga?.isConnected ? vaga.getBoundingClientRect() : null;
      const novo = r
        ? { '--left': `${r.left}px`, '--top': `${r.top}px`, '--width': `${r.width}px`, '--right': 'auto', '--bottom': 'auto' }
        : {};
      setLugar((atual) => (JSON.stringify(atual) === JSON.stringify(novo) ? atual : novo));
    };
    medir();
    if (typeof window === 'undefined' || typeof ResizeObserver === 'undefined') return undefined;
    const observador = new ResizeObserver(medir);
    for (const alvo of [vaga, vaga?.parentElement, caixa.current]) if (alvo) observador.observe(alvo);
    window.addEventListener('resize', medir);
    return () => {
      observador.disconnect();
      window.removeEventListener('resize', medir);
    };
  });
  if ((!pedido && !vencido) || typeof document === 'undefined') return null;
  return createPortal(
    <div ref={caixa} style={vars(lugar)} className="chat-flutuante">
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
