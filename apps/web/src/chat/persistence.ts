/**
 * Persistência do chat: várias sessões (threads) por projeto.
 *
 * IndexedDB (`hestia-chat`) é o caminho principal; `localStorage` é o reserva quando o banco não existe, falha ou a
 * cota estoura. Nada aqui lança para a UI: leitura corrompida vira `null`, escrita recusada é ignorada (o chat segue
 * em memória). Nenhuma chave de modelo é guardada — só as mensagens que o humano já vê.
 */

import { CHAT_LIMITS, type ChatImage, type ChatMessage, type ChatRole, type ChatThread } from './types.ts';

const DB_NAME = 'hestia-chat';
const DB_VERSION = 2;
/** Armazém antigo (uma thread por projeto, chave = projectId); só é LIDO, para não perder conversas já gravadas. */
const STORE_LEGADO = 'threads';
/** Armazém atual: uma linha por sessão (chave = id da thread, índice por projeto). */
const STORE = 'sessoes';
const INDICE_PROJETO = 'projectId';
/** Reserva local antigo (uma thread por projeto) e atual (lista de sessões do projeto). */
const LOCAL_LEGADO = 'hestia.chat.thread.';
const LOCAL_PREFIX = 'hestia.chat.sessoes.';

/** O mínimo de `Storage` usado (permite memória nos testes). */
export interface ChatStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ChatPersistence {
  /** Sessão mais recente do projeto (ou `null`). */
  load(projectId: string): Promise<ChatThread | null>;
  /** Todas as sessões do projeto, da mais recente para a mais antiga. Nunca devolve sessão de outro projeto. */
  list(projectId: string): Promise<ChatThread[]>;
  save(thread: ChatThread): Promise<void>;
  /** Apaga UMA sessão. */
  remove(projectId: string, threadId: string): Promise<void>;
  /** Apaga todas as sessões do projeto. */
  clear(projectId: string): Promise<void>;
}

export interface ChatPersistenceOptions {
  /** `null` desliga o IndexedDB (força o `localStorage`). */
  readonly idb?: IDBFactory | null;
  /** `null` desliga o reserva local. */
  readonly storage?: ChatStorage | null;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const PAPEIS: readonly ChatRole[] = ['system', 'user', 'assistant'];

function normalizarImagem(v: unknown): ChatImage | null {
  if (!isRecord(v) || v.mime !== 'image/png' || typeof v.base64 !== 'string') return null;
  if (v.base64.length === 0 || v.base64.length > CHAT_LIMITS.maxImageBase64) return null;
  const imagem: { mime: 'image/png'; base64: string; width?: number; height?: number; caption?: string } = { mime: 'image/png', base64: v.base64 };
  if (typeof v.width === 'number' && Number.isFinite(v.width)) imagem.width = v.width;
  if (typeof v.height === 'number' && Number.isFinite(v.height)) imagem.height = v.height;
  if (typeof v.caption === 'string' && v.caption.trim()) imagem.caption = v.caption.trim().slice(0, 200);
  return imagem;
}

function normalizarMensagem(v: unknown): ChatMessage | null {
  if (!isRecord(v)) return null;
  const id = typeof v.id === 'string' && v.id.length > 0 && v.id.length <= 128 ? v.id : null;
  const role = PAPEIS.find((p) => p === v.role);
  if (!id || !role || typeof v.text !== 'string') return null;
  const teto = role === 'assistant' ? CHAT_LIMITS.maxReplyChars : CHAT_LIMITS.maxMessageChars;
  const at = typeof v.at === 'number' && Number.isFinite(v.at) && v.at > 0 ? v.at : Date.now();
  const imagens = Array.isArray(v.images)
    ? v.images.slice(0, CHAT_LIMITS.maxImages).map(normalizarImagem).filter((i): i is ChatImage => i !== null)
    : [];
  return {
    id,
    role,
    text: v.text.slice(0, teto),
    at,
    ...(imagens.length ? { images: imagens } : {}),
  };
}

/** Aceita só o que o contrato promete; qualquer outra coisa é descartada. */
export function normalizarThread(v: unknown, projectId: string): ChatThread | null {
  if (!isRecord(v) || typeof v.id !== 'string' || v.id.length === 0) return null;
  if (v.projectId !== projectId) return null;
  const mensagens = Array.isArray(v.messages)
    ? v.messages.map(normalizarMensagem).filter((m): m is ChatMessage => m !== null)
    : [];
  const title = typeof v.title === 'string' && v.title.trim() ? v.title.trim().slice(0, 200) : 'Conversa';
  const updatedAt = typeof v.updatedAt === 'number' && Number.isFinite(v.updatedAt) ? v.updatedAt : Date.now();
  return { id: v.id.slice(0, 128), projectId, title, messages: mensagens, updatedAt };
}

/** Só no navegador: em Node (testes) `window` não existe e nem toca no `localStorage` experimental. */
function armazenamentoPadrao(): ChatStorage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}

