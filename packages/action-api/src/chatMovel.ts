/**
 * Tipos do fluxo de móveis e equipamentos com referências, etapas com imagem e refino autônomo.
 * Mantido em arquivo separado para não inflar `chat.ts`; tudo aqui é aditivo e opcional no contrato.
 */

import type { ChatImage } from './chat.ts';

export const CHAT_MOVEL_STAGES = ['referencias', 'volume', 'pecas', 'final'] as const;
export type ChatMovelStage = (typeof CHAT_MOVEL_STAGES)[number];

export interface ChatDiffMedida {
  readonly nome: string;
  readonly fichaMm: number;
  readonly modeloMm: number;
  readonly diferencaMm: number;
  readonly diferencaPct: number;
}

export const CHAT_REFERENCE_BADGES = ['fabricante', 'outra_fonte', 'estimado'] as const;
export type ChatReferenceBadge = (typeof CHAT_REFERENCE_BADGES)[number];

export interface ChatRefThumbnail {
  readonly mime: 'image/png' | 'image/jpeg' | 'image/webp';
  readonly base64: string;
  readonly width?: number;
  readonly height?: number;
  readonly caption?: string;
}

export interface ChatReferenceItem {
  readonly id: string;
  readonly title: string;
  readonly fabricante?: string;
  readonly modelo?: string;
  readonly ano?: string;
  readonly tipoPeca?: string;
  readonly url?: string;
  readonly imageUrl?: string;
  readonly selo: ChatReferenceBadge;
  readonly thumbnail?: ChatImage | ChatRefThumbnail;
  readonly semImagem?: boolean;
  readonly medidasMm?: Readonly<Record<string, number>>;
  readonly origem: 'busca' | 'usuario';
}

export interface ChatReferenceCard {
  readonly cardId: string;
  readonly titulo: string;
  readonly itens: readonly ChatReferenceItem[];
  readonly medidasUsadas: Readonly<Record<string, number>>;
  readonly semBusca?: boolean;
  readonly motivoSemBusca?: string;
}

export const CHAT_REVIEW_GROUPS = ['silhueta', 'vaosApoios', 'volumes', 'pecas', 'materiais'] as const;
export type ChatReviewGroup = (typeof CHAT_REVIEW_GROUPS)[number];

export type ChatReviewSeverity = 'grave' | 'importante' | 'menor';

export interface ChatReviewDefect {
  readonly gravidade: ChatReviewSeverity;
  readonly grupo: ChatReviewGroup;
  readonly descricao: string;
  readonly correcao?: string;
}

export type ChatReviewScores = Readonly<Record<ChatReviewGroup, number>>;

export type ChatFormaStatus = 'aprovada' | 'reprovada' | 'nao_conferida';

export interface ChatErroFotoMedida {
  readonly foto: string;
  readonly cameraConfiavel: boolean;
  readonly medioMm: number | null;
  readonly maxMm: number | null;
  readonly tamanhoMm?: number;
  readonly medioPct?: number;
  readonly maxPct?: number;
  readonly motivo?: string;
}

export interface ChatDefeitoMedido {
  readonly tipo: string;
  readonly gravidade: number;
  readonly corpo?: string;
  readonly onde: string;
  readonly medida: string;
  readonly sugestao: string;
}

export interface ChatFormaMedida {
  readonly status: ChatFormaStatus;
  readonly tamanhoMm: number;
  readonly limiteMedioPct: number;
  readonly limiteMaxPct: number;
  readonly errosFotos: readonly ChatErroFotoMedida[];
  readonly defeitosMedidos: readonly ChatDefeitoMedido[];
  readonly motivo?: string;
  readonly duracaoMs?: number;
}

export interface ChatRefinementRound {
  readonly rodada: number;
  readonly maxRodadas: number;
  readonly familiaId: string;
  readonly notas?: ChatReviewScores;
  readonly formaMedida?: ChatFormaMedida;
  readonly defeitos: readonly ChatReviewDefect[];
  readonly medidas: readonly ChatDiffMedida[];
  readonly aprovado: boolean;
  readonly naoConferido?: boolean;
  readonly motivoNaoConferido?: string;
  readonly revertidoPara?: number;
  readonly erroReversao?: string;
  readonly motivoParada?: string;
  readonly custoRodadaUsd?: number;
  readonly custoAcumuladoUsd?: number;
  readonly custoEstimado?: boolean;
  readonly decorridoMs?: number;
  readonly priorizarSilhueta?: boolean;
  readonly imagem?: ChatImage;
}

export interface ChatStageDecision {
  readonly confirmado: boolean;
  readonly correcao?: string;
}

export interface ChatMovelPrefs {
  readonly confirmStages: boolean;
  readonly webSearchEnabled: boolean;
  readonly webSearchConsentAccepted: boolean;
  readonly separateReviewEnabled: boolean;
  readonly maxRounds: number;
  readonly maxCostUsd: number;
}

export const CHAT_MOVEL_PREFS_DEFAULT: ChatMovelPrefs = {
  confirmStages: false,
  webSearchEnabled: true,
  webSearchConsentAccepted: false,
  separateReviewEnabled: true,
  maxRounds: 3,
  maxCostUsd: 1.0,
};
