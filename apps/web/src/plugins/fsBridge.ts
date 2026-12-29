/**
 * Implementação da porta `ctx.fs` (`io.file`, docs/plugins/11-plataforma.md): arquivos mediados pelo usuário.
 *
 * O `FsBridge` guarda as sessões de gravação por id com o `pluginId` dono (um plugin nunca usa o id de outro) e
 * delega o trabalho pesado a um `FsBackend` injetável:
 * - navegador: File System Access (`showSaveFilePicker`) quando existe; sem ele (ou se o picker for bloqueado/recusado
 *   por falta de gesto), acumula os blocos EM MEMÓRIA e entrega o arquivo inteiro por download em `saveEnd`;
 * - desktop (Tauri): comandos Rust `fs_salvar_*` (diálogo salvar, `.part` + append validado + rename atômico).
 *
 * Nada aqui toca no modelo nem executa código do suplemento; os nomes vêm do script e são normalizados antes de
 * chegar ao disco.
 */
import { entregarArquivo } from '../editor/entregarArquivo.ts';
import {
  asFsBytes,
  FS_MAX_CHUNK_BYTES,
  FS_MAX_FILE_BYTES,
  normalizeFsSaveOptions,
  requireFsId,
  sanitizeFsPickOptions,
  type FsPickOptions,
  type FsPickedFile,
  type FsPort,
  type FsSaveBeginOptions,
} from '@hestia/plugin-api/src/fsPort.ts';
import { pickFile } from './ioPick.ts';
import type { SavedFile } from './ioBridge.ts';

/** Resultado da entrega do fallback em memória (download/capacidade do artefato). */
export type FsDeliverResult = 'salvo' | 'cancelado' | 'baixado' | 'falhou' | void;

export interface FsDeliverFile {
  name: string;
  bytes: Uint8Array;
  mime?: string;
}

/** Backend de baixo nível (navegador ou Tauri). Os ids que ele devolve ficam encapsulados no `FsBridge`. */
export interface FsBackend {
  pick(opts: FsPickOptions): Promise<FsPickedFile | null>;
  /** `owner` leva o id e o nome de exibição do suplemento (só o backend nativo usa o nome no diálogo). */
  saveBegin(opts: FsSaveBeginOptions, owner?: { pluginId: string; pluginName?: string }): Promise<string | null>;
  saveChunk(id: string, bytes: Uint8Array): Promise<void>;
  saveEnd(id: string): Promise<SavedFile>;
  saveAbort(id: string): Promise<void>;
}

// ---- navegador ----

/** Parte mínima da File System Access usada aqui (a lib DOM do TS não traz `showSaveFilePicker`). */
export interface FsWritableStream {
  write(data: Uint8Array): Promise<void>;
  close(): Promise<void>;
  abort(reason?: unknown): Promise<void>;
}

export interface FsFileHandle {
  readonly name?: string;
  createWritable(): Promise<FsWritableStream>;
}

export type ShowSaveFilePicker = (options?: { suggestedName?: string }) => Promise<FsFileHandle>;

export interface BrowserFsBackendOptions {
  /** Fallback em memória: entrega o arquivo no `saveEnd` (padrão: `entregarArquivo`). */
  deliver?: (file: FsDeliverFile) => Promise<FsDeliverResult> | FsDeliverResult;
  /** Injeção do seletor de leitura (padrão: `<input type=file>` de `ioPick.ts`). */
  pick?: (opts: FsPickOptions) => Promise<FsPickedFile | null>;
  /** Injeção do `showSaveFilePicker` (padrão: o global do navegador, se existir). */
  showSaveFilePicker?: ShowSaveFilePicker | null;
  /** Teto total por arquivo (padrão: `FS_MAX_FILE_BYTES`). */
  maxFileBytes?: number;
  /** Teto por bloco (padrão: `FS_MAX_CHUNK_BYTES`). */
  maxChunkBytes?: number;
}

type BrowserSession =
  | { kind: 'stream'; name: string; writable: FsWritableStream; total: number }
  | { kind: 'memory'; name: string; mime?: string; chunks: Uint8Array[]; total: number };

let seqNavegador = 0;

function erroCancelado(e: unknown): boolean {
  return typeof e === 'object' && e !== null && (e as { name?: unknown }).name === 'AbortError';
}

function pickerGlobal(): ShowSaveFilePicker | null {
  const f = (globalThis as { showSaveFilePicker?: ShowSaveFilePicker }).showSaveFilePicker;
  return typeof f === 'function' ? f : null;
}

