import { createZip } from '@hestia/io';
import { createEmptyProject, ProjectStore } from '@hestia/model';
import { ContributionRegistry, installWorkerRuntime, type WorkerLike } from '@hestia/plugin-api';
import { describe, expect, it } from 'vitest';
import { CatalogClient, type CatalogFetch, type CatalogIndex } from './catalog.ts';
import { createModelPort } from './appModelPort.ts';
import { MemoryPackageStore } from './installer.ts';
import { SupplementRuntime } from './supRuntime.ts';

const ID = 'dev.exemplo.bloq';

function worker(): WorkerLike {
  const scope = { postMessage: (_m: unknown) => undefined, onmessage: null as ((e: { data: unknown }) => void) | null };
  let morto = false;
  const w: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (m) => { if (!morto) setTimeout(() => scope.onmessage?.({ data: m }), 0); },
    terminate: () => { morto = true; },
  };
  scope.postMessage = (m: unknown) => { if (!morto) setTimeout(() => w.onmessage?.({ data: m }), 0); };
  installWorkerRuntime(scope, {
    loadModule: (code) => import(/* @vite-ignore */ `data:text/javascript;base64,${Buffer.from(code).toString('base64')}`) as Promise<Record<string, unknown>>,
  });
  return w;
}

function bytes(): Uint8Array {
  return createZip([
    {
      path: 'manifest.json',
      data: JSON.stringify({
        manifestVersion: 2, id: ID, name: 'Bloqueável', version: '1.0.0', hestiaApi: '1.0', runtime: 'script',
        entry: 'main.js', capabilities: ['model.read'], author: 'Fulana', license: 'MIT', description: 'Teste',
      }),
    },
    { path: 'main.js', data: 'export function activate() { return 1; }' },
  ]);
}

function indexCom(blocked: CatalogIndex['blocked']): CatalogIndex {
  return { formatVersion: 1, entries: [], blocked };
}

function makeRuntime(store: MemoryPackageStore, provider?: () => Promise<CatalogIndex | null>, workers = { n: 0 }): SupplementRuntime {
  const projeto = new ProjectStore(createEmptyProject());
  const { model, data } = createModelPort(() => projeto);
  return new SupplementRuntime({
    store,
    createWorker: () => { workers.n += 1; return worker(); },
    registry: new ContributionRegistry(),
    model,
    data,
    defer: (fn) => fn(),
    ...(provider ? { catalogBlockProvider: provider } : {}),
  });
}

async function instalarHabilitado(store: MemoryPackageStore): Promise<void> {
  const rt = makeRuntime(store);
  expect(await rt.install({ kind: 'package', bytes: bytes() })).toMatchObject({ ok: true });
  const pkg = (await store.get(ID))!;
  await store.put(ID, { ...pkg, enabled: true, grants: ['model.read'] });
}

describe('releitura curta do índice de bloqueio', () => {
  it('lê o índice e devolve null sem rede ou quando estoura o tempo limite', async () => {
    const texto = JSON.stringify(indexCom([{ id: ID, versions: ['1.0.0'], reason: 'falha de segurança' }]));
    const okFetch: CatalogFetch = async () => {
      const b = new TextEncoder().encode(texto);
      return { ok: true, status: 200, arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer };
    };
    const client = new CatalogClient({ fetch: okFetch, indexUrl: 'https://exemplo.invalid/catalogo.json' });
    const idx = await client.reloadBlockedIndex(1000);
    expect(idx?.blocked).toEqual([{ id: ID, versions: ['1.0.0'], reason: 'falha de segurança' }]);

    const offline = new CatalogClient({ fetch: async () => { throw new Error('sem rede'); }, indexUrl: 'https://exemplo.invalid/catalogo.json' });
    expect(await offline.reloadBlockedIndex(50)).toBeNull();

    const lento = new CatalogClient({
      fetch: (_url, init) => new Promise<never>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('abortado')));
      }),
      indexUrl: 'https://exemplo.invalid/catalogo.json',
    });
    const inicio = Date.now();
    expect(await lento.reloadBlockedIndex(20)).toBeNull();
    expect(Date.now() - inicio).toBeLessThan(1000);
  });
});

describe('bloqueio do catálogo ao iniciar e ao ativar (S14)', () => {
  it('ao iniciar o app, plugin bloqueado fica desativado com aviso e sem Worker', async () => {
    const store = new MemoryPackageStore();
    await instalarHabilitado(store);
    const workers = { n: 0 };
    const rt = makeRuntime(store, async () => indexCom([{ id: ID, versions: ['1.0.0'], reason: 'falha de segurança' }]), workers);
    await rt.boot();
    expect((await store.get(ID))?.enabled).toBe(false);
    const row = rt.snapshot().find((r) => r.id === ID);
    expect(row).toMatchObject({ state: 'disabled', enabled: false, blockedReason: 'falha de segurança' });
    expect(workers.n).toBe(0);
  });

  it('ao ativar plugin já instalado e bloqueado, recusa e mantém desativado; sem rede nada muda', async () => {
    const store = new MemoryPackageStore();
    await instalarHabilitado(store);
    const pkg = (await store.get(ID))!;
    await store.put(ID, { ...pkg, enabled: false });
    const workers = { n: 0 };
    let bloqueado = true;
    const rt = makeRuntime(store, async () => (bloqueado ? indexCom([{ id: ID, versions: ['*'], reason: 'malicioso' }]) : indexCom([])), workers);
    await rt.refresh();
    await rt.setEnabled(ID, true);
    expect((await store.get(ID))?.enabled).toBe(false);
    expect(rt.snapshot().find((r) => r.id === ID)).toMatchObject({ state: 'disabled', blockedReason: 'malicioso' });
    expect(workers.n).toBe(0);

    // Catálogo libera (ou sem rede/sem bloqueio): ativação funciona normalmente.
    bloqueado = false;
    await rt.setEnabled(ID, true);
    expect((await store.get(ID))?.enabled).toBe(true);
    expect(rt.snapshot().find((r) => r.id === ID)).toMatchObject({ state: 'active' });
    expect(rt.snapshot().find((r) => r.id === ID)?.blockedReason).toBeUndefined();
    expect(workers.n).toBe(1);

    // Sem rede: provider devolve null e o plugin habilitado segue ativando no boot.
    const store2 = new MemoryPackageStore();
    await instalarHabilitado(store2);
    const w2 = { n: 0 };
    const rt2 = makeRuntime(store2, async () => null, w2);
    await rt2.boot();
    expect((await store2.get(ID))?.enabled).toBe(true);
    expect(rt2.snapshot().find((r) => r.id === ID)?.state).toBe('active');
    expect(w2.n).toBe(1);
  });
});
