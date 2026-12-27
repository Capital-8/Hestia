import type { JsonValue } from './types.ts';
import type {
  ChatDiffMedida,
  ChatMovelStage,
  ChatReferenceCard,
  ChatRefinementRound,
} from './chatMovel.ts';

export * from './chatMovel.ts';

/**
 * Contrato do chat nativo do Hestia (fase 2, docs/ia/PLANO.md).
 *
 * O Hestia guarda a conversa e desenha o painel; o bridge (`tools/hestia-mcp`) é o único que fala com o modelo
 * (rede/chave). O transporte é o mesmo WS 1.2 já usado pelo agente: `chat.info`, `chat.send`, `chat.cancel` e o
 * evento `chat.event` empurrado pelo bridge. Sem HTML/markdown cru: o painel renderiza texto simples.
 */

export const CHAT_LIMITS = {
  /** Mensagens por pedido (histórico enviado ao modelo). */
  maxMessages: 200,
  /** Caracteres por mensagem. */
  maxMessageChars: 20_000,
  /** Caracteres no pedido inteiro. */
  maxRequestChars: 200_000,
  /** Imagens anexadas a uma mensagem. */
  maxImages: 8,
  /** Base64 de uma imagem (PNG). */
  maxImageBase64: 4_000_000,
  /** Tamanho do texto acumulado de uma resposta em streaming. */
  maxReplyChars: 100_000,
} as const;

export type ChatRole = 'system' | 'user' | 'assistant';

export interface ChatImage {
  readonly mime: 'image/png';
  /** PNG em base64, sem prefixo `data:`. */
  readonly base64: string;
  readonly width?: number;
  readonly height?: number;
  /** Legenda curta exibida junto da imagem na conversa (aditivo; ausente em conversas antigas). */
  readonly caption?: string;
}

export interface ChatMessage {
  readonly id: string;
  readonly role: ChatRole;
  readonly text: string;
  /** Milissegundos desde a época. */
  readonly at: number;
  readonly images?: readonly ChatImage[];
}

/** Conversa persistida pelo app (IndexedDB), uma por projeto no MVP. */
export interface ChatThread {
  readonly id: string;
  readonly projectId: string;
  readonly title: string;
  readonly messages: readonly ChatMessage[];
  readonly updatedAt: number;
}

export interface ChatInfo {
  /** O bridge tem provedor configurado? Sem isso, o painel explica como configurar. */
  readonly configured: boolean;
  readonly model: string;
  /** Host do provedor (sem chave), só para diagnóstico. */
  readonly host?: string;
  /** URL base atual do bridge (não é segredo): o painel lista os modelos dela sem pedir chave. */
  readonly baseUrl?: string;
  /** O bridge já tem uma chave (ambiente ou painel) válida para `baseUrl`? A chave em si nunca sai do bridge. */
  readonly keyOnBridge?: boolean;
  /** Nome amigável do provedor quando `baseUrl` é um dos conhecidos (ex.: `OpenRouter`). */
  readonly provider?: string;
  /** "Confirmar antes de aplicar" está ligado no bridge (padrão: sim)? */
  readonly confirmBeforeApply?: boolean;
  /** O modelo configurado aceita imagens? Ausente = o host decide pelo identificador. */
  readonly vision?: boolean;
  /** O provedor + modelo atual suporta busca na internet confirmada por documentação oficial? */
  readonly webSearchSupported?: boolean;
  /** Endereço da documentação oficial consultada para o suporte de busca do provedor. */
  readonly webSearchDocUrl?: string;
  /** Preferência "pedir confirmação nas etapas" do fluxo de móveis (desligada por padrão). */
  readonly confirmStages?: boolean;
  /** Preferência de permitir busca na internet pelo provedor. */
  readonly webSearchEnabled?: boolean;
  /** Preferência de revisão visual em chamada separada. */
  readonly separateReviewEnabled?: boolean;
}

/** Captura da conferência visual automática ou do móvel devolvida ao modelo e ao histórico. */
export interface ChatVisualCapture {
  readonly kind: 'plan' | '3d' | 'section' | 'movel' | 'comparacao';
  readonly label: string;
  readonly image: ChatImage;
}

export interface ChatSendRequest {
  readonly threadId: string;
  readonly projectId: string;
  /** Histórico já truncado pelo app (limites acima). */
  readonly messages: readonly ChatMessage[];
  /** Cartão de referências editado pela pessoa (itens removidos não vão à IA). */
  readonly referencias?: ChatReferenceCard | null;
}

/**
 * Configuração do provedor enviada pelo painel ao bridge (RPC `chat.configure`).
 * A chave fica só no processo do bridge (memória); o app não a persiste.
 */
