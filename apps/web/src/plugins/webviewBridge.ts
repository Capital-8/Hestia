/**
 * Serviço host do painel webview de suplementos (`ui.webview`, docs/plugins/11-plataforma.md). Monta a página HTML do
 * pacote (CSP restritiva, assets inline, bootstrap com nonce), cria Blob URL/srcdoc, valida mensagens do iframe em
 * sandbox, aplica taxa/tamanho/timeout e encaminha apenas métodos da allowlist para callbacks INJETADOS, conferindo a
 * permissão concedida a cada chamada. Nunca toca no editor/Tauri nem executa HTML no contexto do app.
 */
import {
  WEBVIEW_CSP, WEBVIEW_METHOD_CAPABILITY,
  isWebviewRpcMethod, isValidWebviewEntry, parseWebviewInbound, parseWebviewOutbound, resolveWebviewLimits,
  type JsonValue, type WebviewLimits, type WebviewOutboundMessage, type WebviewRpcFailure, type WebviewRpcMethod,
  type WebviewRpcRequest, type WebviewRpcSuccess,
} from '../../../../packages/plugin-api/src/webviewBridge.ts';

export { WEBVIEW_CSP, WEBVIEW_LIMITS, WEBVIEW_PROTOCOL, WEBVIEW_SANDBOX } from '../../../../packages/plugin-api/src/webviewBridge.ts';
export type { JsonValue, WebviewLimits, WebviewOutboundMessage, WebviewRpcFailure, WebviewRpcMethod } from '../../../../packages/plugin-api/src/webviewBridge.ts';

export type WebviewErrorCode = 'bad_entry' | 'missing_entry' | 'bad_files' | 'too_large' | 'bad_nonce' | 'no_blob' | 'disposed';
export class WebviewError extends Error {
  constructor(readonly code: WebviewErrorCode) {
    super(`webview_${code}`);
    this.name = 'WebviewError';
  }
}

export interface WebviewRpcContext { readonly pluginId: string; readonly panelId: string; readonly method: WebviewRpcMethod }
export interface WebviewModelApplyParams { label: string; commands: JsonValue[] }
export interface WebviewPluginCallParams { handler: string; args: JsonValue[] }

/** Callbacks que a integração injeta; chaves fora da allowlist (`WEBVIEW_RPC_METHODS`) nunca são chamadas. */
export interface WebviewMethods {
  'model.read'?: (params: undefined, ctx: WebviewRpcContext) => unknown | Promise<unknown>;
  'model.apply'?: (params: WebviewModelApplyParams, ctx: WebviewRpcContext) => unknown | Promise<unknown>;
  'jobs.run'?: (params: JsonValue | undefined, ctx: WebviewRpcContext) => unknown | Promise<unknown>;
  'jobs.cancel'?: (params: JsonValue | undefined, ctx: WebviewRpcContext) => unknown | Promise<unknown>;
  'jobs.list'?: (params: JsonValue | undefined, ctx: WebviewRpcContext) => unknown | Promise<unknown>;
  'events.subscribe'?: (params: JsonValue | undefined, ctx: WebviewRpcContext) => unknown | Promise<unknown>;
  'plugin.call'?: (params: WebviewPluginCallParams, ctx: WebviewRpcContext) => unknown | Promise<unknown>;
}

export interface BuildWebviewDocumentOptions {
  files: Record<string, Uint8Array>;
  entry: string;
  nonce: string;
  limits?: Partial<WebviewLimits>;
}

const MIME_BY_EXT: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon',
};
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function toBase64(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x4000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x4000));
  return btoa(bin);
}

