import type { DesenhoSimbolo } from '@hestia/model';

/*
 * Histórico local de desfazer/refazer do editor de símbolos (puro, sem React nem DOM). Cada alteração entra como um
 * passo; o teto limita a memória e descarta os passos mais antigos. Desfazer/refazer devolvem o alvo a reemitir.
 */

export interface HistoricoSimbolo {
  lista: DesenhoSimbolo[];
  indice: number;
}

export const LIMITE_HISTORICO_SIMBOLO = 80;

export function historicoInicial(d: DesenhoSimbolo, limite = LIMITE_HISTORICO_SIMBOLO): HistoricoSimbolo {
  return { lista: [d].slice(-Math.max(1, limite)), indice: 0 };
}

/** Registra um novo desenho depois do passo atual; igual ao atual não cria passo. */
export function historicoAplicar(h: HistoricoSimbolo, novo: DesenhoSimbolo, limite = LIMITE_HISTORICO_SIMBOLO): HistoricoSimbolo {
  const atual = h.lista[h.indice];
  if (novo === atual || (atual !== undefined && JSON.stringify(atual) === JSON.stringify(novo))) return h;
  const base = h.lista.slice(0, h.indice + 1);
  const lista = [...base, novo].slice(-Math.max(1, limite));
  return { lista, indice: lista.length - 1 };
}

/** Desfaz um passo; `null` se já está no início. */
export function historicoDesfazer(h: HistoricoSimbolo): { estado: HistoricoSimbolo; alvo: DesenhoSimbolo } | null {
  if (h.indice <= 0) return null;
  const indice = h.indice - 1;
  const alvo = h.lista[indice];
  return alvo ? { estado: { lista: h.lista, indice }, alvo } : null;
}

/** Refaz um passo; `null` se já está no fim. */
export function historicoRefazer(h: HistoricoSimbolo): { estado: HistoricoSimbolo; alvo: DesenhoSimbolo } | null {
  if (h.indice >= h.lista.length - 1) return null;
  const indice = h.indice + 1;
  const alvo = h.lista[indice];
  return alvo ? { estado: { lista: h.lista, indice }, alvo } : null;
}
