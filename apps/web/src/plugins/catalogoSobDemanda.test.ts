import { createEmptyProject, ProjectStore } from '@hestia/model';
import { ContributionRegistry } from '@hestia/plugin-api';
import { describe, expect, it } from 'vitest';
import { iniciarCargaDoCatalogo } from '../ui/dialogs/CatalogPanel.tsx';
import { createModelPort } from './appModelPort.ts';
import {
  CatalogClient,
  type CatalogFetchResponse,
  type CatalogLoadResult,
  type CatalogIndex,
} from './catalog.ts';
import { MemoryPackageStore } from './installer.ts';
import { cachedCatalogBlockProvider } from './supApp.ts';
import { SupplementRuntime } from './supRuntime.ts';

const VAZIO = JSON.stringify({ formatVersion: 1, entries: [], blocked: [] });

function resposta(texto = VAZIO): CatalogFetchResponse {
  const bytes = new TextEncoder().encode(texto);
  return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
}

async function esperar(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

function runtimeComProvedor(provider: () => Promise<CatalogIndex | null>): SupplementRuntime {
  const projeto = new ProjectStore(createEmptyProject());
  const { model, data } = createModelPort(() => projeto);
  return new SupplementRuntime({
    store: new MemoryPackageStore(),
    createWorker: () => { throw new Error('não deveria criar Worker sem suplemento'); },
    registry: new ContributionRegistry(),
    model,
    data,
    defer: (fn) => fn(),
    catalogBlockProvider: provider,
  });
}

describe('D13: índice do catálogo só ao abrir a aba, nunca na carga do app', () => {
  it('carregar o app não faz nenhuma requisição ao índice; abrir a aba faz uma', async () => {
    let chamadas = 0;
    const client = new CatalogClient({
      fetch: async () => { chamadas += 1; return resposta(); },
    });
    const provider = cachedCatalogBlockProvider(client);

    // Início do app (boot do runtime com o provedor real): sem cache, nenhuma rede.
    const rt = runtimeComProvedor(provider);
    await rt.boot();
    expect(chamadas).toBe(0);
    expect(client.indexCache).toBeNull();

    // Abrir a aba Catálogo: uma leitura do índice.
    let aberto: CatalogLoadResult | null = null;
    iniciarCargaDoCatalogo(client, (r) => { aberto = r; });
    await esperar();
    expect(chamadas).toBe(1);
    expect(aberto).toMatchObject({ ok: true });

    // Depois da aba aberta, o bloqueio usa o índice em cache sem nova rede.
    expect(await provider()).toMatchObject({ formatVersion: 1, entries: [] });
    expect(chamadas).toBe(1);
  });

  it('Tentar novamente força uma nova leitura; Atualizar também relê o índice', async () => {
    let chamadas = 0;
    const client = new CatalogClient({ fetch: async () => { chamadas += 1; return resposta(); } });
    let r: CatalogLoadResult | null = null;
    iniciarCargaDoCatalogo(client, (x) => { r = x; });
    await esperar();
    expect(chamadas).toBe(1);
    expect(r).toMatchObject({ ok: true });
    iniciarCargaDoCatalogo(client, (x) => { r = x; }, true);
    await esperar();
    expect(chamadas).toBe(2);
    expect(r).toMatchObject({ ok: true });
  });

  it('falha de rede vira estado sem rede, tratada e sem rejeição solta', async () => {
    const client = new CatalogClient({
      fetch: async () => { throw new Error('offline'); },
    });
    let r: CatalogLoadResult | null = null;
    expect(() => iniciarCargaDoCatalogo(client, (x) => { r = x; })).not.toThrow();
    await esperar();
    expect(r).toMatchObject({ ok: false, code: 'network' });
    expect(client.indexCache).toBeNull();

    const rejeitando = { loadIndex: () => Promise.reject(new Error('sem rede')) } as unknown as CatalogClient;
    let r2: CatalogLoadResult | null = null;
    iniciarCargaDoCatalogo(rejeitando, (x) => { r2 = x; });
    await esperar();
    expect(r2).toMatchObject({ ok: false, code: 'network' });
  });

  it('índice 404 vira estado tratado, sem lançar', async () => {
    const client = new CatalogClient({
      fetch: async () => ({ ok: false, status: 404, arrayBuffer: async () => new ArrayBuffer(0) }),
    });
    let r: CatalogLoadResult | null = null;
    iniciarCargaDoCatalogo(client, (x) => { r = x; });
    await esperar();
    expect(r).toMatchObject({ ok: false, code: 'http', status: 404 });
  });
});