function bootstrapScript(nonce: string, timeoutMs: number): string {
  const n = JSON.stringify(nonce);
  const t = Math.max(1, Math.floor(timeoutMs));
  return `(function(){
var P="hestia.webview/1",N=${n},T=${t},Q=Object.create(null),S=0,L=[];
function send(m){m.nonce=N;window.parent.postMessage(m,"*");}
function call(method,params){return new Promise(function(resolve,reject){var id="r"+(++S)+"_"+Date.now().toString(36),timer=setTimeout(function(){delete Q[id];var e=new Error("hestia_timeout");e.code="timeout";reject(e);},T);Q[id]={resolve:resolve,reject:reject,timer:timer};var m={type:"rpc.request",id:id,method:String(method)};if(params!==undefined)m.params=params;send(m);});}
function onEvent(fn){if(typeof fn!=="function")return function(){};L.push(fn);return function(){var i=L.indexOf(fn);if(i>=0)L.splice(i,1);};}
window.addEventListener("message",function(ev){if(ev.source!==window.parent)return;var d=ev.data;if(!d||typeof d!=="object"||d.nonce!==N)return;if(d.type==="rpc.response"){var p=Q[d.id];if(!p)return;delete Q[d.id];clearTimeout(p.timer);if(d.ok)p.resolve(d.result);else{var e=new Error((d.error&&d.error.message)||(d.error&&d.error.code)||"hestia_error");e.code=d.error&&d.error.code;p.reject(e);}}else if(d.type==="event"){L.slice().forEach(function(fn){try{fn(d.topic,d.payload);}catch(_e){}});}});
var api={protocol:P,nonce:N,call:call,onEvent:onEvent};try{Object.freeze(api);}catch(_e){}window.HestiaWebview=api;
function ready(){send({type:"ready",protocol:P});}
ready();document.addEventListener("DOMContentLoaded",ready);window.addEventListener("load",ready);
})();`;
}

type Asset = { path: string; bytes: Uint8Array };

function getAttr(attrs: string, name: string): { value: string; raw: string } | null {
  const re = new RegExp('(?:^|\\s)' + name + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\'|([^\\s"\'=<>`]+))', 'i');
  const m = re.exec(attrs);
  if (!m) return null;
  return { value: m[1] ?? m[2] ?? m[3] ?? '', raw: m[0] };
}