export interface ChatConfigureRequest {
  readonly baseUrl: string;
  readonly model: string;
  /** Vazio para provedores locais (Ollama/LM Studio). */
  readonly apiKey?: string;
}

export type ChatConfigureResult = ChatInfo;

/** Um modelo oferecido pelo provedor (`GET /models`). */
export interface ChatModel {
  readonly id: string;
  /** Dono/fornecedor quando o provedor informa (ex.: `openai`). */
  readonly ownedBy?: string;
}

/**
 * Pedido de catálogo. Três formas:
 * - `baseUrl` (+ `apiKey` opcional): lista aquela base; sem `apiKey` usa a chave do bridge SE ela é dessa mesma base;
 * - só `apiKey`: o bridge detecta o provedor entre os conhecidos e lista os modelos que a chave libera;
 * - nada: usa a chave que o bridge já tem (ambiente) na base dela.
 */
export interface ChatModelsRequest {
  readonly baseUrl?: string;
  /** Opcional: Ollama/LM Studio não exigem. */
  readonly apiKey?: string;
}

export interface ChatModelsResult {
  readonly models: readonly ChatModel[];
  /** Base listada/detectada; o painel a usa em `chat.configure` (sem reenviar a chave). */
  readonly baseUrl?: string;
  /** Nome do provedor detectado, quando conhecido. */
  readonly provider?: string;
}

export type ChatCriticSeverity = 'grave' | 'importante' | 'observacao';

export interface ChatCriticFinding {
  readonly regraId: string;
  readonly familia: string;
  readonly nivel: ChatCriticSeverity;
  readonly pavimentoId: string;
  readonly pavimentoNome: string;
  readonly titulo: string;
  readonly mensagem: string;
  readonly sugestao: string;
  readonly elementoIds: readonly string[];
}

export interface ChatCriticFloorSummary {
  readonly pavimentoId: string;
  readonly nome: string;
  readonly nota: number;
  readonly grave: number;
  readonly importante: number;
  readonly observacao: number;
}

export interface ChatCriticReport {
  readonly notaGeral: number;
  readonly grave: number;
  readonly importante: number;
  readonly observacao: number;
  readonly porPavimento: readonly ChatCriticFloorSummary[];
  readonly achados: readonly ChatCriticFinding[];
  readonly rodada?: number;
}

export type ChatOpPedido = 'criar' | 'alterar' | 'mover' | 'excluir';
export const CHAT_TIPOS_PEDIDO = [
  'parede', 'abertura', 'piso', 'laje', 'telhado', 'forro', 'ambiente', 'escada', 'rampa', 'piscina', 'guardacorpo',
  'pilar', 'viga', 'fundacao', 'movel', 'peca', 'nivel', 'circuito', 'prancha', 'outro',
  'tomada', 'interruptor', 'luz', 'aparelho', 'caixa', 'tubo', 'eletroduto', 'duto', 'eletrocalha', 'porta', 'janela',
] as const;
export type ChatTipoPedido = (typeof CHAT_TIPOS_PEDIDO)[number];
export const CHAT_CAMPOS_MUDANCA = [
  'tipo', 'espessura', 'altura', 'largura', 'peitoril', 'nome', 'marca', 'posicao', 'deslocamento', 'comprimento', 'rotacao', 'inclinacao', 'outras',
] as const;
/**
 * Um campo que muda. Comprimentos em metros, ângulos em graus. Em `posicao` (vãos), `de` e `para` são a distância do centro
 * ao `canto` da parede; em `deslocamento`, `leste` e `norte` dizem quanto e para que lado o elemento anda.
 */
export interface ChatMudanca {
  readonly campo: (typeof CHAT_CAMPOS_MUDANCA)[number];
  readonly de?: string | number;
  readonly para?: string | number;
  readonly canto?: 'norte' | 'sul' | 'leste' | 'oeste';
  readonly leste?: number;
  readonly norte?: number;
}
/** Elemento já existente que o pedido altera, move ou apaga. */
export interface ChatAlvo {
  readonly op: Exclude<ChatOpPedido, 'criar'>;
  readonly tipo: ChatTipoPedido;
  /** Componentes e móveis: o nome da família, no lugar da palavra genérica. */
  readonly item?: string;
  readonly nome?: string;
  readonly lugar?: ChatLugarPedido;
  readonly mudancas?: readonly ChatMudanca[];
}
export interface ChatLugarPedido {
  readonly pavimento?: string;
  readonly ambiente?: string;
  readonly parede?: 'norte' | 'sul' | 'leste' | 'oeste';
}
/** Resumo do que um pedido faz, sem texto pronto: cada tela escreve no próprio idioma. */
export interface ChatPedidoDetalhe {
  readonly nome?: string;
  readonly lugar?: ChatLugarPedido;
  readonly itens: readonly { readonly op: ChatOpPedido; readonly tipo: ChatTipoPedido; readonly n: number }[];
  /** Só quando são poucos; acima disso a contagem em `itens` basta. */
  readonly alvos?: readonly ChatAlvo[];
  /** Tamanho e posição de um vão a criar. */
  readonly medidas?: readonly ChatMudanca[];
}
export type ChatResultadoPedido = 'aplicado' | 'recusado' | 'vencido' | 'falhou' | 'desfeito';

