import type { ReactElement } from 'react';
import { useChatI18n } from '../../chat/i18n.ts';
import { useChat } from '../../chat/store.ts';
import { Alternar, Botao } from '../kit/index.ts';

/*
 * Controles de gravação do assistente:
 *  - cartão "Aplicar / Descartar" (quando "Confirmar antes de aplicar" está ligado e o assistente quer gravar);
 *  - alternância "Confirmar antes de aplicar" (ligada por padrão);
 *  - "Desfazer este pedido": o pedido inteiro é UM passo de Desfazer no projeto.
 */

export function CartaoProposta(): ReactElement | null {
  const s = useChatI18n();
  const proposta = useChat((st) => st.proposta ?? st.propostaExterna);
  if (!proposta) return null;
  return (
    <div role="alertdialog" aria-label={s.proposalAria} className="chat-proposta">
      <div className="chat-proposta-tit">{s.proposalTitle}</div>
      <div className="chat-proposta-res">
        {proposta.title}
        {proposta.summary ? ` — ${proposta.summary}` : ''}
      </div>
      <div className="chat-proposta-dica">{s.proposalHint}</div>
      <div className="chat-row">
        <Botao variante="primary" onClick={() => void useChat.getState().decidir(true)}>
          {s.apply}
        </Botao>
        <Botao variante="small" onClick={() => void useChat.getState().decidir(false)}>
          {s.discard}
        </Botao>
      </div>
    </div>
  );
}

export function ControlesDeGravacao({ conectado }: { readonly conectado: boolean }): ReactElement {
  const s = useChatI18n();
  const confirmar = useChat((st) => st.confirmarAntes);
  const aplicado = useChat((st) => st.pedidoAplicado);
  const streaming = useChat((st) => st.streaming);
  const desfazendo = useChat((st) => st.desfazendo);
  const aviso = useChat((st) => st.avisoDesfazer);
  return (
    <div className="chat-col">
      <Alternar checked={confirmar} onChange={(v) => useChat.getState().definirConfirmar(v)}>
        {s.confirmBeforeApply}
      </Alternar>
      {aplicado > 0 && !streaming ? (
        <div className="chat-row">
          <Botao
            variante="small"
            disabled={!conectado || desfazendo}
            onClick={() => void useChat.getState().desfazerPedido()}
          >
            {desfazendo ? s.undoing : s.undoRequest}
          </Botao>
          <span className="chat-legenda">{s.batchesApplied(aplicado)}</span>
        </div>
      ) : null}
      {aviso ? (
        <div role="status" className="chat-legenda">
          {aviso}
        </div>
      ) : null}
    </div>
  );
}
