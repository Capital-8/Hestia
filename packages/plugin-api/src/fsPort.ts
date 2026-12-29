/**
 * Porta de arquivos (`io.file`, docs/plugins/11-plataforma.md §ctx.fs).
 *
 * Aqui só há TIPOS, limites e o portão de permissão: nada de DOM, Tauri ou store. O aplicativo implementa o
 * `FsPort` (`apps/web/src/plugins/fsBridge.ts`) sobre o seletor do navegador/desktop; o script só enxerga
 * `ctx.fs` (cópias dos bytes e nomes escolhidos pelo usuário). Toda gravação é mediada pelo usuário: o host abre
 * o seletor no início e só grava no destino que ele escolheu.
 */
import { PermissionDeniedError } from './modelPort.ts';
import type { CapabilityV2 } from './permissions.ts';
import { isBlockedOutputExtension } from './outputExt.ts';

/** Capacidade da porta de arquivos (`io.file`): conferida a CADA chamada. */
export const CAP_IO_FILE = 'io.file' satisfies CapabilityV2;

/** Teto de um bloco (`saveChunk`), em bytes. O atalho `save` fatia em blocos menores que isso. */
export const FS_MAX_CHUNK_BYTES = 8 * 1024 * 1024;
/** Teto total de um arquivo lido/gravado por `ctx.fs`, em bytes. */
export const FS_MAX_FILE_BYTES = 512 * 1024 * 1024;
/** Tamanho dos blocos que o atalho `save` envia ao host (dentro do Worker). */
export const FS_SAVE_SLICE_BYTES = 2 * 1024 * 1024;
/** Extensões aceitas por `pick` (limite de higiene do pedido vindo do script). */
export const FS_MAX_EXTENSIONS = 20;

export interface FsPickOptions {
  title?: string;
  extensions?: string[];
}

export interface FsPickedFile {
  name: string;
  bytes: Uint8Array;
}

export interface FsSaveBeginOptions {
  name: string;
  mime?: string;
}

/** Porta do host: o `pluginId` fixa o dono das sessões (um plugin nunca usa o id de gravação de outro). */
export interface FsPort {
  /** Seletor do usuário; `null` se cancelou. */
  pick(pluginId: string, opts?: FsPickOptions): Promise<FsPickedFile | null>;
  /** Abre o destino escolhido pelo usuário; devolve o id da sessão ou `null` se cancelou. */
  saveBegin(pluginId: string, opts: FsSaveBeginOptions): Promise<{ id: string } | null>;
  /** Escreve um bloco (até `FS_MAX_CHUNK_BYTES`). */
  saveChunk(pluginId: string, id: string, bytes: Uint8Array): Promise<void>;
  /** Publica o arquivo e devolve o nome final. */
  saveEnd(pluginId: string, id: string): Promise<{ name: string }>;
  /** Descarta a gravação em andamento (idempotente). */
  saveAbort(pluginId: string, id: string): Promise<void>;
  /** Libera sessões abertas do plugin quando o Worker é encerrado (stop/timeout/falha). */
  release?(pluginId: string): void | Promise<void>;
}

/** Vista do script sobre a porta (`ctx.fs`): o `pluginId` já está fixado e a concessão é conferida a cada chamada. */
export interface PluginFsApi {
  pick(opts?: FsPickOptions): Promise<FsPickedFile | null>;
  saveBegin(opts: FsSaveBeginOptions): Promise<{ id: string } | null>;
  saveChunk(id: string, bytes: Uint8Array): Promise<void>;
  saveEnd(id: string): Promise<{ name: string }>;
  saveAbort(id: string): Promise<void>;
  /** Atalho: fatia os bytes em blocos e usa begin/chunk/end, abortando em erro (sem o teto do retorno de handler). */
  save(name: string, bytes: Uint8Array | string, mime?: string): Promise<{ name: string }>;
}

const EXT_RE = /^[a-z0-9][a-z0-9+_-]{0,15}$/;

/** Normaliza as opções de `pick` (dado vindo do script): título curto e extensões higienizadas. */
export function sanitizeFsPickOptions(raw: unknown): FsPickOptions {
  const out: FsPickOptions = {};
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) return out;
  const r = raw as { title?: unknown; extensions?: unknown };
  if (typeof r.title === 'string' && r.title.trim()) out.title = r.title.trim().slice(0, 120);
  if (Array.isArray(r.extensions)) {
    const exts: string[] = [];
    for (const e of r.extensions) {
      if (typeof e !== 'string') continue;
      const x = e.trim().toLowerCase().replace(/^\.+/, '');
      if (EXT_RE.test(x) && !exts.includes(x)) exts.push(x);
      if (exts.length >= FS_MAX_EXTENSIONS) break;
    }
    if (exts.length > 0) out.extensions = exts;
  }
  return out;
}