/** Backend do navegador. O fallback sem File System Access acumula o arquivo inteiro em memória (teto configurável). */
export function createBrowserFsBackend(opts: BrowserFsBackendOptions = {}): FsBackend {
  const maxFileBytes = opts.maxFileBytes ?? FS_MAX_FILE_BYTES;
  const maxChunkBytes = opts.maxChunkBytes ?? FS_MAX_CHUNK_BYTES;
  const deliver: (file: FsDeliverFile) => Promise<FsDeliverResult> = async (file) => {
    if (opts.deliver) return opts.deliver(file);
    const r = await entregarArquivo({ nome: file.name, conteudo: file.bytes });
    if (r === 'falhou') throw new Error('falha ao entregar o arquivo');
    return r;
  };
  const pick = opts.pick ?? ((o: FsPickOptions) =>
    pickFile({ ...(o.extensions ? { extensions: o.extensions } : {}), ...(o.title ? { title: o.title } : {}), maxBytes: maxFileBytes, overLimit: 'reject' }));
  const sessions = new Map<string, BrowserSession>();
  const nextId = (): string => `b${++seqNavegador}`;

  const descartar = async (id: string): Promise<void> => {
    const s = sessions.get(id);
    if (!s) return;
    sessions.delete(id);
    if (s.kind === 'stream') {
      try {
        await s.writable.abort();
      } catch {
        /* já fechado/abortado */
      }
    }
  };

  return {
    pick: (o) => pick(sanitizeFsPickOptions(o)),

    async saveBegin(raw) {
      const o = normalizeFsSaveOptions(raw);
      const picker = opts.showSaveFilePicker === undefined ? pickerGlobal() : opts.showSaveFilePicker;
      if (picker) {
        try {
          const handle = await picker.call(globalThis, { suggestedName: o.name });
          const writable = await handle.createWritable();
          const id = nextId();
          const name = typeof handle.name === 'string' && handle.name ? handle.name : o.name;
          sessions.set(id, { kind: 'stream', name, writable, total: 0 });
          return id;
        } catch (e) {
          // Cancelar o diálogo é do usuário; qualquer outra falha (gesto/segurança/API) cai no fallback em memória.
          if (erroCancelado(e)) return null;
        }
      }
      const id = nextId();
      sessions.set(id, { kind: 'memory', name: o.name, ...(o.mime ? { mime: o.mime } : {}), chunks: [], total: 0 });
      return id;
    },

    async saveChunk(id, bytes) {
      const s = sessions.get(id);
      if (!s) throw new Error('sessão de gravação desconhecida');
      if (bytes.byteLength > maxChunkBytes) throw new Error(`bloco acima de ${Math.floor(maxChunkBytes / (1024 * 1024))} MiB`);
      if (s.total + bytes.byteLength > maxFileBytes) {
        await descartar(id);
        throw new Error(`arquivo acima de ${Math.floor(maxFileBytes / (1024 * 1024))} MiB`);
      }
      if (s.kind === 'memory') {
        s.chunks.push(bytes.slice());
        s.total += bytes.byteLength;
        return;
      }
      try {
        await s.writable.write(bytes);
        s.total += bytes.byteLength;
      } catch (e) {
        await descartar(id);
        throw e;
      }
    },

    async saveEnd(id) {
      const s = sessions.get(id);
      if (!s) throw new Error('sessão de gravação desconhecida');
      sessions.delete(id);
      if (s.kind === 'stream') {
        try {
          await s.writable.close();
        } catch (e) {
          try {
            await s.writable.abort(e);
          } catch {
            /* já abortado */
          }
          throw e;
        }
        return { name: s.name };
      }
      const bytes = new Uint8Array(s.total);
      let off = 0;
      for (const c of s.chunks) {
        bytes.set(c, off);
        off += c.byteLength;
      }
      const r = await deliver({ name: s.name, bytes, ...(s.mime ? { mime: s.mime } : {}) });
      if (r === 'falhou' || r === 'cancelado') throw new Error(`entrega do arquivo: ${r}`);
      return { name: s.name, ...(r === 'baixado' ? { downloaded: true } : {}) };
    },

    saveAbort: (id) => descartar(id),
  };
}

// ---- desktop (Tauri) ----

type Invoke = (comando: string, args?: Record<string, unknown>) => Promise<unknown>;

/** `invoke` do Tauri (mesma detecção de `supSources.ts`/`portaTauri.ts`); `null` no navegador. */
export function tauriFsInvoke(): Invoke | null {
  const w = globalThis as { __TAURI__?: { core?: { invoke?: Invoke } }; __TAURI_INTERNALS__?: { invoke?: Invoke } };
  const f = w.__TAURI__?.core?.invoke ?? w.__TAURI_INTERNALS__?.invoke;
  return typeof f === 'function' ? f : null;
}

export interface TauriFsBackendOptions {
  pick?: (opts: FsPickOptions) => Promise<FsPickedFile | null>;
  maxFileBytes?: number;
  maxChunkBytes?: number;
}