export function createChatPersistence(options: ChatPersistenceOptions = {}): ChatPersistence {
  const idb = options.idb !== undefined ? options.idb : typeof indexedDB === 'undefined' ? null : indexedDB;
  const storage = options.storage !== undefined ? options.storage : armazenamentoPadrao();
  let banco: Promise<IDBDatabase | null> | null = null;

  const abrirBanco = (): Promise<IDBDatabase | null> => {
    if (!idb) return Promise.resolve(null);
    if (banco) return banco;
    banco = new Promise<IDBDatabase | null>((resolve) => {
      let concluido = false;
      const fim = (db: IDBDatabase | null): void => {
        if (concluido) return;
        concluido = true;
        resolve(db);
      };
      try {
        const pedido = idb.open(DB_NAME, DB_VERSION);
        pedido.onupgradeneeded = () => {
          const db = pedido.result;
          if (!db.objectStoreNames.contains(STORE_LEGADO)) db.createObjectStore(STORE_LEGADO, { keyPath: 'projectId' });
          if (!db.objectStoreNames.contains(STORE)) {
            const loja = db.createObjectStore(STORE, { keyPath: 'id' });
            loja.createIndex(INDICE_PROJETO, 'projectId', { unique: false });
          }
        };
        pedido.onsuccess = () => fim(pedido.result);
        pedido.onerror = () => fim(null);
        pedido.onblocked = () => fim(null);
      } catch {
        fim(null);
      }
    });
    return banco;
  };

  /** Executa um pedido numa transação e devolve o resultado (ou `fallback` em qualquer falha). */
  const transacao = async <T>(modo: IDBTransactionMode, lojas: string[], fn: (tx: IDBTransaction) => IDBRequest<T> | null, fallback: T): Promise<T> => {
    const db = await abrirBanco();
    if (!db) return fallback;
    return new Promise<T>((resolve) => {
      let concluido = false;
      const fim = (v: T): void => {
        if (concluido) return;
        concluido = true;
        resolve(v);
      };
      try {
        const tx = db.transaction(lojas, modo);
        const pedido = fn(tx);
        if (modo === 'readonly') {
          if (pedido) {
            pedido.onsuccess = () => fim(pedido.result);
            pedido.onerror = () => fim(fallback);
          } else fim(fallback);
          tx.onabort = () => fim(fallback);
        } else {
          tx.oncomplete = () => fim(true as unknown as T);
          tx.onerror = () => fim(false as unknown as T);
          tx.onabort = () => fim(false as unknown as T);
        }
      } catch {
        fim(fallback);
      }
    });
  };

  const lerBancoLista = (projectId: string): Promise<unknown[]> =>
    transacao<unknown[]>('readonly', [STORE], (tx) => tx.objectStore(STORE).index(INDICE_PROJETO).getAll(projectId), []);

  const lerBancoLegado = (projectId: string): Promise<unknown> =>
    transacao<unknown>('readonly', [STORE_LEGADO], (tx) => tx.objectStore(STORE_LEGADO).get(projectId), null);

  const gravarBanco = (thread: ChatThread): Promise<boolean> =>
    transacao<boolean>('readwrite', [STORE], (tx) => {
      tx.objectStore(STORE).put(thread);
      return null;
    }, false);

  const apagarBanco = (projectId: string, threadId: string | null): Promise<boolean> =>
    transacao<boolean>('readwrite', [STORE, STORE_LEGADO], (tx) => {
      const sessoes = tx.objectStore(STORE);
      if (threadId === null) {
        const cursor = sessoes.index(INDICE_PROJETO).openKeyCursor(IDBKeyRange.only(projectId));
        cursor.onsuccess = () => {
          const c = cursor.result;
          if (!c) return;
          sessoes.delete(c.primaryKey);
          c.continue();
        };
        tx.objectStore(STORE_LEGADO).delete(projectId);
      } else {
        sessoes.delete(threadId);
        // A thread antiga (uma por projeto) só some se for esta mesma.
        const legado = tx.objectStore(STORE_LEGADO).get(projectId);
        legado.onsuccess = () => {
          const r = legado.result as { id?: unknown } | undefined;
          if (r && r.id === threadId) tx.objectStore(STORE_LEGADO).delete(projectId);
        };
      }
      return null;
    }, false);

  const lerListaLocal = (projectId: string): unknown[] => {
    if (!storage) return [];
    try {
      const bruto = storage.getItem(LOCAL_PREFIX + projectId);
      const v = bruto === null ? null : (JSON.parse(bruto) as unknown);
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  };

  const lerLegadoLocal = (projectId: string): unknown => {
    if (!storage) return null;
    try {
      const bruto = storage.getItem(LOCAL_LEGADO + projectId);
      return bruto === null ? null : (JSON.parse(bruto) as unknown);
    } catch {
      return null;
    }
  };

  const gravarListaLocal = (projectId: string, lista: readonly ChatThread[]): void => {
    if (!storage) return;
    try {
      if (lista.length === 0) storage.removeItem(LOCAL_PREFIX + projectId);
      else storage.setItem(LOCAL_PREFIX + projectId, JSON.stringify(lista));
    } catch {
      // Cota cheia ou armazenamento bloqueado: a conversa continua só em memória.
    }
  };

  const gravarLocal = (thread: ChatThread): void => {
    const outras = lerListaLocal(thread.projectId)
      .map((v) => normalizarThread(v, thread.projectId))
      .filter((t): t is ChatThread => t !== null && t.id !== thread.id);
    gravarListaLocal(thread.projectId, [thread, ...outras]);
  };

  const apagarLocal = (projectId: string, threadId: string | null): void => {
    if (!storage) return;
    try {
      if (threadId === null) {
        storage.removeItem(LOCAL_PREFIX + projectId);
        storage.removeItem(LOCAL_LEGADO + projectId);
        return;
      }
      const restantes = lerListaLocal(projectId)
        .map((v) => normalizarThread(v, projectId))
        .filter((t): t is ChatThread => t !== null && t.id !== threadId);
      gravarListaLocal(projectId, restantes);
      const legado = normalizarThread(lerLegadoLocal(projectId), projectId);
      if (legado && legado.id === threadId) storage.removeItem(LOCAL_LEGADO + projectId);
    } catch {
      // Nada a fazer: sem armazenamento não há cópia para apagar.
    }
  };

  const listar = async (projectId: string): Promise<ChatThread[]> => {
    const porId = new Map<string, ChatThread>();
    const fontes: unknown[] = [
      ...(await lerBancoLista(projectId)),
      await lerBancoLegado(projectId),
      ...lerListaLocal(projectId),
      lerLegadoLocal(projectId),
    ];
    for (const bruto of fontes) {
      const t = normalizarThread(bruto, projectId);
      if (!t) continue;
      const existente = porId.get(t.id);
      if (!existente || t.updatedAt > existente.updatedAt) porId.set(t.id, t);
    }
    return [...porId.values()].sort((a, b) => b.updatedAt - a.updatedAt);
  };

  return {
    async list(projectId) {
      return listar(projectId);
    },
    async load(projectId) {
      return (await listar(projectId))[0] ?? null;
    },
    async save(thread) {
      const ok = await gravarBanco(thread);
      if (!ok) gravarLocal(thread);
    },
    async remove(projectId, threadId) {
      await apagarBanco(projectId, threadId);
      apagarLocal(projectId, threadId);
    },
    async clear(projectId) {
      await apagarBanco(projectId, null);
      apagarLocal(projectId, null);
    },
  };
}
