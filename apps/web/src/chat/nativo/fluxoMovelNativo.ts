/**
 * Ligações finas do fluxo compartilhado de móveis (`cicloRefinoMovel.ts`) para o transporte nativo (Tauri).
 * Não duplica a lógica do ciclo: apenas adapta `PortaTauriIa` e `portasLocais`.
 */

import {
  executarBuscaReferenciaNoProvedor,
  mensagemDeReferenciasAtivas,
  type ChatEvent,
  type ChatImage,
  type ChatMovelStage,
  type ChatReferenceCard,
  type ChatSendRequest,
  type ControladorConsentimentoBusca,
  type EstadoMovelTurno,
  type JsonValue,
  type WireMessage,
} from '@hestia/action-api';
import type { ChatInfo } from '../types.ts';
import type { PortaTauriIa } from './portaTauri.ts';

export function extrairContextoUsuarioMovel(request: ChatSendRequest): {
  readonly pedido: string;
  readonly imagens: readonly ChatImage[];
} {
  for (let i = request.messages.length - 1; i >= 0; i--) {
    const m = request.messages[i];
    if (m && m.role === 'user') {
      return { pedido: m.text, imagens: m.images ?? [] };
    }
  }
  return { pedido: '', imagens: [] };
}

export function anexarReferenciasAtivas(
  mensagens: readonly WireMessage[],
  card: ChatReferenceCard | null,
  temVisao: boolean,
): readonly WireMessage[] {
  const msgRef = mensagemDeReferenciasAtivas(card, temVisao);
  return msgRef ? [...mensagens, msgRef] : mensagens;
}

export function criarBuscarReferenciaNativo(opts: {
  readonly porta: PortaTauriIa;
  readonly info: ChatInfo;
  readonly threadId: string;
  readonly consentimento: ControladorConsentimentoBusca;
  readonly estado: EstadoMovelTurno;
  readonly emit: (event: ChatEvent) => void;
  readonly signal: AbortSignal;
}) {
  const chamarJson = opts.porta.chamarJson
    ? (body: Record<string, unknown>) => opts.porta.chamarJson!(body)
    : null;
  const buscarImagem = opts.porta.buscarImagemSegura
    ? (url: string) => opts.porta.buscarImagemSegura!(url)
    : undefined;
  return async (pedido: {
    readonly fabricante?: string;
    readonly modelo?: string;
    readonly ano?: string;
    readonly tipoPeca: string;
  }): Promise<JsonValue> => {
    const res = await executarBuscaReferenciaNoProvedor({
      pedido,
      baseUrl: opts.info.baseUrl ?? '',
      model: opts.info.model,
      providerLabel: opts.info.provider ?? opts.info.host ?? 'provedor',
      threadId: opts.threadId,
      consentimento: opts.consentimento,
      emit: opts.emit,
      signal: opts.signal,
      chamarJson,
      ...(buscarImagem ? { buscarImagem } : {}),
      aoAtualizarCartao: (card) => {
        opts.estado.referencias = card;
      },
    });
    return {
      ...res.resultado,
      ...(res.visualCaptures.length > 0 ? { visualCaptures: res.visualCaptures } : {}),
    } as unknown as JsonValue;
  };
}

export type EtapaComImagem = (dados: {
  readonly stage: ChatMovelStage;
  readonly title: string;
  readonly summary?: string;
  readonly diffsMm?: readonly import('@hestia/action-api').ChatDiffMedida[];
  readonly image?: ChatImage;
}) => Promise<{ readonly stageId: string; readonly decisao: import('@hestia/action-api').ChatStageDecision }>;