/** Monta o documento final: HTML do pacote, assets relativos inline, CSP e bootstrap (com nonce) antes de tudo. */
export function buildWebviewDocument(o: BuildWebviewDocumentOptions): string {
  const lim = resolveWebviewLimits(o.limits);
  if (!isValidWebviewEntry(o.entry)) throw new WebviewError('bad_entry');
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(o.nonce)) throw new WebviewError('bad_nonce');
  if (!isObj(o.files)) throw new WebviewError('bad_files');
  const files = o.files as Record<string, Uint8Array>;
  const entryBytes = hasOwn(files, o.entry) ? files[o.entry] : undefined;
  if (!(entryBytes instanceof Uint8Array)) throw new WebviewError('missing_entry');
  if (entryBytes.byteLength > lim.htmlBytes) throw new WebviewError('too_large');
  const decoder = new TextDecoder();
  let used = 0;
  const assetOf = (ref: string): Asset | null => {
    const r = ref.trim();
    if (!r || r.startsWith('#') || r.startsWith('data:')) return null;
    if (r.startsWith('//') || r.startsWith('/') || r.includes('\\') || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(r)) return null;
    const clean = r.split(/[?#]/, 1)[0] ?? '';
    if (!clean) return null;
    let decoded: string;
    try { decoded = decodeURIComponent(clean); } catch { return null; }
    if (decoded.includes('\0')) return null;
    const segs = o.entry.split('/').slice(0, -1).concat(decoded.split('/'));
    const out: string[] = [];
    for (const seg of segs) {
      if (seg === '' || seg === '.') continue;
      if (seg === '..') { if (out.length === 0) return null; out.pop(); continue; }
      out.push(seg);
    }
    const path = out.join('/');
    if (!path || !hasOwn(files, path)) return null;
    const bytes = files[path];
    if (!(bytes instanceof Uint8Array)) return null;
    if (bytes.byteLength > lim.assetBytes || used + bytes.byteLength > lim.totalBytes) throw new WebviewError('too_large');
    used += bytes.byteLength;
    return { path, bytes };
  };
  let html = decoder.decode(entryBytes);
  html = html.replace(/<script\b([^>]*)>\s*<\/script\s*>/gi, (all, attrs: string) => {
    const src = getAttr(attrs, 'src');
    if (!src) return all;
    const asset = assetOf(src.value);
    if (!asset) return all;
    const rest = attrs.replace(src.raw, '').trim();
    const code = decoder.decode(asset.bytes).replace(/<\/script/gi, '<\\/script');
    return `<script${rest ? ' ' + rest : ''}>${code}</script>`;
  });
  html = html.replace(/<link\b([^>]*?)\/?>/gi, (all, attrs: string) => {
    const rel = getAttr(attrs, 'rel');
    if (!rel || !/\bstylesheet\b/i.test(rel.value)) return all;
    const href = getAttr(attrs, 'href');
    if (!href) return all;
    const asset = assetOf(href.value);
    if (!asset) return all;
    const css = decoder.decode(asset.bytes).replace(/<\/style/gi, '<\\/style');
    return `<style>${css}</style>`;
  });
  html = html.replace(/<img\b([^>]*)>/gi, (all, attrs: string) => {
    const src = getAttr(attrs, 'src');
    if (!src || /^data:/i.test(src.value.trim())) return all;
    const asset = assetOf(src.value);
    if (!asset) return all;
    const ext = asset.path.slice(asset.path.lastIndexOf('.') + 1).toLowerCase();
    const mime = MIME_BY_EXT[ext];
    if (!mime) return all;
    const dataUrl = `data:${mime};base64,${toBase64(asset.bytes)}`;
    return `<img${attrs.replace(src.raw, ` src="${dataUrl}"`)}>`;
  });
  const injection = `<meta http-equiv="Content-Security-Policy" content="${WEBVIEW_CSP}"><script>${bootstrapScript(o.nonce, lim.rpcTimeoutMs + 1000)}</script>`;
  // A CSP vale a partir do primeiro elemento da página: injeta SEMPRE no início (depois do doctype, que termina no
  // primeiro `>` também para o navegador). Procurar `<head>` por regex era burlável por um comentário, <title>,
  // <textarea> ou atributo com o texto `<head>` antes do cabeçalho real.
  const inicio = /^(?:\uFEFF)?\s*(?:<!doctype[^>]*>)?/i.exec(html);
  const corte = inicio ? inicio[0].length : 0;
  return html.slice(0, corte) + injection + html.slice(corte);
}

export interface WebviewBridgeOptions {
  pluginId: string;
  panelId: string;
  entry: string;
  files: Record<string, Uint8Array>;
  methods?: WebviewMethods;
  /** Confere a concessão da capability a CADA chamada (o app injeta `pluginRegistry.isGranted`). */
  isGranted: (capability: string) => boolean;
  nonce?: string;
  limits?: Partial<WebviewLimits>;
  now?: () => number;
  log?: (level: 'warn' | 'error', text: string) => void;
}

export interface WebviewBridge {
  readonly pluginId: string;
  readonly panelId: string;
  readonly nonce: string;
  html(): string;
  isReady(): boolean;
  createUrl(): string;
  revokeUrl(url: string): void;
  receive(raw: unknown): Promise<WebviewOutboundMessage | null>;
  pushEvent(topic: string, payload?: JsonValue): WebviewOutboundMessage | null;
  dispose(): void;
}

function newNonce(): string {
  const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c?.getRandomValues) {
    const b = new Uint8Array(16);
    c.getRandomValues(b);
    return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  return 'n' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

const HANDLER_RE = /^[A-Za-z_$][A-Za-z0-9_$]*(\.[A-Za-z_$][A-Za-z0-9_$]*)*$/;

function validateParams(method: WebviewRpcMethod, params: JsonValue | undefined): { ok: true; value: unknown } | { ok: false; message: string } {
  const bad = (message: string) => ({ ok: false as const, message });
  if (method === 'model.read') {
    if (params === undefined || params === null || (isObj(params) && Object.keys(params).length === 0)) return { ok: true, value: undefined };
    return bad('model.read não aceita parâmetros');
  }
  if (method === 'model.apply') {
    if (!isObj(params)) return bad('model.apply exige objeto { label, commands }');
    if (!hasOwn(params, 'label') || !hasOwn(params, 'commands') || Object.keys(params).some((k) => k !== 'label' && k !== 'commands')) return bad('campos de model.apply inválidos');
    const { label, commands } = params;
    if (typeof label !== 'string' || label.trim() === '' || label.length > 120) return bad('label inválido');
    if (!Array.isArray(commands) || commands.length > 50_000) return bad('commands inválido');
    return { ok: true, value: { label: label.trim(), commands } };
  }
  if (method === 'plugin.call') {
    if (!isObj(params)) return bad('plugin.call exige objeto { handler, args? }');
    if (!hasOwn(params, 'handler') || Object.keys(params).some((k) => k !== 'handler' && k !== 'args')) return bad('campos de plugin.call inválidos');
    const { handler, args } = params;
    if (typeof handler !== 'string' || handler.length > 100 || !HANDLER_RE.test(handler)) return bad('handler inválido');
    if (args !== undefined && (!Array.isArray(args) || args.length > 50)) return bad('args inválido');
    return { ok: true, value: { handler, args: args ?? [] } };
  }
  return { ok: true, value: params };
}

class RpcTimeout extends Error {}

function withTimeout<T>(p: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new RpcTimeout('timeout'));
    }, ms);
    p.then(
      (value) => { if (settled) return; settled = true; clearTimeout(timer); resolve(value); },
      (err: unknown) => { if (settled) return; settled = true; clearTimeout(timer); reject(err); },
    );
  });
}