export type ChatEvent =
  | { readonly type: 'delta'; readonly threadId: string; readonly text: string }
  | { readonly type: 'done'; readonly threadId: string }
  | { readonly type: 'error'; readonly threadId: string; readonly message: string }
  | {
      readonly type: 'tool';
      readonly threadId: string;
      readonly callId: string;
      readonly name: string;
      readonly status: 'running' | 'done' | 'error';
      readonly detail?: string;
    }
  /** Cartão "Confirmar antes de aplicar": o pedido só grava depois de `chat.decide`. */
  | {
      readonly type: 'proposal';
      readonly threadId: string;
      readonly proposalId: string;
      readonly title: string;
      readonly summary: string;
      readonly detalhe?: ChatPedidoDetalhe;
    }
  /** Fim de um pedido do assistente externo: a tela registra o que aconteceu. */
  | {
      readonly type: 'proposalEnd';
      readonly threadId: string;
      readonly proposalId: string;
      readonly resultado: ChatResultadoPedido;
      readonly title: string;
      readonly summary: string;
      readonly detalhe?: ChatPedidoDetalhe;
    }
  /** Mais um lote do pedido foi gravado (`count` acumulado); habilita "Desfazer este pedido". */
  | { readonly type: 'applied'; readonly threadId: string; readonly count: number }
  /** Resultado da revisão arquitetônica automática sobre o projeto atual. */
  | { readonly type: 'critic'; readonly threadId: string; readonly report: ChatCriticReport }
  /** Resultado de `fluxo.propor` para o painel desenhar a mensagem do Arquiteto e pedir aprovação. */
  | { readonly type: 'fluxograma'; readonly threadId: string; readonly proposta: JsonValue }
  /** Capturas da conferência visual automática ou do móvel (miniaturas ficam no histórico). */
  | { readonly type: 'visual'; readonly threadId: string; readonly captures: readonly ChatVisualCapture[] }
  /** Etapa do fluxo de móveis (referências, volume, peças, final) com confirmação opcional em (a) e (b). */
  | {
      readonly type: 'stage';
      readonly threadId: string;
      readonly stageId: string;
      readonly stage: ChatMovelStage;
      readonly title: string;
      readonly summary?: string;
      readonly awaitingConfirm?: boolean;
      readonly diffsMm?: readonly ChatDiffMedida[];
      readonly image?: ChatImage;
    }
  /** Cartão de referências coletadas na busca ou enviadas pela pessoa. */
  | { readonly type: 'references'; readonly threadId: string; readonly card: ChatReferenceCard }
  /** Registro de uma rodada do controlador de refino autônomo do móvel. */
  | { readonly type: 'refinement'; readonly threadId: string; readonly round: ChatRefinementRound }
  /** Aviso de custo antes do primeiro uso da busca na internet pelo provedor. */
  | {
      readonly type: 'searchConsent';
      readonly threadId: string;
      readonly consentId: string;
      readonly provider: string;
      readonly model: string;
      readonly query: string;
    };

/** Resultado de `chat.undo` (desfazer o pedido) — recusa vem como resultado, não como erro de RPC. */
export type ChatUndoResult =
  | { readonly ok: true; readonly rev: number }
  | { readonly ok: false; readonly code: 'empty' | 'undo_not_mine'; readonly message: string };

/** Nome do evento de servidor→app no WS do agente. */
export const CHAT_EVENT_METHOD = 'chat.event';

/** Trunca o histórico para caber nos limites, preservando a mensagem do sistema e as mais recentes. */
export function fitChatHistory(messages: readonly ChatMessage[]): ChatMessage[] {
  const dentro = messages
    .filter((m) => typeof m.text === 'string' && m.text.length <= CHAT_LIMITS.maxMessageChars)
    .slice(-CHAT_LIMITS.maxMessages);
  let total = 0;
  const saida: ChatMessage[] = [];
  for (let i = dentro.length - 1; i >= 0; i--) {
    const m = dentro[i];
    if (!m) continue;
    if (total + m.text.length > CHAT_LIMITS.maxRequestChars) break;
    total += m.text.length;
    saida.push(m);
  }
  return saida.reverse();
}
