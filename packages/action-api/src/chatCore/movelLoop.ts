/**
 * Helpers compartilhados entre o transporte nativo e o bridge MCP para o fluxo de móveis:
 * - prepara o payload com `encurtarResultadosAntigos` + `compactarImagensAntigas`;
 * - converte capturas visuais feitas por ferramenta em mensagem `user` (para a IA ver o móvel);
 * - executa uma chamada isolada de busca de referência pelo provedor configurado.
 */

import type { ChatEvent, ChatReferenceCard, ChatVisualCapture } from '../chat.ts';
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
import { randomHex } from './util.ts';
import type { ChatContentPart, WireMessage } from './wire.ts';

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
    partes.push({ type: 'image_url', image_url: { url: `data:image/png;base64,${cap.image.base64}` } });
  }
  return { role: 'user', content: partes };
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
  readonly chamarJson: (body: Record<string, unknown>) => Promise<unknown>;
}): Promise<Record<string, unknown>> {
  const suporte = suporteBuscaDoProvedor(opts.baseUrl, opts.model);
  const consulta = montarConsultaBusca(opts.pedido);

  if (!suporte.suporta) {
    const motivo = suporte.motivo ?? 'este provedor/modelo não tem busca na internet confirmada';
    opts.emit({ type: 'references', threadId: opts.threadId, card: montarCartaoSemBusca(opts.pedido, motivo) });
    return {
      disponivel: false,
      motivo: 'sem_busca',
      detalhe: motivo,
      instrucao: 'Avise ao usuário que não há busca disponível e peça uma foto ou ficha técnica e ao menos uma medida real.',
    };
  }
  if (!opts.consentimento.buscaAtiva) {
    const motivo = 'busca na internet desligada nas opções';
    opts.emit({ type: 'references', threadId: opts.threadId, card: montarCartaoSemBusca(opts.pedido, motivo) });
    return {
      disponivel: false,
      motivo: 'desligada',
      instrucao: 'Avise ao usuário que a busca está desligada e peça foto ou ficha técnica e uma medida real.',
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
    opts.emit({ type: 'references', threadId: opts.threadId, card: montarCartaoSemBusca(opts.pedido, motivo) });
    return {
      disponivel: false,
      motivo: 'recusada',
      instrucao: 'Avise ao usuário que seguirá sem busca e peça foto ou ficha técnica e ao menos uma medida real.',
    };
  }

  let respostaJson: unknown;
  try {
    const body = montarCorpoBuscaProvedor(suporte, opts.model, consulta);
    respostaJson = await opts.chamarJson(body);
  } catch (erro) {
    const msg = erro instanceof Error ? erro.message : String(erro);
    opts.emit({ type: 'references', threadId: opts.threadId, card: montarCartaoSemBusca(opts.pedido, msg) });
    return {
      disponivel: false,
      motivo: 'erro',
      detalhe: msg.slice(0, 200),
      instrucao: 'Avise que a busca falhou e peça uma foto ou ficha técnica e uma medida real.',
    };
  }

  const extraido = extrairFontesBusca(respostaJson, opts.pedido);
  const card: ChatReferenceCard = {
    cardId: `card_${randomHex(4)}`,
    titulo: consulta || opts.pedido.tipoPeca,
    itens: extraido.itens,
    medidasUsadas: {},
    ...(extraido.itens.length === 0 ? { semBusca: false, motivoSemBusca: 'a busca não retornou fontes verificáveis' } : {}),
  };
  opts.emit({ type: 'references', threadId: opts.threadId, card });
  return {
    disponivel: true,
    consulta,
    semFontes: extraido.itens.length === 0,
    fontes: extraido.itens.map((i) => ({ title: i.title, url: i.url, selo: i.selo, semImagem: true })),
    dadosExternos: extraido.textoSeguro,
  };
}