export function createWebviewBridge(o: WebviewBridgeOptions): WebviewBridge {
  const limits = resolveWebviewLimits(o.limits);
  const nonce = o.nonce ?? newNonce();
  const html = buildWebviewDocument({ files: o.files, entry: o.entry, nonce, limits });
  const urls = new Set<string>();
  const stamps: number[] = [];
  const now = o.now ?? Date.now;
  let ready = false;
  let disposed = false;
  let inflight = 0;
  const log = (level: 'warn' | 'error', text: string): void => { try { o.log?.(level, text); } catch { /* log falho não derruba */ } };
  const fail = (id: string, code: WebviewRpcFailure['error']['code'], message?: string): WebviewRpcFailure => {
    const clean = message ? Array.from(message, (ch) => (ch.charCodeAt(0) < 0x20 ? ' ' : ch)).join('').slice(0, limits.maxErrorChars) : undefined;
    return { type: 'rpc.response', nonce, id, ok: false, error: { code, ...(clean ? { message: clean } : {}) } };
  };
  return {
    pluginId: o.pluginId,
    panelId: o.panelId,
    nonce,
    html: () => html,
    isReady: () => ready,
    createUrl(): string {
      if (disposed) throw new WebviewError('disposed');
      if (typeof Blob !== 'function' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') throw new WebviewError('no_blob');
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      urls.add(url);
      return url;
    },
    revokeUrl(url: string): void {
      if (!urls.delete(url)) return;
      try { URL.revokeObjectURL(url); } catch { /* já revogada */ }
    },
    async receive(raw: unknown): Promise<WebviewOutboundMessage | null> {
      if (disposed) return null;
      const parsed = parseWebviewInbound(raw, limits);
      if (!parsed.ok) { log('warn', `${o.pluginId}/${o.panelId}: mensagem inválida (${parsed.error})`); return null; }
      const msg = parsed.message;
      if (msg.nonce !== nonce) { log('warn', `${o.pluginId}/${o.panelId}: nonce inválido`); return null; }
      if (msg.type === 'ready') { ready = true; return null; }
      const req: WebviewRpcRequest = msg;
      if (!ready) return fail(req.id, 'not_ready');
      const t = now();
      while (stamps.length > 0 && t - stamps[0]! >= limits.rateWindowMs) stamps.shift();
      if (stamps.length >= limits.maxRequestsPerWindow) return fail(req.id, 'rate_limited');
      stamps.push(t);
      if (inflight >= limits.maxInflight) return fail(req.id, 'too_many_inflight');
      if (!isWebviewRpcMethod(req.method)) return fail(req.id, 'unknown_method');
      if (!o.isGranted('ui.webview')) return fail(req.id, 'forbidden', 'ui.webview');
      const capability = WEBVIEW_METHOD_CAPABILITY[req.method];
      if (!o.isGranted(capability)) return fail(req.id, 'forbidden', capability);
      const method = req.method;
      const table = o.methods as Partial<Record<WebviewRpcMethod, (p: unknown, c: WebviewRpcContext) => unknown | Promise<unknown>>> | undefined;
      const handler = table?.[method];
      if (typeof handler !== 'function') return fail(req.id, 'unavailable');
      const valid = validateParams(method, req.params);
      if (!valid.ok) return fail(req.id, 'invalid_params', valid.message);
      inflight++;
      try {
        const ctx: WebviewRpcContext = { pluginId: o.pluginId, panelId: o.panelId, method };
        const value = await withTimeout(Promise.resolve().then(() => handler(valid.value, ctx)), limits.rpcTimeoutMs);
        if (disposed) return null;
        const candidate: WebviewOutboundMessage = value === undefined
          ? { type: 'rpc.response', nonce, id: req.id, ok: true } satisfies WebviewRpcSuccess
          : { type: 'rpc.response', nonce, id: req.id, ok: true, result: value as JsonValue } satisfies WebviewRpcSuccess;
        const out = parseWebviewOutbound(candidate, limits);
        if (!out.ok) return fail(req.id, out.error === 'too_large' ? 'too_large' : 'bad_result');
        return out.message;
      } catch (e) {
        if (disposed) return null;
        if (e instanceof RpcTimeout) return fail(req.id, 'timeout');
        log('warn', `${o.pluginId}/${o.panelId}: ${method} falhou: ${e instanceof Error ? e.message : String(e)}`);
        return fail(req.id, 'handler_error', e instanceof Error ? e.message : String(e));
      } finally {
        inflight--;
      }
    },
    pushEvent(topic: string, payload?: JsonValue): WebviewOutboundMessage | null {
      if (disposed) return null;
      const candidate: WebviewOutboundMessage = { type: 'event', nonce, topic, ...(payload !== undefined ? { payload } : {}) };
      const parsed = parseWebviewOutbound(candidate, limits);
      if (!parsed.ok) { log('warn', `${o.pluginId}/${o.panelId}: evento inválido (${parsed.error})`); return null; }
      return parsed.message;
    },
    dispose(): void {
      disposed = true;
      ready = false;
      stamps.length = 0;
      for (const u of urls) {
        try { if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(u); } catch { /* ignora */ }
      }
      urls.clear();
    },
  };
}

/** Provedor ligado pela integração (store de pacotes, ModelPort/jobs/handler, concessões). Ausente = painel indisponível. */
export interface WebviewHostProvider {
  files(pluginId: string): Promise<Record<string, Uint8Array> | null | undefined> | Record<string, Uint8Array> | null | undefined;
  methods(pluginId: string, panelId: string): WebviewMethods | null | undefined;
  isGranted(pluginId: string, capability: string): boolean;
  log?: (pluginId: string, level: 'info' | 'warn' | 'error', text: string) => void;
}

let hostProvider: WebviewHostProvider | null = null;

export function setWebviewHostProvider(provider: WebviewHostProvider | null): WebviewHostProvider | null {
  const previous = hostProvider;
  hostProvider = provider;
  return previous;
}

export function getWebviewHostProvider(): WebviewHostProvider | null {
  return hostProvider;
}
