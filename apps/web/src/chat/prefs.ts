/**
 * Lembrança do provedor no app: **só** URL base e modelo.
 *
 * A chave nunca entra aqui (nem em IndexedDB, nem no localStorage): ela vai do painel ao bridge uma vez por loopback e
 * fica só na memória do processo do bridge. Armazenamento indisponível ou corrompido vira "nada lembrado".
 */

export interface ChatPrefsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ProvedorLembrado {
  readonly baseUrl: string;
  readonly model: string;
}

const CHAVE = 'hestia.chat.provedor';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `localStorage` só no navegador; em Node (testes) não toca em nada. */
export function armazenamentoDePrefs(): ChatPrefsStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function lerProvedor(storage: ChatPrefsStorage | null): ProvedorLembrado | null {
  if (!storage) return null;
  try {
    const bruto = storage.getItem(CHAVE);
    if (!bruto) return null;
    const v: unknown = JSON.parse(bruto);
    if (!isRecord(v) || typeof v.baseUrl !== 'string' || typeof v.model !== 'string') return null;
    return { baseUrl: v.baseUrl.slice(0, 500), model: v.model.slice(0, 120) };
  } catch {
    return null;
  }
}

export function salvarProvedor(storage: ChatPrefsStorage | null, provedor: ProvedorLembrado): void {
  if (!storage) return;
  try {
    storage.setItem(CHAVE, JSON.stringify({ baseUrl: provedor.baseUrl.slice(0, 500), model: provedor.model.slice(0, 120) }));
  } catch {
    // Cota cheia ou modo privado: o painel segue sem lembrar; nada da chave passa por aqui.
  }
}

import { clampLarguraChat } from './layoutPainel.ts';

const CHAVE_CONFIRMAR = 'hestia.chat.confirmarAntes';
const CHAVE_CONFERIR_VISUAL = 'hestia.chat.conferirVisual';
const CHAVE_LARGURA = 'hestia.chat.largura';

/** "Confirmar antes de aplicar": ligado por padrão; só `'0'` desliga. */
export function lerConfirmarAntes(storage: ChatPrefsStorage | null): boolean {
  try {
    return storage?.getItem(CHAVE_CONFIRMAR) !== '0';
  } catch {
    return true;
  }
}

export function salvarConfirmarAntes(storage: ChatPrefsStorage | null, valor: boolean): void {
  try {
    storage?.setItem(CHAVE_CONFIRMAR, valor ? '1' : '0');
  } catch {
    // Sem armazenamento, o painel só não lembra a escolha.
  }
}

/** "Conferir visualmente ao terminar": ligado por padrão; só `'0'` desliga. */
export function lerConferirVisual(storage: ChatPrefsStorage | null): boolean {
  try {
    return storage?.getItem(CHAVE_CONFERIR_VISUAL) !== '0';
  } catch {
    return true;
  }
}

export function salvarConferirVisual(storage: ChatPrefsStorage | null, valor: boolean): void {
  try {
    storage?.setItem(CHAVE_CONFERIR_VISUAL, valor ? '1' : '0');
  } catch {
    // Sem armazenamento, o painel só não lembra a escolha.
  }
}

export function lerLarguraPainel(storage: ChatPrefsStorage | null): number {
  try {
    const bruto = storage?.getItem(CHAVE_LARGURA);
    return bruto ? clampLarguraChat(Number(bruto)) : clampLarguraChat(NaN);
  } catch {
    return clampLarguraChat(NaN);
  }
}

export function salvarLarguraPainel(storage: ChatPrefsStorage | null, largura: number): void {
  try {
    storage?.setItem(CHAVE_LARGURA, String(clampLarguraChat(largura)));
  } catch {
    // Sem armazenamento, a largura segue apenas na sessão atual.
  }
}

import { CHAT_MOVEL_PREFS_DEFAULT, type ChatMovelPrefs } from './types.ts';

const CHAVE_MOVEL_PREFS = 'hestia.chat.movelPrefs';

export function lerMovelPrefs(storage: ChatPrefsStorage | null): ChatMovelPrefs {
  try {
    const bruto = storage?.getItem(CHAVE_MOVEL_PREFS);
    if (!bruto) return CHAT_MOVEL_PREFS_DEFAULT;
    const v: unknown = JSON.parse(bruto);
    if (!isRecord(v)) return CHAT_MOVEL_PREFS_DEFAULT;
    const maxRounds =
      typeof v.maxRounds === 'number' && Number.isFinite(v.maxRounds)
        ? Math.max(1, Math.min(8, Math.floor(v.maxRounds)))
        : CHAT_MOVEL_PREFS_DEFAULT.maxRounds;
    const maxCostUsd =
      typeof v.maxCostUsd === 'number' && Number.isFinite(v.maxCostUsd) && v.maxCostUsd >= 0.01
        ? Math.min(100, Math.round(v.maxCostUsd * 100) / 100)
        : CHAT_MOVEL_PREFS_DEFAULT.maxCostUsd;
    return {
      confirmStages: typeof v.confirmStages === 'boolean' ? v.confirmStages : CHAT_MOVEL_PREFS_DEFAULT.confirmStages,
      webSearchEnabled: typeof v.webSearchEnabled === 'boolean' ? v.webSearchEnabled : CHAT_MOVEL_PREFS_DEFAULT.webSearchEnabled,
      webSearchConsentAccepted:
        typeof v.webSearchConsentAccepted === 'boolean'
          ? v.webSearchConsentAccepted
          : CHAT_MOVEL_PREFS_DEFAULT.webSearchConsentAccepted,
      separateReviewEnabled:
        typeof v.separateReviewEnabled === 'boolean'
          ? v.separateReviewEnabled
          : CHAT_MOVEL_PREFS_DEFAULT.separateReviewEnabled,
      maxRounds,
      maxCostUsd,
    };
  } catch {
    return CHAT_MOVEL_PREFS_DEFAULT;
  }
}

export function salvarMovelPrefs(storage: ChatPrefsStorage | null, prefs: ChatMovelPrefs): void {
  try {
    storage?.setItem(CHAVE_MOVEL_PREFS, JSON.stringify(prefs));
  } catch {
    // Sem armazenamento, vale apenas na sessão atual.
  }
}
