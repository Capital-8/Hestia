/**
 * Helpers compartilhados entre o transporte nativo e o bridge MCP para o fluxo de móveis:
 * - prepara o payload com `encurtarResultadosAntigos` + `compactarImagensAntigas`;
 * - converte capturas visuais feitas por ferramenta em mensagem `user` (para a IA ver o móvel);
 * - converte o cartão de referências ativas (editado pela pessoa) em mensagem `user` (itens removidos nunca vão);
 * - executa busca de referência pelo provedor configurado e baixa imagens externas com segurança.
 */

import type { ChatEvent, ChatReferenceCard, ChatReferenceItem, ChatVisualCapture } from '../chat.ts';
import {
  ControladorConsentimentoBusca,
  extrairFontesBusca,
  montarCartaoSemBusca,
  montarConsultaBusca,
  montarCorpoBuscaProvedor,
  suporteBuscaDoProvedor,
  type PedidoConsultaBusca,
} from './buscaProvedor.ts';
import { compactarImagensAntigas, encurtarResultadosAntigos } from './historico.ts';
import { tratarComoDadoExterno } from './segurancaUrl.ts';
import { randomHex } from './util.ts';
import type { ChatContentPart, WireMessage } from './wire.ts';

export type BuscarImagemExternaFn = (
  url: string,
) => Promise<
  | { readonly ok: true; readonly mime: 'image/png' | 'image/jpeg' | 'image/webp'; readonly base64: string; readonly urlFinal?: string }
  | { readonly ok: false; readonly motivo: string }
>;

/** Enxuga resultados de texto antigos e imagens antigas antes de cada envio ao provedor. */
export function prepararMensagensParaProvedor(mensagens: readonly WireMessage[]): readonly WireMessage[] {
  return compactarImagensAntigas(encurtarResultadosAntigos(mensagens));
}

/** Constrói mensagem `user` anexando as capturas do turno atual para o modelo com visão enxergar o móvel. */
export function mensagemDeCapturasVisuais(capturas: readonly ChatVisualCapture[]): WireMessage | null {
  if (capturas.length === 0) return null;
  const partes: ChatContentPart[] = [
    {
      type: 'text',
      text: 'Imagens capturadas neste turno (use para conferir proporções, alinhamentos e defeitos):',
    },
  ];
  for (const cap of capturas.slice(0, 8)) {
    partes.push({ type: 'text', text: `[${cap.label}]` });
    partes.push({ type: 'image_url', image_url: { url: `data:${cap.image.mime};base64,${cap.image.base64}` } });
  }
  return { role: 'user', content: partes };
}

/** Converte as referências ATIVAS do cartão (pós-edição/remoção pela pessoa) em contexto para a IA. */
export function mensagemDeReferenciasAtivas(
  card: ChatReferenceCard | null | undefined,
  temVisao: boolean,
): WireMessage | null {
  if (!card) return null;
  const medidas = Object.entries(card.medidasUsadas);
  if (card.itens.length === 0 && medidas.length === 0) return null;
  const linhas: string[] = [`REFERÊNCIAS ATIVAS (${card.titulo}) — itens removidos pelo usuário não constam aqui:`];
  for (const item of card.itens.slice(0, 8)) {
    const info = [item.fabricante, item.modelo, item.ano].filter(Boolean).join(' ');
    const med = item.medidasMm
      ? Object.entries(item.medidasMm).map(([k, v]) => `${k}=${v}mm`).join(', ')
      : '';
    linhas.push(
      `- [${item.selo}/${item.origem}] ${item.title}${info ? ` (${info})` : ''}${item.url ? ` — ${item.url}` : ''}${med ? ` | ${med}` : ''}${item.semImagem && !item.thumbnail ? ' [sem imagem]' : ''}`,
    );
  }
  if (medidas.length > 0) {
    linhas.push(`Medidas usadas (mm): ${medidas.map(([k, v]) => `${k}=${v}`).join(', ')}`);
  }
  const partes: ChatContentPart[] = [
    { type: 'text', text: tratarComoDadoExterno('referencias_ativas', linhas.join('\n'), 2500) },
  ];
  if (temVisao) {
    let anexadas = 0;
    for (const item of card.itens) {
      if (anexadas >= 4) break;
      const thumb = item.thumbnail;
      if (!thumb?.base64) continue;
      partes.push({ type: 'text', text: `[Referência: ${item.title}]` });
      partes.push({ type: 'image_url', image_url: { url: `data:${thumb.mime};base64,${thumb.base64}` } });
      anexadas += 1;
    }
  }
  const p0 = partes[0];
  return { role: 'user', content: partes.length === 1 && p0?.type === 'text' ? p0.text : partes };
}

