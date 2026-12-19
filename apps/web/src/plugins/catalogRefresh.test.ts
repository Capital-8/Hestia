import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { useI18n } from '../editor/i18n.ts';
import { CatalogPanel, CatalogRefreshButton } from '../ui/dialogs/CatalogPanel.tsx';
import {
  CATALOG_REFRESH_TIMEOUT_MS,
  CATALOG_STALE_MS,
  CatalogClient,
  type CatalogFetchResponse,
} from './catalog.ts';
import type { SupplementRuntime } from './supRuntime.ts';

const VAZIO = JSON.stringify({ formatVersion: 1, entries: [], blocked: [] });
function resposta(): CatalogFetchResponse {
  const bytes = new TextEncoder().encode(VAZIO);
  return { ok: true, status: 200, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
}

describe('catálogo: releitura manual e automática após 10 minutos', () => {
  it('o cache vale por 10 minutos e depois a abertura da aba relê sozinha', async () => {
    let agora = 1_000_000;
    let chamadas = 0;
    const client = new CatalogClient({
      timeoutMs: 50,
      now: () => agora,
      fetch: async () => { chamadas += 1; return resposta(); },
    });
    expect(CATALOG_STALE_MS).toBe(600_000);
    expect((await client.loadIndex()).ok).toBe(true);
    expect(chamadas).toBe(1);

    agora += 9 * 60 * 1000;
    expect((await client.loadIndex()).ok).toBe(true);
    expect(chamadas).toBe(1);

    agora += 2 * 60 * 1000; // passou de 10 minutos
    expect((await client.loadIndex()).ok).toBe(true);
    expect(chamadas).toBe(2);
  });

  it('o botão Atualizar força a releitura e usa tempo limite curto', async () => {
    let chamadas = 0;
    const client = new CatalogClient({ timeoutMs: 1000, fetch: async () => { chamadas += 1; return resposta(); } });
    await client.loadIndex();
    expect(chamadas).toBe(1);
    expect(await client.refreshIndex()).toMatchObject({ ok: true });
    expect(chamadas).toBe(2);
    expect(CATALOG_REFRESH_TIMEOUT_MS).toBe(5000);

    const lento = new CatalogClient({
      timeoutMs: 1000,
      fetch: (_url, init) => new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('abortado')));
      }),
    });
    const inicio = performance.now();
    expect(await lento.refreshIndex(30)).toMatchObject({ ok: false, code: 'network' });
    expect(performance.now() - inicio).toBeLessThan(500);
  });

  it('botão da barra tem ícone do kit, texto traduzido e estado de carregando sem travar', () => {
    useI18n.setState({ lang: 'pt' });
    const pronto = renderToStaticMarkup(createElement(CatalogRefreshButton, { loading: false, onRefresh: () => undefined }));
    expect(pronto).toContain('>Atualizar<');
    expect(pronto).toContain('btn small');
    expect(pronto).toContain('<svg');
    expect(pronto).not.toContain('disabled=""');
    const carregando = renderToStaticMarkup(createElement(CatalogRefreshButton, { loading: true, onRefresh: () => undefined }));
    expect(carregando).toContain('>Atualizando…<');
    expect(carregando).toContain('disabled=""');
    expect(carregando).toContain('aria-busy="true"');
  });

  it('a barra do catálogo inclui o botão Atualizar', () => {
    useI18n.setState({ lang: 'pt' });
    const html = renderToStaticMarkup(createElement(CatalogPanel, {
      rt: {} as SupplementRuntime,
      rows: [],
      client: {} as CatalogClient,
      onReview: () => undefined,
    }));
    expect(html).toContain('>Atualizar<');
    expect(html).toContain('Carregando catálogo…');
  });
});