/** Backend do desktop: os comandos Rust `fs_salvar_*` guardam as sessões em `Mutex` e publicam o `.part` atomicamente. */
export function createTauriFsBackend(invoke: Invoke, opts: TauriFsBackendOptions = {}): FsBackend {
  const maxFileBytes = opts.maxFileBytes ?? FS_MAX_FILE_BYTES;
  const maxChunkBytes = opts.maxChunkBytes ?? FS_MAX_CHUNK_BYTES;
  const pick = opts.pick ?? ((o: FsPickOptions) =>
    pickFile({ ...(o.extensions ? { extensions: o.extensions } : {}), ...(o.title ? { title: o.title } : {}), maxBytes: maxFileBytes, overLimit: 'reject' }));
  return {
    pick: (o) => pick(sanitizeFsPickOptions(o)),
    async saveBegin(raw, owner) {
      const o = normalizeFsSaveOptions(raw);
      const r = await invoke('fs_salvar_iniciar', {
        nome: o.name,
        mime: o.mime ?? null,
        suplemento: owner?.pluginName ?? null,
      });
      if (r === null || r === undefined) return null;
      if (typeof r !== 'string' || !r) throw new Error('resposta inválida do desktop (fs_salvar_iniciar)');
      return r;
    },
    async saveChunk(id, bytes) {
      if (bytes.byteLength > maxChunkBytes) throw new Error(`bloco acima de ${Math.floor(maxChunkBytes / (1024 * 1024))} MiB`);
      await invoke('fs_salvar_bloco', { id, bytes: Array.from(bytes) });
    },
    async saveEnd(id) {
      const r = await invoke('fs_salvar_fim', { id });
      if (typeof r !== 'string' || !r) throw new Error('resposta inválida do desktop (fs_salvar_fim)');
      // O caminho completo fica só no host: `FsBridge.saveEnd` devolve apenas o nome ao suplemento.
      const path = await invoke('fs_caminho_salvo', { id }).catch(() => null);
      return typeof path === 'string' && path
        ? { name: r, path, reveal: async () => { await invoke('fs_mostrar_na_pasta', { id }); } }
        : { name: r };
    },
    async saveAbort(id) {
      await invoke('fs_salvar_abortar', { id });
    },
  };
}

export interface AppFsBackendOptions extends BrowserFsBackendOptions {
  /** Injeção para teste da detecção de Tauri; omitido = detecta pelo global. */
  invoke?: Invoke | null;
}

/** Escolhe o backend real: Tauri quando o `invoke` existe; senão navegador (File System Access ou fallback). */
export function createAppFsBackend(opts: AppFsBackendOptions = {}): FsBackend {
  const invoke = opts.invoke === undefined ? tauriFsInvoke() : opts.invoke;
  if (invoke) {
    return createTauriFsBackend(invoke, {
      ...(opts.pick ? { pick: opts.pick } : {}),
      ...(opts.maxFileBytes !== undefined ? { maxFileBytes: opts.maxFileBytes } : {}),
      ...(opts.maxChunkBytes !== undefined ? { maxChunkBytes: opts.maxChunkBytes } : {}),
    });
  }
  return createBrowserFsBackend(opts);
}

/**
 * Grava um arquivo inteiro pelo mesmo caminho de `ctx.fs`: pergunta o destino quando a plataforma permite.
 * `null` = o usuário cancelou a escolha. Erro no meio descarta o parcial.
 */
export async function saveWholeFile(backend: FsBackend, name: string, bytes: Uint8Array, mime: string, pluginName: string): Promise<SavedFile | null> {
  const id = await backend.saveBegin({ name, mime }, { pluginId: '', pluginName });
  if (!id) return null;
  try {
    for (let i = 0; i < bytes.byteLength; i += FS_MAX_CHUNK_BYTES) await backend.saveChunk(id, bytes.subarray(i, i + FS_MAX_CHUNK_BYTES));
    return await backend.saveEnd(id);
  } catch (e) {
    await backend.saveAbort(id).catch(() => undefined);
    throw e;
  }
}

// ---- ponte com posse por plugin ----

export interface FsBridgeOptions {
  backend: FsBackend;
  maxFileBytes?: number;
  maxChunkBytes?: number;
  /** Nome de exibição do suplemento (o app liga ao manifesto instalado; nunca vem do script). */
  pluginName?: (pluginId: string) => string | undefined;
  /** Arquivo gravado pelo suplemento: o host mostra onde ficou. */
  onSaved?: (pluginId: string, file: SavedFile) => void;
}

interface BridgeSession {
  owner: string;
  backendId: string;
  total: number;
}

