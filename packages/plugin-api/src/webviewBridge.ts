/**
 * Protocolo do painel webview de suplementos (`ui.webview`, docs/plugins/11-plataforma.md): mensagens puras trocadas
 * por `postMessage` entre o iframe em sandbox (origem opaca) e o host, com validação estrita de forma, JSON puro,
 * profundidade, tamanho, nonce, ids correlacionados e allowlist de métodos. Nada aqui toca no DOM nem executa código:
 * quem monta o HTML/iframe é `apps/web/src/plugins/webviewBridge.ts`, e a interface é `PluginWebview.tsx`.
 */
import type { JsonValue } from './contributesTypes.ts';
import type { CapabilityV2 } from './permissions.ts';

export type { JsonValue } from './contributesTypes.ts';

export const WEBVIEW_PROTOCOL = 'hestia.webview/1' as const;
/** Atributo `sandbox` do iframe: scripts rodam, mas sem origem própria, formulários, popups ou navegação do topo. */
export const WEBVIEW_SANDBOX = 'allow-scripts' as const;
/** CSP da página do painel: só inline (scripts/styles) e blob/data para imagens; nenhuma rede. */
export const WEBVIEW_CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src data: blob:; connect-src 'none'" as const;

export interface WebviewLimits {
  htmlBytes: number;
  assetBytes: number;
  totalBytes: number;
  requestChars: number;
  responseChars: number;
  eventChars: number;
  jsonDepth: number;
  maxMethodChars: number;
  maxIdChars: number;
  maxErrorChars: number;
  maxEventTopicChars: number;
  maxInflight: number;
  maxRequestsPerWindow: number;
  rateWindowMs: number;
  rpcTimeoutMs: number;
}

export const WEBVIEW_LIMITS: Readonly<WebviewLimits> = {
  htmlBytes: 512 * 1024,
  assetBytes: 2 * 1024 * 1024,
  totalBytes: 4 * 1024 * 1024,
  requestChars: 1024 * 1024,
  responseChars: 8 * 1024 * 1024,
  eventChars: 256 * 1024,
  jsonDepth: 12,
  maxMethodChars: 64,
  maxIdChars: 64,
  maxErrorChars: 200,
  maxEventTopicChars: 64,
  maxInflight: 8,
  maxRequestsPerWindow: 30,
  rateWindowMs: 1000,
  rpcTimeoutMs: 10_000,
};

/** Sobrescreve limites só com inteiros positivos (usado para testes/limites menores; o padrão é o teto). */
export function resolveWebviewLimits(over?: Partial<WebviewLimits>): WebviewLimits {
  const out = { ...WEBVIEW_LIMITS };
  if (over) {
    for (const k of Object.keys(out) as Array<keyof WebviewLimits>) {
      const v = over[k];
      if (typeof v === 'number' && Number.isInteger(v) && v >= 1) out[k] = v;
    }
  }
  return out;
}

export type WebviewErrorCode =
  | 'bad_message' | 'bad_nonce' | 'not_ready' | 'unknown_method' | 'forbidden' | 'invalid_params'
  | 'too_large' | 'rate_limited' | 'too_many_inflight' | 'timeout' | 'unavailable' | 'handler_error'
  | 'bad_result' | 'disposed';

export const WEBVIEW_ERROR_CODES: readonly WebviewErrorCode[] = [
  'bad_message', 'bad_nonce', 'not_ready', 'unknown_method', 'forbidden', 'invalid_params',
  'too_large', 'rate_limited', 'too_many_inflight', 'timeout', 'unavailable', 'handler_error',
  'bad_result', 'disposed',
];

/** Métodos que a ponte pode encaminhar ao host. Qualquer outro nome é recusado como `unknown_method`. */
export const WEBVIEW_RPC_METHODS = [
  'model.read', 'model.apply', 'jobs.run', 'jobs.cancel', 'jobs.list', 'events.subscribe', 'plugin.call',
] as const;
export type WebviewRpcMethod = (typeof WEBVIEW_RPC_METHODS)[number];

/** Permissão conferida a CADA chamada do método (além de `ui.webview`, conferida pelo serviço host). */
export const WEBVIEW_METHOD_CAPABILITY: Readonly<Record<WebviewRpcMethod, CapabilityV2>> = {
  'model.read': 'model.read',
  'model.apply': 'model.write',
  'jobs.run': 'jobs.run',
  'jobs.cancel': 'jobs.run',
  'jobs.list': 'jobs.run',
  'events.subscribe': 'events.model',
  'plugin.call': 'ui.webview',
};

export function isWebviewRpcMethod(method: unknown): method is WebviewRpcMethod {
  return typeof method === 'string' && (WEBVIEW_RPC_METHODS as readonly string[]).includes(method);
}

