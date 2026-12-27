/**
 * Ações do store de chat para referências, etapas do móvel, busca e refino autônomo.
 * Separado de `store.ts` para manter os arquivos enxutos (< 420 linhas).
 */

import type { ChatTransport } from './client.ts';
import type { ChatPrefsStorage } from './prefs.ts';
import { salvarMovelPrefs } from './prefs.ts';
import type {
  ChatEvent,
  ChatImage,
  ChatMovelPrefs,
  ChatReferenceItem,
  ChatStageDecision,
} from './types.ts';
import type { ChatState } from './storeTypes.ts';

/** Aplica eventos de móvel/referências/refino/busca; devolve `true` se o evento foi tratado. */
export function aplicarEventoMovel(
  evento: ChatEvent,
  get: () => ChatState,
  set: (patch: Partial<ChatState>) => void,
): boolean {
  if (evento.type === 'stage') {
    set({
      etapaAtual: {
        stageId: evento.stageId,
        stage: evento.stage,
        title: evento.title,
        ...(evento.summary === undefined ? {} : { summary: evento.summary }),
        awaitingConfirm: evento.awaitingConfirm === true,
        ...(evento.diffsMm === undefined ? {} : { diffsMm: evento.diffsMm }),
        ...(evento.image === undefined ? {} : { image: evento.image }),
      },
    });
    return true;
  }
  if (evento.type === 'references') {
    set({ referencias: evento.card });
    return true;
  }
  if (evento.type === 'refinement') {
    const anteriores = get().rodadasRefino.filter((r) => r.rodada !== evento.round.rodada);
    set({ rodadasRefino: [...anteriores, evento.round].sort((a, b) => a.rodada - b.rodada) });
    return true;
  }
  if (evento.type === 'searchConsent') {
    set({
      consentimentoBusca: {
        consentId: evento.consentId,
        provider: evento.provider,
        model: evento.model,
        query: evento.query,
      },
    });
    return true;
  }
  return false;
}

export function criarAcoesMovel(deps: {
  readonly get: () => ChatState;
  readonly set: (patch: Partial<ChatState>) => void;
  readonly prefs: ChatPrefsStorage | null;
  readonly transporte: () => ChatTransport | null;
  readonly mensagemDe: (erro: unknown) => string;
}): Pick<
  ChatState,
  | 'definirMovelPrefs'
  | 'removerReferencia'
  | 'adicionarReferencia'
  | 'decidirEtapa'
  | 'decidirConsentimentoBusca'
  | 'decidirRefino'
> {
  const { get, set, prefs, transporte, mensagemDe } = deps;

  return {
    definirMovelPrefs(patch: Partial<ChatMovelPrefs>) {
      const proximo: ChatMovelPrefs = { ...get().movelPrefs, ...patch };
      set({ movelPrefs: proximo });
      salvarMovelPrefs(prefs, proximo);
      void transporte()?.movelPrefs?.(proximo).catch((erro: unknown) => set({ error: mensagemDe(erro) }));
    },
    removerReferencia(itemId: string) {
      const atual = get().referencias;
      if (!atual) return;
      set({ referencias: { ...atual, itens: atual.itens.filter((i) => i.id !== itemId) } });
    },
    adicionarReferencia(item: ChatReferenceItem) {
      const atual = get().referencias;
      const base = atual ?? {
        cardId: `card_user_${Date.now()}`,
        titulo: item.title,
        itens: [],
        medidasUsadas: {},
      };
      const medidasUsadas = item.medidasMm
        ? { ...base.medidasUsadas, ...item.medidasMm }
        : base.medidasUsadas;
      set({
        referencias: {
          ...base,
          itens: [...base.itens, item].slice(0, 12),
          medidasUsadas,
          semBusca: false,
        },
      });
    },
    async decidirEtapa(stageId: string, decisao: ChatStageDecision) {
      const atual = get().etapaAtual;
      if (atual && atual.stageId === stageId) {
        set({ etapaAtual: { ...atual, awaitingConfirm: false } });
      }
      const canal = transporte();
      if (!canal?.stageDecide) return;
      try {
        await canal.stageDecide(stageId, decisao);
      } catch (erro) {
        set({ error: mensagemDe(erro) });
      }
    },
    async decidirConsentimentoBusca(consentId: string, aceitar: boolean) {
      set({ consentimentoBusca: null });
      if (aceitar) {
        const proximo: ChatMovelPrefs = { ...get().movelPrefs, webSearchConsentAccepted: true };
        set({ movelPrefs: proximo });
        salvarMovelPrefs(prefs, proximo);
      }
      const canal = transporte();
      if (!canal?.searchConsentDecide) return;
      try {
        await canal.searchConsentDecide(consentId, aceitar);
      } catch (erro) {
        set({ error: mensagemDe(erro) });
      }
    },
    async decidirRefino(acao: 'parar' | 'aceitar') {
      const threadId = get().thread?.id;
      const canal = transporte();
      if (!threadId || !canal?.refinoDecide) return;
      try {
        await canal.refinoDecide(threadId, acao);
      } catch (erro) {
        set({ error: mensagemDe(erro) });
      }
    },
  };
}

export function normalizarImagensEnvio(images?: readonly ChatImage[]): ChatImage[] | undefined {
  if (!images || images.length === 0) return undefined;
  return images.filter((i) => i.mime === 'image/png' && i.base64.length > 0).slice(0, 8);
}