/** Nome de arquivo como um único segmento seguro (sem separadores, controle ou `.`/`..`). */
export function normalizeFsName(raw: unknown): string {
  if (typeof raw !== 'string') throw new Error('nome de arquivo inválido');
  let limpo = '';
  for (const ch of raw) {
    const code = ch.codePointAt(0) ?? 0;
    if (code >= 0x20 && code !== 0x7f) limpo += ch;
  }
  limpo = limpo.trim();
  const base = limpo.split(/[\\/]/).pop()?.trim() ?? '';
  if (!base || base === '.' || base === '..' || base.length > 200 || /[:*?"<>|]/.test(base) || /[. ]$/.test(base)) {
    throw new Error('nome de arquivo inválido');
  }
  // Executáveis, scripts e atalhos: o nome vem do suplemento (dado não confiável), mesmo que o usuário escolha a pasta.
  if (isBlockedOutputExtension(base)) throw new Error('tipo de arquivo não permitido para suplementos');
  return base;
}

/** Valida/normaliza as opções de `saveBegin`. */
export function normalizeFsSaveOptions(raw: unknown): FsSaveBeginOptions {
  if (raw === null || raw === undefined || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new Error('opções de gravação inválidas');
  }
  const r = raw as { name?: unknown; mime?: unknown };
  const name = normalizeFsName(r.name);
  const out: FsSaveBeginOptions = { name };
  if (typeof r.mime === 'string' && r.mime.trim()) out.mime = r.mime.trim().slice(0, 100);
  return out;
}

/** Id de sessão de gravação vindo do script: string curta e não vazia. */
export function requireFsId(raw: unknown): string {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > 128) throw new Error('id de gravação inválido');
  return raw;
}

/** Converte bytes recebidos do Worker (`Uint8Array`/`ArrayBuffer`/view) em `Uint8Array`. */
export function asFsBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (Object.prototype.toString.call(value) === '[object ArrayBuffer]') return new Uint8Array(value as ArrayBuffer);
  if (ArrayBuffer.isView(value)) {
    const v = value as ArrayBufferView;
    return new Uint8Array(v.buffer, v.byteOffset, v.byteLength);
  }
  throw new Error('bytes devem ser Uint8Array ou ArrayBuffer');
}

/** Bytes de um arquivo para gravação: string vira UTF-8; o resto precisa ser binário. */
export function toFsSaveBytes(value: unknown): Uint8Array {
  if (typeof value === 'string') return new TextEncoder().encode(value);
  return asFsBytes(value);
}

/**
 * Portão de permissões da porta de arquivos: confere `io.file` em cada chamada e fixa o `pluginId` (o script nunca
 * escolhe de quem é a sessão). A implementação no app ainda confere o dono de cada id de gravação.
 */
export function pluginFsApi(port: FsPort, pluginId: string, granted: () => readonly string[]): PluginFsApi {
  const need = (): void => {
    if (!granted().includes(CAP_IO_FILE)) throw new PermissionDeniedError(CAP_IO_FILE);
  };
  const api: PluginFsApi = {
    async pick(opts) {
      need();
      return port.pick(pluginId, sanitizeFsPickOptions(opts));
    },
    async saveBegin(opts) {
      need();
      return port.saveBegin(pluginId, normalizeFsSaveOptions(opts));
    },
    async saveChunk(id, bytes) {
      need();
      return port.saveChunk(pluginId, requireFsId(id), asFsBytes(bytes));
    },
    async saveEnd(id) {
      need();
      return port.saveEnd(pluginId, requireFsId(id));
    },
    async saveAbort(id) {
      need();
      return port.saveAbort(pluginId, requireFsId(id));
    },
    async save(name, bytes, mime) {
      need();
      const data = toFsSaveBytes(bytes);
      const begin = await api.saveBegin({ name, ...(typeof mime === 'string' && mime.trim() ? { mime: mime.trim() } : {}) });
      if (!begin) throw new Error('cancelled: gravação cancelada pelo usuário');
      try {
        for (let offset = 0; offset < data.byteLength; offset += FS_SAVE_SLICE_BYTES) {
          await api.saveChunk(begin.id, data.slice(offset, Math.min(offset + FS_SAVE_SLICE_BYTES, data.byteLength)));
        }
        return await api.saveEnd(begin.id);
      } catch (e) {
        try {
          await api.saveAbort(begin.id);
        } catch {
          /* o erro original é o que importa */
        }
        throw e;
      }
    },
  };
  return api;
}