export async function executarBuscaReferenciaNoProvedor(opts: {
  readonly pedido: PedidoConsultaBusca;
  readonly baseUrl: string;
  readonly model: string;
  readonly providerLabel: string;
  readonly threadId: string;
  readonly consentimento: ControladorConsentimentoBusca;
  readonly emit: (event: ChatEvent) => void;
  readonly signal: AbortSignal;
  /** `null` = transporte sem chamada JSON; recusa ANTES de pedir consentimento de custo. */
  readonly chamarJson: ((body: Record<string, unknown>) => Promise<unknown>) | null;
  readonly buscarImagem?: BuscarImagemExternaFn;
  readonly aoAtualizarCartao?: (card: ChatReferenceCard) => void;
}): Promise<{ readonly resultado: Record<string, unknown>; readonly card: ChatReferenceCard; readonly visualCaptures: readonly ChatVisualCapture[] }> {
  const suporte = suporteBuscaDoProvedor(opts.baseUrl, opts.model);
  const consulta = montarConsultaBusca(opts.pedido);

  if (!opts.chamarJson) {
    const motivo = 'este transporte não possui chamada JSON dedicada para busca na internet';
    const card = montarCartaoSemBusca(opts.pedido, motivo);
    opts.aoAtualizarCartao?.(card);
    opts.emit({ type: 'references', threadId: opts.threadId, card });
    return {
      card,
      visualCaptures: [],
      resultado: {
        disponivel: false,
        motivo: 'sem_busca',
        detalhe: motivo,
        instrucao: 'Avise ao usuário que não há busca disponível e peça uma foto ou ficha técnica e ao menos uma medida real.',
      },
    };
  }
  if (!suporte.suporta) {
    const motivo = suporte.motivo ?? 'este provedor/modelo não tem busca na internet confirmada';
    const card = montarCartaoSemBusca(opts.pedido, motivo);
    opts.aoAtualizarCartao?.(card);
    opts.emit({ type: 'references', threadId: opts.threadId, card });
    return {
      card,
      visualCaptures: [],
      resultado: {
        disponivel: false,
        motivo: 'sem_busca',
        detalhe: motivo,
        instrucao: 'Avise ao usuário que não há busca disponível e peça uma foto ou ficha técnica e ao menos uma medida real.',
      },
    };
  }
  if (!opts.consentimento.buscaAtiva) {
    const motivo = 'busca na internet desligada nas opções';
    const card = montarCartaoSemBusca(opts.pedido, motivo);
    opts.aoAtualizarCartao?.(card);
    opts.emit({ type: 'references', threadId: opts.threadId, card });
    return {
      card,
      visualCaptures: [],
      resultado: {
        disponivel: false,
        motivo: 'desligada',
        instrucao: 'Avise ao usuário que a busca está desligada e peça foto ou ficha técnica e uma medida real.',
      },
    };
  }
  const autorizado = await opts.consentimento.solicitarConsentimento(
    opts.threadId,
    opts.providerLabel,
    opts.model,
    consulta,
    opts.emit,
    opts.signal,
  );
  if (!autorizado) {
    const motivo = 'busca na internet recusada pelo usuário';
    const card = montarCartaoSemBusca(opts.pedido, motivo);
    opts.aoAtualizarCartao?.(card);
    opts.emit({ type: 'references', threadId: opts.threadId, card });
    return {
      card,
      visualCaptures: [],
      resultado: {
        disponivel: false,
        motivo: 'recusada',
        instrucao: 'Avise ao usuário que seguirá sem busca e peça foto ou ficha técnica e ao menos uma medida real.',
      },
    };
  }

  let respostaJson: unknown;
  try {
    const body = montarCorpoBuscaProvedor(suporte, opts.model, consulta);
    respostaJson = await opts.chamarJson(body);
  } catch (erro) {
    const msg = erro instanceof Error ? erro.message : String(erro);
    const card = montarCartaoSemBusca(opts.pedido, msg);
    opts.aoAtualizarCartao?.(card);
    opts.emit({ type: 'references', threadId: opts.threadId, card });
    return {
      card,
      visualCaptures: [],
      resultado: {
        disponivel: false,
        motivo: 'erro',
        detalhe: msg.slice(0, 200),
        instrucao: 'Avise que a busca falhou e peça uma foto ou ficha técnica e uma medida real.',
      },
    };
  }

  const extraido = extrairFontesBusca(respostaJson, opts.pedido);
  const itensComImagem: ChatReferenceItem[] = [];
  const visualCaptures: ChatVisualCapture[] = [];
  let baixadas = 0;

  for (const item of extraido.itens) {
    if (opts.buscarImagem && item.imageUrl && baixadas < 4 && !opts.signal.aborted) {
      const img = await opts.buscarImagem(item.imageUrl);
      if (img.ok) {
        baixadas += 1;
        const caption = `Referência: ${item.title}`;
        itensComImagem.push({
          ...item,
          thumbnail: { mime: img.mime, base64: img.base64, caption },
          semImagem: false,
        });
        if (img.mime === 'image/png') {
          visualCaptures.push({
            kind: 'movel',
            label: caption,
            image: { mime: 'image/png', base64: img.base64, caption },
          });
        }
        continue;
      }
    }
    itensComImagem.push(item);
  }

  const card: ChatReferenceCard = {
    cardId: `card_${randomHex(4)}`,
    titulo: consulta || opts.pedido.tipoPeca,
    itens: itensComImagem,
    medidasUsadas: {},
    ...(itensComImagem.length === 0 ? { semBusca: false, motivoSemBusca: 'a busca não retornou fontes verificáveis' } : {}),
  };
  opts.aoAtualizarCartao?.(card);
  opts.emit({ type: 'references', threadId: opts.threadId, card });
  return {
    card,
    visualCaptures,
    resultado: {
      disponivel: true,
      consulta,
      semFontes: itensComImagem.length === 0,
      fontes: itensComImagem.map((i) => ({
        title: i.title,
        url: i.url,
        selo: i.selo,
        semImagem: !i.thumbnail,
      })),
      dadosExternos: extraido.textoSeguro,
    },
  };
}
