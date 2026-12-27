/**
 * Auxiliares puros das sessões do chat (lista, título) e as duas operações de persistência que o store só delega.
 * Sessão = uma `ChatThread`; um projeto tem várias.
 */

import type { ChatPersistence } from './persistence.ts';
import type { ChatThread } from './types.ts';

/** Linha do seletor de sessões. */
export interface ChatSessaoResumo {
  readonly id: string;
  readonly title: string;
  readonly updatedAt: number;
  readonly mensagens: number;
}

/** O que pertence a UMA conversa aberta (resposta em curso, ferramentas, cartão, desfazer): zera ao trocar de sessão. */
export const CONVERSA_ZERADA = {
  streaming: false,
  error: null,
  tools: [],
  proposta: null,
  fluxograma: null,
  pedidoAplicado: 0,
  avisoDesfazer: null,
  critico: null,
  referencias: null,
  etapaAtual: null,
  rodadasRefino: [],
  consentimentoBusca: null,
} as const;

export const resumoDe = (t: ChatThread): ChatSessaoResumo => ({ id: t.id, title: t.title, updatedAt: t.updatedAt, mensagens: t.messages.length });

/** Título curto a partir da primeira mensagem do humano. */
export function tituloDe(texto: string): string {
  const linha = texto.replace(/\s+/g, ' ').trim();
  return linha.length > 48 ? `${linha.slice(0, 47)}…` : linha || 'Conversa';
}

/** Lista = guardadas + a aberta (se já tem mensagem), sem duplicar, da mais recente para a mais antiga. */
export function juntarSessoes(guardadas: readonly ChatSessaoResumo[], aberta: ChatThread | null): readonly ChatSessaoResumo[] {
  const mapa = new Map(guardadas.map((r) => [r.id, r]));
  if (aberta && aberta.messages.length > 0) mapa.set(aberta.id, resumoDe(aberta));
  else if (aberta) mapa.delete(aberta.id);
  return [...mapa.values()].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Lê UMA sessão do projeto (nunca de outro). `undefined` se não existir ou a leitura falhar. */
export async function lerSessao(persistencia: ChatPersistence, projectId: string, threadId: string): Promise<ChatThread | undefined> {
  try {
    return (await persistencia.list(projectId)).find((t) => t.id === threadId && t.projectId === projectId);
  } catch {
    return undefined;
  }
}

/** Remove placeholder vazio de assistente no fim da lista para nunca persistir bolha "…" órfã. */
export function semPlaceholderVazio(messages: readonly ChatThread['messages'][number][]): ChatThread['messages'] {
  const ultima = messages[messages.length - 1];
  return ultima && ultima.role === 'assistant' && ultima.text === '' ? messages.slice(0, -1) : messages;
}

/** O projeto ganhou outra identidade: passa as sessões guardadas (e a aberta) para ela. Sem armazenamento, não faz nada. */
export async function moverSessoes(
  persistencia: ChatPersistence,
  de: string,
  para: string,
  aberta: () => ChatThread | null,
): Promise<void> {
  try {
    for (const t of await persistencia.list(de)) {
      await persistencia.save({ ...t, projectId: para });
      await persistencia.remove(de, t.id);
    }
    const atual = aberta();
    if (atual) {
      const limpas = semPlaceholderVazio(atual.messages);
      if (limpas.length > 0) await persistencia.save({ ...atual, projectId: para, messages: limpas });
    }
  } catch {
    // Sem armazenamento, a conversa continua na memória.
  }
}
