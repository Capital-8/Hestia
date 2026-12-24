/**
 * O que já aconteceu com o código atual do assistente local: se ele chegou a conectar e quando fez o último pedido.
 * Guardado junto do código (mesmo armazenamento) para o estado continuar certo depois de reabrir o programa.
 */

import { create } from 'zustand';
import type { AssistenteStorage } from './assistenteLocal.ts';

export interface HistoricoAssistente {
  readonly conectou: boolean;
  readonly ultimoPedido: number | null;
}

export const ASSISTENTE_HISTORICO_KEY = 'hestia.assistente.historico';
const VAZIO: HistoricoAssistente = { conectou: false, ultimoPedido: null };

export const useHistoricoAssistente = create<HistoricoAssistente>(() => VAZIO);

let armazenamento: AssistenteStorage | null = null;

/** Aponta para onde o código fica e relê o que estava guardado. */
export function carregarHistoricoAssistente(storage: AssistenteStorage | null): void {
  armazenamento = storage;
  try {
    const bruto = storage?.getItem(ASSISTENTE_HISTORICO_KEY);
    const valor = bruto ? (JSON.parse(bruto) as Partial<HistoricoAssistente>) : null;
    useHistoricoAssistente.setState({
      conectou: valor?.conectou === true,
      ultimoPedido: typeof valor?.ultimoPedido === 'number' ? valor.ultimoPedido : null,
    });
  } catch {
    useHistoricoAssistente.setState(VAZIO);
  }
}

function guardar(parte: Partial<HistoricoAssistente>): void {
  useHistoricoAssistente.setState(parte);
  const { conectou, ultimoPedido } = useHistoricoAssistente.getState();
  try {
    armazenamento?.setItem(ASSISTENTE_HISTORICO_KEY, JSON.stringify({ conectou, ultimoPedido }));
  } catch {
    // Sem armazenamento, vale só nesta abertura.
  }
}

export const registrarConexaoAssistente = (): void => guardar({ conectou: true });

/** Cada pedido do assistente; sem código ligado (armazenamento não apontado) não há o que registrar. */
export function registrarPedidoAssistente(agora: number = Date.now()): void {
  if (armazenamento) guardar({ conectou: true, ultimoPedido: agora });
}

/** "Desligar" ou código novo: o histórico era do código antigo. */
export function esquecerHistoricoAssistente(): void {
  try {
    armazenamento?.removeItem(ASSISTENTE_HISTORICO_KEY);
  } catch {
    // Nada a limpar.
  }
  useHistoricoAssistente.setState(VAZIO);
}
