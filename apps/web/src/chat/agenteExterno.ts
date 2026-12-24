/**
 * Canal do assistente externo no painel: cartões de confirmação, registro do que foi decidido e a política.
 * No app instalado o chat fala direto com o provedor; a ponte do assistente externo é um canal à parte.
 */

import type { ChatTransport } from './client.ts';
import { ultimoPasso } from './passos.ts';
import type { ChatState } from './storeTypes.ts';
import type { ChatEvent } from './types.ts';

export const cartaoDe = (evento: Extract<ChatEvent, { type: 'proposal' }>) => ({
  proposalId: evento.proposalId,
  title: evento.title,
  summary: evento.summary,
  ...(evento.detalhe ? { detalhe: evento.detalhe } : {}),
});

export function criarAgenteExterno({ get, set, agora, mensagemDe }: {
  readonly get: () => ChatState;
  readonly set: (parte: Partial<ChatState>) => void;
  readonly agora: () => number;
  readonly mensagemDe: (erro: unknown) => string;
}) {
  let externo: ChatTransport | null = null;
  let cancelar: (() => void) | null = null;
  const falhou = (erro: unknown): void => set({ error: mensagemDe(erro) });

  const registrarFim = (evento: Extract<ChatEvent, { type: 'proposalEnd' }>): void => {
    const { proposalId, resultado, title, summary, detalhe } = evento;
    const passo = resultado === 'aplicado' ? ultimoPasso() : undefined;
    const item = { proposalId, resultado, title, summary, ...(detalhe ? { detalhe } : {}), at: agora(), ...(passo ? { passo } : {}) };
    const { proposta, propostaExterna, atividadeExterna } = get();
    set({
      atividadeExterna: [...atividadeExterna, item].slice(-50),
      ...(proposta?.proposalId === proposalId ? { proposta: null } : {}),
      ...(propostaExterna?.proposalId === proposalId ? { propostaExterna: null } : {}),
      ...(resultado === 'vencido' ? { avisoVencido: item } : {}),
    });
  };

  const vincularAgenteExterno = (novo: ChatTransport | null): void => {
    cancelar?.();
    cancelar = null;
    externo = novo;
    set({ propostaExterna: null });
    if (!novo) return;
    cancelar = novo.onEvent((evento) => {
      // O assistente externo pede confirmação para gravar: sem este cartão o pedido dele fica parado até vencer.
      if (evento.type === 'proposalEnd') registrarFim(evento);
      if (evento.type !== 'proposal') return;
      set({ propostaExterna: cartaoDe(evento), avisoVencido: null, painelAberto: true });
    });
    void novo.policy(get().confirmarAntes).catch(() => undefined);
  };

  const definirPoliticaExterna = (valor: boolean): void => {
    void externo?.policy(valor).catch(falhou);
  };

  const decidirExterno = async (proposalId: string, aplicar: boolean): Promise<void> => {
    set({ propostaExterna: null });
    try {
      await externo?.decide(proposalId, aplicar);
    } catch (erro) {
      falhou(erro);
    }
  };

  return { registrarFim, vincularAgenteExterno, definirPoliticaExterna, decidirExterno };
}
