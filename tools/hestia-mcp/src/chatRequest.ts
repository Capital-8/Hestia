/** Validação do envelope `chat.send` (o app já trunca, mas o bridge não confia na rede). */

import {
  CHAT_LIMITS,
  CHAT_REFERENCE_BADGES,
  type ChatImage,
  type ChatMessage,
  type ChatReferenceCard,
  type ChatReferenceItem,
  type ChatRefThumbnail,
  type ChatSendRequest,
} from '../../../packages/action-api/src/chat.ts';
import { validarUrlExternaSegura } from '../../../packages/action-api/src/chatCore/segurancaUrl.ts';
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
  const referencias = valor.referencias ? parseReferenceCard(valor.referencias) : undefined;
  return { threadId, projectId, messages, ...(referencias !== undefined ? { referencias } : {}) };
}

export function parseReferenceCard(valor: unknown): ChatReferenceCard | null {
  if (!isRecord(valor) || typeof valor.cardId !== 'string' || typeof valor.titulo !== 'string') return null;
  const itensRaw = Array.isArray(valor.itens) ? valor.itens.slice(0, 20) : [];
  const itens: ChatReferenceItem[] = [];
  for (const raw of itensRaw) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.title !== 'string') continue;
    const selo = CHAT_REFERENCE_BADGES.find((b) => b === raw.selo) ?? 'estimado';
    const urlRaw = typeof raw.url === 'string' && validarUrlExternaSegura(raw.url).ok ? raw.url : undefined;
    let thumbnail: ChatRefThumbnail | undefined;
    if (isRecord(raw.thumbnail) && typeof raw.thumbnail.base64 === 'string' && raw.thumbnail.base64.length > 0 && raw.thumbnail.base64.length <= 6_000_000) {
      const m = raw.thumbnail.mime;
      if (m === 'image/png' || m === 'image/jpeg' || m === 'image/webp') {
        thumbnail = {
          mime: m,
          base64: raw.thumbnail.base64,
          ...(typeof raw.thumbnail.caption === 'string' ? { caption: raw.thumbnail.caption.slice(0, 200) } : {}),
        };
      }
    }
    const medidasMm: Record<string, number> = {};
    if (isRecord(raw.medidasMm)) {
      for (const [k, v] of Object.entries(raw.medidasMm)) {
        if (typeof v === 'number' && Number.isFinite(v) && v > 0) medidasMm[k.slice(0, 40)] = v;
      }
    }
    itens.push({
      id: raw.id.slice(0, 80),
      title: raw.title.slice(0, 140),
      ...(typeof raw.fabricante === 'string' ? { fabricante: raw.fabricante.slice(0, 80) } : {}),
      ...(typeof raw.modelo === 'string' ? { modelo: raw.modelo.slice(0, 80) } : {}),
      ...(typeof raw.ano === 'string' ? { ano: raw.ano.slice(0, 20) } : {}),
      ...(typeof raw.tipoPeca === 'string' ? { tipoPeca: raw.tipoPeca.slice(0, 60) } : {}),
      ...(urlRaw ? { url: urlRaw } : {}),
      selo,
      ...(thumbnail ? { thumbnail } : {}),
      ...(typeof raw.semImagem === 'boolean' ? { semImagem: raw.semImagem } : {}),
      ...(Object.keys(medidasMm).length > 0 ? { medidasMm } : {}),
      origem: raw.origem === 'usuario' ? 'usuario' : 'busca',
    });
  }
  const medidasUsadas: Record<string, number> = {};
  if (isRecord(valor.medidasUsadas)) {
    for (const [k, v] of Object.entries(valor.medidasUsadas)) {
      if (typeof v === 'number' && Number.isFinite(v) && v > 0) medidasUsadas[k.slice(0, 40)] = v;
    }
  }
  return {
    cardId: valor.cardId.slice(0, 80),
    titulo: valor.titulo.slice(0, 160),
    itens,
    medidasUsadas,
    ...(typeof valor.semBusca === 'boolean' ? { semBusca: valor.semBusca } : {}),
    ...(typeof valor.motivoSemBusca === 'string' ? { motivoSemBusca: valor.motivoSemBusca.slice(0, 300) } : {}),
  };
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
