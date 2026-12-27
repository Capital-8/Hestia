/** Validação do envelope `chat.send` (o app já trunca, mas o bridge não confia na rede). */

import {
  CHAT_LIMITS,
  type ChatImage,
  type ChatMessage,
  type ChatSendRequest,
} from '../../../packages/action-api/src/chat.ts';
import { ActionError } from '../../../packages/action-api/src/types.ts';

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export function parseChatSendRequest(valor: unknown): ChatSendRequest {
  if (!isRecord(valor)) throw new ActionError('invalid_params', '"params" de chat.send deve ser objeto');
  const threadId = valor.threadId;
  if (typeof threadId !== 'string' || threadId.length === 0 || threadId.length > 128) {
    throw new ActionError('invalid_params', '"threadId" deve ter 1..128 caracteres');
  }
  const projectId = typeof valor.projectId === 'string' ? valor.projectId : '';
  if (!Array.isArray(valor.messages)) throw new ActionError('invalid_params', '"messages" deve ser lista');
  const messages = valor.messages.map((item, indice) => parseMessage(item, indice));
  return { threadId, projectId, messages };
}

function parseMessage(item: unknown, indice: number): ChatMessage {
  if (!isRecord(item)) throw new ActionError('invalid_params', `mensagem ${indice} não é objeto`);
  const role = item.role;
  if (role !== 'system' && role !== 'user' && role !== 'assistant') {
    throw new ActionError('invalid_params', `mensagem ${indice}: "role" inválido`);
  }
  if (typeof item.text !== 'string') throw new ActionError('invalid_params', `mensagem ${indice}: "text" deve ser texto`);
  const id = typeof item.id === 'string' && item.id ? item.id : `m${indice}`;
  const at = typeof item.at === 'number' && Number.isFinite(item.at) ? item.at : Date.now();
  const images = parseImages(item.images, indice);
  return { id, role, text: item.text, at, ...(images === undefined ? {} : { images }) };
}

function parseImages(valor: unknown, indice: number): readonly ChatImage[] | undefined {
  if (valor === undefined) return undefined;
  if (!Array.isArray(valor)) throw new ActionError('invalid_params', `mensagem ${indice}: "images" deve ser lista`);
  if (valor.length > CHAT_LIMITS.maxImages) {
    throw new ActionError('invalid_params', `mensagem ${indice}: máximo de ${CHAT_LIMITS.maxImages} imagens`);
  }
  return valor.map((imagem, i) => {
    if (!isRecord(imagem) || imagem.mime !== 'image/png' || typeof imagem.base64 !== 'string') {
      throw new ActionError('invalid_params', `mensagem ${indice}, imagem ${i}: precisa de mime "image/png" e base64`);
    }
    if (imagem.base64.length > CHAT_LIMITS.maxImageBase64) {
      throw new ActionError('invalid_params', `mensagem ${indice}, imagem ${i}: base64 acima do limite`);
    }
    return {
      mime: 'image/png' as const,
      base64: imagem.base64,
      ...(typeof imagem.width === 'number' ? { width: imagem.width } : {}),
      ...(typeof imagem.height === 'number' ? { height: imagem.height } : {}),
      ...(typeof imagem.caption === 'string' && imagem.caption.trim() ? { caption: imagem.caption.trim().slice(0, 200) } : {}),
    };
  });
}
