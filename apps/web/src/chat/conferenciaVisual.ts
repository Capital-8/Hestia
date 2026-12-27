/**
 * Apoio do painel de chat à conferência visual automática: anexa as miniaturas capturadas ao histórico.
 */

import { CHAT_LIMITS, type ChatEvent, type ChatMessage, type ChatThread } from './types.ts';

type EventoVisual = Extract<ChatEvent, { readonly type: 'visual' }>;

/** Devolve as mensagens com as capturas anexadas à última resposta do assistente, ou `null` se não houver o que anexar. */
export function anexarCapturasVisuais(
  evento: EventoVisual,
  messages: readonly ChatMessage[],
): readonly ChatMessage[] | null {
  const imagens = evento.captures
    .map((captura) => ({
      ...captura.image,
      ...(captura.image.caption ?? captura.label ? { caption: (captura.image.caption ?? captura.label).slice(0, 160) } : {}),
    }))
    .slice(0, CHAT_LIMITS.maxImages);
  if (imagens.length === 0) return null;
  let indice = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i]?.role === 'assistant') {
      indice = i;
      break;
    }
  }
  const alvo = indice >= 0 ? messages[indice] : undefined;
  if (!alvo) return null;
  const combinadas = [...(alvo.images ?? []), ...imagens].slice(-CHAT_LIMITS.maxImages);
  return messages.map((m, i) => (i === indice ? { ...m, images: combinadas } : m));
}

/** Aplica o evento visual no rascunho aberto: só durante a resposta e se houver imagem válida. */
export function aplicarEventoVisual(
  evento: EventoVisual,
  streaming: boolean,
  thread: ChatThread,
  trocar: (thread: ChatThread, messages: readonly ChatMessage[], salvar: boolean) => void,
): void {
  if (!streaming) return;
  const messages = anexarCapturasVisuais(evento, thread.messages);
  if (messages) trocar(thread, messages, false);
}
