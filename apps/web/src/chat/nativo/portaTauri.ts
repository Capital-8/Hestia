/**
 * Porta Tauri do chat nativo (0.2.9 · E1).
 *
 * Comunica-se diretamente com os comandos `ia_*` em `desktop/src-tauri/src/ia_chat.rs`
 * sem ponte Node, porta local ou token. A chave da IA vive no cofre do sistema operacional.
 */

import type {
  ChatConfigureRequest,
  ChatConfigureResult,
  ChatInfo,
  ChatModelsRequest,
  ChatModelsResult,
} from '../types.ts';

export type EventoStreamTauri =
  | { readonly kind: 'line'; readonly streamId: string; readonly line: string }
  | { readonly kind: 'done'; readonly streamId: string }
  | { readonly kind: 'http_error'; readonly streamId: string; readonly status: number; readonly message: string }
  | { readonly kind: 'error'; readonly streamId: string; readonly message: string };

export type ResultadoImagemSeguraTauri =
  | { readonly ok: true; readonly mime: 'image/png' | 'image/jpeg' | 'image/webp'; readonly base64: string; readonly urlFinal: string }
  | { readonly ok: false; readonly motivo: string };

export interface PortaTauriIa {
  info(): Promise<ChatInfo>;
  listarModelos(req: ChatModelsRequest): Promise<ChatModelsResult>;
  salvarConfig(req: ChatConfigureRequest): Promise<ChatConfigureResult>;
  esquecerChave(): Promise<ChatInfo>;
  chamarJson?(body: Record<string, unknown>): Promise<unknown>;
  buscarImagemSegura?(url: string): Promise<ResultadoImagemSeguraTauri>;
  iniciarStream(streamId: string, body: unknown): Promise<void>;
  cancelarStream(streamId: string): Promise<void>;
  ouvirStream(listener: (evento: EventoStreamTauri) => void): Promise<() => void>;
}

type InvokeFn = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;
type UnlistenFn = () => void;

interface GlobaisTauri {
  __TAURI__?: {
    core?: { invoke?: InvokeFn };
    event?: { listen?: (evento: string, cb: (msg: unknown) => void) => Promise<UnlistenFn> };
  };
  __TAURI_INTERNALS__?: {
    invoke?: InvokeFn;
    transformCallback?: (cb: (msg: unknown) => void, once?: boolean) => number;
  };
}

function invokeDoTauri(): InvokeFn | null {
  const g = globalThis as GlobaisTauri;
  const invoke = g.__TAURI__?.core?.invoke ?? g.__TAURI_INTERNALS__?.invoke;
  return typeof invoke === 'function' ? invoke : null;
}

function listenDoTauri(): ((evento: string, cb: (payload: unknown) => void) => Promise<UnlistenFn>) | null {
  const g = globalThis as GlobaisTauri;
  const escuta = g.__TAURI__?.event?.listen;
  if (typeof escuta === 'function') {
    return (evento, cb) =>
      escuta(evento, (msg) => {
        const payload = msg && typeof msg === 'object' && 'payload' in msg ? (msg as { payload: unknown }).payload : msg;
        cb(payload);
      });
  }
  const internals = g.__TAURI_INTERNALS__;
  if (typeof internals?.invoke === 'function' && typeof internals.transformCallback === 'function') {
    const invoke = internals.invoke;
    const transform = internals.transformCallback;
    return (evento, cb) => {
      const handler = transform((msg) => {
        const payload = msg && typeof msg === 'object' && 'payload' in msg ? (msg as { payload: unknown }).payload : msg;
        cb(payload);
      }, false);
      return invoke('plugin:event|listen', { event: evento, target: { kind: 'Any' }, handler }).then((eventId) => () => {
        invoke('plugin:event|unlisten', { event: evento, eventId }).catch(() => undefined);
      });
    };
  }
  return null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function parseEventoStream(payload: unknown): EventoStreamTauri | null {
  if (!isRecord(payload) || typeof payload.streamId !== 'string' || typeof payload.kind !== 'string') return null;
  if (payload.kind === 'line' && typeof payload.line === 'string') {
    return { kind: 'line', streamId: payload.streamId, line: payload.line };
  }
  if (payload.kind === 'done') return { kind: 'done', streamId: payload.streamId };
  if (payload.kind === 'http_error' && typeof payload.status === 'number' && typeof payload.message === 'string') {
    return { kind: 'http_error', streamId: payload.streamId, status: payload.status, message: payload.message };
  }
  if (payload.kind === 'error' && typeof payload.message === 'string') {
    return { kind: 'error', streamId: payload.streamId, message: payload.message };
  }
  return null;
}

/** Verdadeiro quando o app roda dentro da casca desktop Tauri (e não no navegador). */
export function emAppDesktop(): boolean {
  return invokeDoTauri() !== null && listenDoTauri() !== null;
}

export function criarPortaTauriIa(): PortaTauriIa | null {
  const invoke = invokeDoTauri();
  const listen = listenDoTauri();
  if (!invoke || !listen) return null;
  return {
    info: () => invoke('ia_info') as Promise<ChatInfo>,
    listarModelos: (req) => invoke('ia_listar_modelos', { req }) as Promise<ChatModelsResult>,
    salvarConfig: (req) => invoke('ia_salvar_config', { req }) as Promise<ChatConfigureResult>,
    esquecerChave: () => invoke('ia_esquecer_chave') as Promise<ChatInfo>,
    chamarJson: (body) => invoke('ia_chamada_json', { body }),
    buscarImagemSegura: (url) => invoke('ia_buscar_imagem_segura', { url }) as Promise<ResultadoImagemSeguraTauri>,
    iniciarStream: async (streamId, body) => {
      await invoke('ia_stream_iniciar', { req: { streamId, body } });
    },
    cancelarStream: async (streamId) => {
      await invoke('ia_stream_cancelar', { streamId });
    },
    ouvirStream: (listener) =>
      listen('ia:stream', (payload) => {
        const evento = parseEventoStream(payload);
        if (evento) listener(evento);
      }),
  };
}