export interface WebviewReadyMessage { type: 'ready'; protocol: typeof WEBVIEW_PROTOCOL; nonce: string }
export interface WebviewRpcRequest { type: 'rpc.request'; nonce: string; id: string; method: string; params?: JsonValue }
export type WebviewInboundMessage = WebviewReadyMessage | WebviewRpcRequest;

export interface WebviewRpcSuccess { type: 'rpc.response'; nonce: string; id: string; ok: true; result?: JsonValue }
export interface WebviewRpcFailure {
  type: 'rpc.response'; nonce: string; id: string; ok: false; error: { code: WebviewErrorCode; message?: string };
}
export interface WebviewEventMessage { type: 'event'; nonce: string; topic: string; payload?: JsonValue }
export type WebviewOutboundMessage = WebviewRpcSuccess | WebviewRpcFailure | WebviewEventMessage;

export type WebviewParseError = 'bad_message' | 'too_large';
export type WebviewParseResult<T> = { ok: true; message: T } | { ok: false; error: WebviewParseError };
export type WebviewSerializeResult = { ok: true; value: JsonValue } | { ok: false; error: WebviewParseError };

const NONCE_RE = /^[A-Za-z0-9_-]{1,128}$/;
const ID_RE = /^[A-Za-z0-9_.:-]{1,128}$/;
const METHOD_RE = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*)*$/;
const TOPIC_RE = METHOD_RE;
const FORBIDDEN_KEYS = new Set(['__proto__', 'prototype', 'constructor']);

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const has = (o: Record<string, unknown>, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const onlyKeys = (o: Record<string, unknown>, required: readonly string[], optional: readonly string[] = []): boolean => {
  const ok = new Set([...required, ...optional]);
  return required.every((k) => has(o, k)) && Object.keys(o).every((k) => ok.has(k));
};

/** JSON puro (sem undefined/funções/NaN), com limite de profundidade e sem chaves de poluição de protótipo. */
export function isWebviewJson(v: unknown, depth: number = WEBVIEW_LIMITS.jsonDepth): v is JsonValue {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return true;
  if (typeof v === 'number') return Number.isFinite(v);
  if (depth <= 0) return false;
  if (Array.isArray(v)) return v.length <= 50_000 && v.every((x) => isWebviewJson(x, depth - 1));
  if (!isObj(v)) return false;
  const proto = Object.getPrototypeOf(v) as unknown;
  if (proto !== Object.prototype && proto !== null) return false;
  const keys = Object.keys(v);
  if (keys.length > 5_000) return false;
  return keys.every((k) => !FORBIDDEN_KEYS.has(k) && isWebviewJson(v[k], depth - 1));
}

function charLen(v: unknown): number {
  try {
    const s = JSON.stringify(v);
    return s === undefined ? 0 : s.length;
  } catch {
    return -1;
  }
}

const failParse = (error: WebviewParseError): { ok: false; error: WebviewParseError } => ({ ok: false, error });

/**
 * Valida uma mensagem vinda do iframe (`ready`/`rpc.request`). Não confere o nonce esperado (isso é do serviço host);
 * aqui só se confere a forma, o formato do nonce, a sintaxe do id/método e o tamanho/profundidade do JSON.
 */
export function parseWebviewInbound(raw: unknown, limits?: Partial<WebviewLimits>): WebviewParseResult<WebviewInboundMessage> {
  const lim = resolveWebviewLimits(limits);
  if (!isObj(raw) || !isWebviewJson(raw, lim.jsonDepth)) return failParse('bad_message');
  const len = charLen(raw);
  if (len < 0) return failParse('bad_message');
  if (len > lim.requestChars) return failParse('too_large');
  if (raw.type === 'ready') {
    if (!onlyKeys(raw, ['type', 'protocol', 'nonce'])) return failParse('bad_message');
    if (raw.protocol !== WEBVIEW_PROTOCOL) return failParse('bad_message');
    if (typeof raw.nonce !== 'string' || !NONCE_RE.test(raw.nonce)) return failParse('bad_message');
    return { ok: true, message: { type: 'ready', protocol: WEBVIEW_PROTOCOL, nonce: raw.nonce } };
  }
  if (raw.type === 'rpc.request') {
    if (!onlyKeys(raw, ['type', 'nonce', 'id', 'method'], ['params'])) return failParse('bad_message');
    if (typeof raw.nonce !== 'string' || !NONCE_RE.test(raw.nonce)) return failParse('bad_message');
    if (typeof raw.id !== 'string' || raw.id.length > lim.maxIdChars || !ID_RE.test(raw.id)) return failParse('bad_message');
    if (typeof raw.method !== 'string' || raw.method.length > lim.maxMethodChars || !METHOD_RE.test(raw.method)) return failParse('bad_message');
    const out: WebviewRpcRequest = { type: 'rpc.request', nonce: raw.nonce, id: raw.id, method: raw.method };
    if (has(raw, 'params')) out.params = raw.params as JsonValue;
    return { ok: true, message: out };
  }
  return failParse('bad_message');
}

/** Valida uma mensagem host → iframe (`rpc.response`/`event`), inclusive o tamanho do corpo. */
export function parseWebviewOutbound(raw: unknown, limits?: Partial<WebviewLimits>): WebviewParseResult<WebviewOutboundMessage> {
  const lim = resolveWebviewLimits(limits);
  if (!isObj(raw) || !isWebviewJson(raw, lim.jsonDepth)) return failParse('bad_message');
  if (raw.type === 'rpc.response') {
    if (!onlyKeys(raw, ['type', 'nonce', 'id', 'ok'], ['result', 'error'])) return failParse('bad_message');
    if (typeof raw.nonce !== 'string' || !NONCE_RE.test(raw.nonce)) return failParse('bad_message');
    if (typeof raw.id !== 'string' || raw.id.length > lim.maxIdChars || !ID_RE.test(raw.id)) return failParse('bad_message');
    if (typeof raw.ok !== 'boolean') return failParse('bad_message');
    const len = charLen(raw);
    if (len < 0) return failParse('bad_message');
    if (len > lim.responseChars) return failParse('too_large');
    if (raw.ok) {
      if (has(raw, 'error')) return failParse('bad_message');
      const out: WebviewRpcSuccess = { type: 'rpc.response', nonce: raw.nonce, id: raw.id, ok: true };
      if (has(raw, 'result')) out.result = raw.result as JsonValue;
      return { ok: true, message: out };
    }
    if (has(raw, 'result') || !isObj(raw.error)) return failParse('bad_message');
    const err = raw.error;
    if (!onlyKeys(err, ['code'], ['message'])) return failParse('bad_message');
    if (typeof err.code !== 'string' || !(WEBVIEW_ERROR_CODES as readonly string[]).includes(err.code)) return failParse('bad_message');
    if (has(err, 'message') && (typeof err.message !== 'string' || err.message.length > lim.maxErrorChars)) return failParse('bad_message');
    const error: WebviewRpcFailure['error'] = { code: err.code as WebviewErrorCode };
    if (has(err, 'message')) error.message = err.message as string;
    return { ok: true, message: { type: 'rpc.response', nonce: raw.nonce, id: raw.id, ok: false, error } };
  }
  if (raw.type === 'event') {
    if (!onlyKeys(raw, ['type', 'nonce', 'topic'], ['payload'])) return failParse('bad_message');
    if (typeof raw.nonce !== 'string' || !NONCE_RE.test(raw.nonce)) return failParse('bad_message');
    if (typeof raw.topic !== 'string' || raw.topic.length > lim.maxEventTopicChars || !TOPIC_RE.test(raw.topic)) return failParse('bad_message');
    const len = charLen(raw);
    if (len < 0) return failParse('bad_message');
    if (len > lim.eventChars) return failParse('too_large');
    const out: WebviewEventMessage = { type: 'event', nonce: raw.nonce, topic: raw.topic };
    if (has(raw, 'payload')) out.payload = raw.payload as JsonValue;
    return { ok: true, message: out };
  }
  return failParse('bad_message');
}

/** Normaliza/valida uma mensagem de entrada como JSON puro (para enviar por `postMessage`/testar). */
export function serializeWebviewInbound(message: WebviewInboundMessage, limits?: Partial<WebviewLimits>): WebviewSerializeResult {
  const r = parseWebviewInbound(message, limits);
  return r.ok ? { ok: true, value: r.message as unknown as JsonValue } : { ok: false, error: r.error };
}

/** Normaliza/valida uma mensagem de saída como JSON puro (sem campos extras ou valores não serializáveis). */
export function serializeWebviewOutbound(message: WebviewOutboundMessage, limits?: Partial<WebviewLimits>): WebviewSerializeResult {
  const r = parseWebviewOutbound(message, limits);
  return r.ok ? { ok: true, value: r.message as unknown as JsonValue } : { ok: false, error: r.error };
}

export const WEBVIEW_ENTRY_MAX_CHARS = 200;

/**
 * Caminho relativo de página HTML dentro do pacote: sem absoluto, URL/esquema, `..`/`.`/segmento vazio, control chars
 * ou extensão diferente de `.html` (docs/plugins/11-plataforma.md).
 */
export function isValidWebviewEntry(entry: unknown): entry is string {
  if (typeof entry !== 'string' || entry.length === 0 || entry.length > WEBVIEW_ENTRY_MAX_CHARS) return false;
  if (!entry.endsWith('.html')) return false;
  if (entry.startsWith('/') || entry.includes('\\') || entry.includes(':') || entry.includes('?') || entry.includes('#')) return false;
  for (let i = 0; i < entry.length; i++) {
    const c = entry.charCodeAt(i);
    if (c <= 0x20 || c === 0x7f) return false;
  }
  return entry.split('/').every((s) => s !== '' && s !== '.' && s !== '..');
}
