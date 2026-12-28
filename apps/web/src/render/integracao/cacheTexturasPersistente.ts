/**
 * Cache persistente de metadados de textura (IndexedDB) para reaberturas e outros projetos com os mesmos materiais.
 *
 * Guarda apenas `{ chave, nome, blake3, atualizadoEm }` — nunca os bytes PNG (os bytes já moram no disco do cache do
 * app desktop). Ao reabrir com a memória limpa, os registros são conferidos contra o disco (`render_verificar_texturas`)
 * antes de serem aceitos: arquivo apagado ou hash divergente invalida a entrada e força recomputar.
 * Degrada silenciosamente quando `indexedDB` não existe (testes Node / navegador restrito).
 */

export interface RegistroCacheTextura {
  chave: string;
  nome: string;
  blake3: string;
  atualizadoEm: number;
}

const DB_NAME = 'hestia-render-texturas-v1';
const STORE_NAME = 'texturas';
const MAX_ENTRADAS = 2000;

let dbPromessa: Promise<IDBDatabase | null> | null = null;

function abrirDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromessa) return dbPromessa;
  dbPromessa = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'chave' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          db.close();
          dbPromessa = null;
        };
        resolve(db);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromessa;
}

export async function carregarCacheTexturasPersistente(): Promise<RegistroCacheTextura[]> {
  const db = await abrirDb();
  if (!db) return [];
  return new Promise<RegistroCacheTextura[]>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => {
        const raw = Array.isArray(req.result) ? req.result : [];
        resolve(
          raw.filter(
            (r): r is RegistroCacheTextura =>
              Boolean(r) && typeof r.chave === 'string' && typeof r.nome === 'string' && typeof r.blake3 === 'string',
          ),
        );
      };
      req.onerror = () => resolve([]);
    } catch {
      resolve([]);
    }
  });
}

export async function salvarRegistroCacheTextura(chave: string, nome: string, blake3: string): Promise<void> {
  const db = await abrirDb();
  if (!db) return;
  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put({ chave, nome, blake3, atualizadoEm: Date.now() } satisfies RegistroCacheTextura);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function podarCacheTexturasPersistente(): Promise<void> {
  const db = await abrirDb();
  if (!db) return;
  const todos = await carregarCacheTexturasPersistente();
  if (todos.length <= MAX_ENTRADAS) return;
  todos.sort((a, b) => a.atualizadoEm - b.atualizadoEm);
  const remover = todos.slice(0, todos.length - MAX_ENTRADAS);
  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      for (const r of remover) store.delete(r.chave);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function limparCacheTexturasPersistente(): Promise<void> {
  const db = await abrirDb();
  if (!db) return;
  return new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}