function token(): string {
  try {
    const c = (globalThis as { crypto?: { getRandomValues?: (a: Uint32Array) => Uint32Array } }).crypto;
    if (c?.getRandomValues) {
      const a = new Uint32Array(2);
      c.getRandomValues(a);
      return `${a[0]!.toString(16).padStart(8, '0')}${a[1]!.toString(16).padStart(8, '0')}`;
    }
  } catch {
    /* fallback abaixo */
  }
  return Math.random().toString(36).slice(2, 12);
}

/** Porta `FsPort` com estado por id e dono. Implementa `release(pluginId)` para o cleanup no stop/falha do Worker. */
export class FsBridge implements FsPort {
  private readonly sessions = new Map<string, BridgeSession>();
  private seq = 0;
  private readonly maxFileBytes: number;
  private readonly maxChunkBytes: number;

  constructor(private readonly o: FsBridgeOptions) {
    this.maxFileBytes = o.maxFileBytes ?? FS_MAX_FILE_BYTES;
    this.maxChunkBytes = o.maxChunkBytes ?? FS_MAX_CHUNK_BYTES;
  }

  async pick(pluginId: string, opts?: FsPickOptions): Promise<FsPickedFile | null> {
    void pluginId;
    const r = await this.o.backend.pick(sanitizeFsPickOptions(opts));
    if (!r) return null;
    return { name: r.name, bytes: asFsBytes(r.bytes) };
  }

  async saveBegin(pluginId: string, opts: FsSaveBeginOptions): Promise<{ id: string } | null> {
    const o = normalizeFsSaveOptions(opts);
    const pluginName = this.o.pluginName?.(pluginId);
    const owner = { pluginId, ...(pluginName ? { pluginName } : {}) };
    const backendId = await this.o.backend.saveBegin(o, owner);
    if (!backendId) return null;
    const id = `fs_${++this.seq}_${token()}`;
    this.sessions.set(id, { owner: pluginId, backendId, total: 0 });
    return { id };
  }

  private owned(pluginId: string, id: string): { id: string; session: BridgeSession } {
    const key = requireFsId(id);
    const session = this.sessions.get(key);
    if (!session) throw new Error('sessão de gravação desconhecida');
    if (session.owner !== pluginId) throw new Error('permission_denied: sessão de gravação de outro suplemento');
    return { id: key, session };
  }

  async saveChunk(pluginId: string, id: string, bytes: Uint8Array): Promise<void> {
    const { id: key, session } = this.owned(pluginId, id);
    const data = asFsBytes(bytes);
    if (data.byteLength > this.maxChunkBytes) throw new Error(`bloco acima de ${Math.floor(this.maxChunkBytes / (1024 * 1024))} MiB`);
    if (session.total + data.byteLength > this.maxFileBytes) {
      this.sessions.delete(key);
      try {
        await this.o.backend.saveAbort(session.backendId);
      } catch {
        /* descarta o resto */
      }
      throw new Error(`arquivo acima de ${Math.floor(this.maxFileBytes / (1024 * 1024))} MiB`);
    }
    try {
      await this.o.backend.saveChunk(session.backendId, data);
      session.total += data.byteLength;
    } catch (e) {
      this.sessions.delete(key);
      try {
        await this.o.backend.saveAbort(session.backendId);
      } catch {
        /* preserva o erro original */
      }
      throw e;
    }
  }

  async saveEnd(pluginId: string, id: string): Promise<{ name: string }> {
    const { id: key, session } = this.owned(pluginId, id);
    this.sessions.delete(key);
    try {
      const salvo = await this.o.backend.saveEnd(session.backendId);
      try { this.o.onSaved?.(pluginId, salvo); } catch { /* o aviso não desfaz a gravação */ }
      return { name: salvo.name };
    } catch (e) {
      try {
        await this.o.backend.saveAbort(session.backendId);
      } catch {
        /* preserva o erro original */
      }
      throw e;
    }
  }

  async saveAbort(pluginId: string, id: string): Promise<void> {
    const key = requireFsId(id);
    const session = this.sessions.get(key);
    if (!session) return;
    if (session.owner !== pluginId) throw new Error('permission_denied: sessão de gravação de outro suplemento');
    this.sessions.delete(key);
    await this.o.backend.saveAbort(session.backendId);
  }

  /** Descarta todas as sessões abertas de um plugin (chamado quando o Worker para ou falha). */
  async release(pluginId: string): Promise<void> {
    const alvos: BridgeSession[] = [];
    for (const [id, s] of this.sessions) {
      if (s.owner === pluginId) {
        this.sessions.delete(id);
        alvos.push(s);
      }
    }
    await Promise.allSettled(alvos.map((s) => this.o.backend.saveAbort(s.backendId)));
  }
}

/** Alias usado pelo app (mesma classe; nome explícito para quem procura `appFsPort`). */
export const FsPortBridge = FsBridge;
