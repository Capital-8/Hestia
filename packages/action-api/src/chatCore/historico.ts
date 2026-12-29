/**
 * Economia de tokens no laço de ferramentas: cada rodada reenvia a conversa inteira, então resultados grandes de
 * rodadas passadas (listas de elementos, esquemas) são encurtados. As duas rodadas mais recentes ficam inteiras.
 */

import { CHAT_LIMITS } from '../chat.ts';
import type { ChatContentPart, WireMessage } from './wire.ts';

/** Rodadas de ferramentas mantidas inteiras. */
const RODADAS_INTEIRAS = 2;
/** Teto de um resultado antigo (caracteres). */
export const TETO_RESULTADO_ANTIGO = 500;
const AVISO = '… [resultado antigo encurtado; consulte de novo só se precisar]';
/** Quantas mensagens recentes com imagem seguem inteiras ao provedor. */
export const MENSAGENS_COM_IMAGEM_INTEIRAS = 2;
/** Teto de base64 somado por requisição ao provedor. */
export const TETO_BASE64_REQUISICAO = 6_000_000;
const AVISO_IMAGEM = '[imagem anterior omitida para economizar envio; já exibida na conversa]';

export function encurtarResultadosAntigos(mensagens: readonly WireMessage[]): readonly WireMessage[] {
  let rodadas = 0;
  let corte = 0;
  for (let i = mensagens.length - 1; i >= 0; i--) {
    const m = mensagens[i]!;
    if (m.role === 'assistant' && 'tool_calls' in m && m.tool_calls && ++rodadas === RODADAS_INTEIRAS) {
      corte = i;
      break;
    }
  }
  return mensagens.map((m, i) =>
    i < corte && m.role === 'tool' && typeof m.content === 'string' && m.content.length > TETO_RESULTADO_ANTIGO
      ? { ...m, content: m.content.slice(0, TETO_RESULTADO_ANTIGO - AVISO.length) + AVISO }
      : m,
  );
}

function omitirImagensDaMensagem(mensagem: WireMessage): WireMessage {
  if (!Array.isArray(mensagem.content)) return mensagem;
  const partes: ChatContentPart[] = mensagem.content.map((parte) =>
    parte.type === 'image_url' ? { type: 'text', text: AVISO_IMAGEM } : parte,
  );
  return { ...mensagem, content: partes };
}

/**
 * Evita reenviar todas as imagens antigas a cada turno:
 * - mantém imagens completas apenas nas últimas `manterComImagem` mensagens com imagem;
 * - respeita `tetoBase64` total por requisição e `CHAT_LIMITS.maxImages` por mensagem.
 */
export function compactarImagensAntigas(
  mensagens: readonly WireMessage[],
  opcoes: { readonly manterComImagem?: number; readonly tetoBase64?: number } = {},
): readonly WireMessage[] {
  const manter = Math.max(1, opcoes.manterComImagem ?? MENSAGENS_COM_IMAGEM_INTEIRAS);
  const teto = Math.max(1, opcoes.tetoBase64 ?? TETO_BASE64_REQUISICAO);
  const indicesMantidos = new Set<number>();
  let usadosBase64 = 0;
  let contagemMensagens = 0;

  for (let i = mensagens.length - 1; i >= 0; i--) {
    const m = mensagens[i]!;
    if (!Array.isArray(m.content)) continue;
    const imagens = m.content.filter((p) => p.type === 'image_url');
    if (imagens.length === 0) continue;
    const peso = imagens.reduce((soma, p) => soma + p.image_url.url.length, 0);
    if (contagemMensagens >= manter) continue;
    if (contagemMensagens > 0 && usadosBase64 + peso > teto) continue;
    indicesMantidos.add(i);
    usadosBase64 += peso;
    contagemMensagens += 1;
  }

  return mensagens.map((m, i) => {
    if (!Array.isArray(m.content)) return m;
    const temImagem = m.content.some((p) => p.type === 'image_url');
    if (!temImagem) return m;
    if (!indicesMantidos.has(i)) return omitirImagensDaMensagem(m);
    let vistas = 0;
    const partes: ChatContentPart[] = m.content.map((p) => {
      if (p.type !== 'image_url') return p;
      vistas += 1;
      return vistas <= CHAT_LIMITS.maxImages ? p : { type: 'text', text: AVISO_IMAGEM };
    });
    return { ...m, content: partes };
  });
}
