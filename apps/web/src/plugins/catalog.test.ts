import { describe, expect, it } from 'vitest';
import {
  CATALOG_FORMAT_VERSION,
  CATALOG_INDEX_URL,
  CATALOG_MAX_DESCRIPTION_CHARS,
  CATALOG_MAX_IMAGE_BYTES,
  CatalogClient,
  blockReason,
  compareSemver,
  entryNeedsUpdate,
  filterCatalogEntries,
  installedBlocked,
  parseCatalogIndex,
  type CatalogEntry,
  type CatalogFetch,
  type CatalogFetchResponse,
  type CatalogIndex,
} from './catalog.ts';

const RAW = 'https://raw.githubusercontent.com/engdennylsonsantos-cloud/Hestia-suplementos/main/';

function entry(over: Partial<CatalogEntry> = {}): CatalogEntry {
  return {
    id: 'dev.exemplo.ferramenta',
    name: 'Ferramenta de exemplo',
    version: '1.2.0',
    author: 'Fulana de Tal',
    license: 'MIT',
    description: { pt: 'Ajuda a conferir paredes.', en: 'Helps check walls.' },
    image: `${RAW}imagens/dev.exemplo.ferramenta.png`,
    package: { url: `${RAW}pacotes/dev.exemplo.ferramenta/1.2.0.hestiapkg`, sha256: 'a'.repeat(64), size: 1024 },
    permissions: ['model.read', 'model.write'],
    badge: 'community',
    ...over,
  };
}

function index(entries: CatalogEntry[] = [entry()], blocked: CatalogIndex['blocked'] = []): CatalogIndex {
  return { formatVersion: 1, entries, blocked };
}

function textResponse(text: string, status = 200): CatalogFetchResponse {
  const bytes = new TextEncoder().encode(text);
  return { ok: status >= 200 && status < 300, status, arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
}
function bytesResponse(bytes: Uint8Array, status = 200, headers?: CatalogFetchResponse['headers']): CatalogFetchResponse {
  return { ok: status >= 200 && status < 300, status, ...(headers ? { headers } : {}), arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
}
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const WEBP = new TextEncoder().encode('RIFF0000WEBP');

describe('índice do catálogo: esquema e limites', () => {
  it('aceita índice válido e limita descrição por idioma', () => {
    const ok = parseCatalogIndex(JSON.stringify(index()));
    expect(ok.ok).toBe(true);
    if (ok.ok) {
      expect(ok.index.formatVersion).toBe(CATALOG_FORMAT_VERSION);
      expect(ok.index.entries[0]).toEqual(entry());
      expect(CATALOG_INDEX_URL).toBe('https://raw.githubusercontent.com/engdennylsonsantos-cloud/Hestia-suplementos/main/catalogo.json');
    }
    const withEs = entry({ description: { pt: 'A', en: 'B', es: 'C' } });
    expect(parseCatalogIndex(JSON.stringify(index([withEs]))).ok).toBe(true);
    const long = entry({ description: { pt: 'x'.repeat(CATALOG_MAX_DESCRIPTION_CHARS + 1), en: 'ok' } });
    expect(parseCatalogIndex(JSON.stringify(index([long])))).toMatchObject({ ok: false, code: 'invalid_entry' });
  });

  it('recusa JSON inválido, versão errada e esquema malicioso', () => {
    expect(parseCatalogIndex('{')).toMatchObject({ ok: false, code: 'invalid_json' });
    expect(parseCatalogIndex(JSON.stringify({ formatVersion: 2, entries: [] }))).toMatchObject({ ok: false, code: 'invalid_version' });
    expect(parseCatalogIndex(JSON.stringify({ formatVersion: 1, entries: 'x' }))).toMatchObject({ ok: false, code: 'invalid_schema' });
    expect(parseCatalogIndex(JSON.stringify(index([entry(), entry()])))).toMatchObject({ ok: false, code: 'duplicate' });
    expect(parseCatalogIndex(JSON.stringify(index([entry({ name: '<img src=x onerror=alert(1)>' })])))).toMatchObject({ ok: false, code: 'invalid_entry' });
    expect(parseCatalogIndex(JSON.stringify(index([entry({ description: { pt: '<b>oi</b>', en: 'ok' } })])))).toMatchObject({ ok: false, code: 'invalid_entry' });
    expect(parseCatalogIndex(JSON.stringify(index([entry({ permissions: ['model.nope'] })])))).toMatchObject({ ok: false, code: 'invalid_entry' });
    expect(parseCatalogIndex(JSON.stringify(index([entry({ permissions: ['model.read', 'model.read'] })])))).toMatchObject({ ok: false, code: 'invalid_entry' });
    expect(parseCatalogIndex(JSON.stringify(index([entry({ badge: 'gold' as never })])))).toMatchObject({ ok: false, code: 'invalid_entry' });
  });

  it('recusa URLs fora do repositório do catálogo, sem https, com consulta ou travessia', () => {
    const badUrls = [
      'http://raw.githubusercontent.com/engdennylsonsantos-cloud/Hestia-suplementos/main/pacotes/a.hestiapkg',
      'https://evil.example/pacotes/a.hestiapkg',
      `${RAW}pacotes/../../a.hestiapkg`,
      `${RAW}pacotes/a.hestiapkg?x=1`,
      `${RAW}pacotes/a.exe`,
      `${RAW}outro-repo/a.hestiapkg`,
    ];
    for (const url of badUrls) {
      expect(parseCatalogIndex(JSON.stringify(index([entry({ package: { ...entry().package, url } })]))), url).toMatchObject({ ok: false, code: 'invalid_entry' });
    }
    for (const url of [`${RAW}imagens/a.svg`, 'https://evil.example/a.png', `${RAW}imagens/../a.png`, `${RAW}imagens/a.png?x=1`]) {
      expect(parseCatalogIndex(JSON.stringify(index([entry({ image: url })]))), url).toMatchObject({ ok: false, code: 'invalid_entry' });
    }
  });

  it('recusa hash/tamanho inválidos e bloqueados inválidos', () => {
    expect(parseCatalogIndex(JSON.stringify(index([entry({ package: { ...entry().package, sha256: 'A'.repeat(64) } })])))).toMatchObject({ ok: false, code: 'invalid_entry' });
    expect(parseCatalogIndex(JSON.stringify(index([entry({ package: { ...entry().package, size: 0 } })])))).toMatchObject({ ok: false, code: 'invalid_entry' });
    expect(parseCatalogIndex(JSON.stringify(index([entry({ package: { ...entry().package, size: 16 * 1024 * 1024 + 1 } })])))).toMatchObject({ ok: false, code: 'invalid_entry' });
    expect(parseCatalogIndex(JSON.stringify(index([entry()], [{ id: 'dev.exemplo.ferramenta', versions: [], reason: 'x' }])))).toMatchObject({ ok: false, code: 'invalid_blocked' });
    expect(parseCatalogIndex(JSON.stringify(index([entry()], [{ id: 'dev.exemplo.ferramenta', versions: ['1.0.0'], reason: '' }])))).toMatchObject({ ok: false, code: 'invalid_blocked' });
    expect(parseCatalogIndex(JSON.stringify(index([entry()], [{ id: 'dev.exemplo.ferramenta', versions: ['1.0.0'], reason: 'mau' }]))).ok).toBe(true);
  });

  it('índice de 500 entradas é aceito e a busca percorre todas rápido', () => {
    const many = Array.from({ length: 500 }, (_, i) => entry({
      id: `dev.exemplo.ferramenta-${i}`,
      name: `Ferramenta ${String(i).padStart(3, '0')}`,
      description: { pt: `Descrição ${i}`, en: `Description ${i}` },
      package: { ...entry().package, url: `${RAW}pacotes/dev.exemplo.ferramenta-${i}/1.2.0.hestiapkg` },
    }));
    const t0 = performance.now();
    const parsed = parseCatalogIndex(JSON.stringify(index(many)));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.index.entries).toHaveLength(500);
    const found = filterCatalogEntries(parsed.index.entries, 'ferramenta 499');
    expect(found.map((e) => e.id)).toEqual(['dev.exemplo.ferramenta-499']);
    expect(filterCatalogEntries(parsed.index.entries, '').length).toBe(500);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});

describe('atualização e bloqueio', () => {
  it('compara versões e decide quando há atualização', () => {
    expect(compareSemver('1.10.0', '1.2.0')).toBe(1);
    expect(compareSemver('1.2.0', '1.2.0')).toBe(0);
    expect(entryNeedsUpdate({ version: '1.2.1' }, '1.2.0')).toBe(true);
    expect(entryNeedsUpdate({ version: '1.2.0' }, '1.2.0')).toBe(false);
    expect(entryNeedsUpdate({ version: '1.1.9' }, '1.2.0')).toBe(false);
  });

  it('bloqueia por id e versão (ou *) e lista somente instalados bloqueados', () => {
    const idx = index([], [
      { id: 'dev.exemplo.ferramenta', versions: ['1.2.0'], reason: 'falha de segurança' },
      { id: 'dev.exemplo.tudo', versions: ['*'], reason: 'retirado' },
    ]);
    expect(blockReason(idx, 'dev.exemplo.ferramenta', '1.2.0')).toBe('falha de segurança');
    expect(blockReason(idx, 'dev.exemplo.ferramenta', '1.2.1')).toBeNull();
    expect(blockReason(idx, 'dev.exemplo.tudo', '9.9.9')).toBe('retirado');
    expect(installedBlocked(idx, [
      { id: 'dev.exemplo.ferramenta', version: '1.2.0', name: 'Ferramenta' },
      { id: 'dev.exemplo.ok', version: '1.0.0' },
      { id: 'dev.exemplo.tudo', version: '0.1.0' },
    ])).toEqual([
      { id: 'dev.exemplo.ferramenta', version: '1.2.0', name: 'Ferramenta', reason: 'falha de segurança' },
      { id: 'dev.exemplo.tudo', version: '0.1.0', reason: 'retirado' },
    ]);
  });
});

describe('cliente de sessão: cache, falhas e imagens', () => {
  it('não busca nada ao criar; lê o índice uma vez por sessão e devolve mensagem clara sem rede', async () => {
    let calls = 0;
    const fetchFn: CatalogFetch = async () => {
      calls += 1;
      return textResponse(JSON.stringify(index()));
    };
    const client = new CatalogClient({ fetch: fetchFn, timeoutMs: 50 });
    expect(calls).toBe(0);
    const a = await client.loadIndex();
    const b = await client.loadIndex();
    expect(calls).toBe(1);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(a.index).toEqual(b.index);

    let failCalls = 0;
    const offline = new CatalogClient({
      fetch: async () => { failCalls += 1; throw new Error('sem rede'); },
      timeoutMs: 50,
    });
    const r = await offline.loadIndex();
    expect(r).toMatchObject({ ok: false, code: 'network' });
    expect(failCalls).toBe(1);
    await offline.loadIndex();
    expect(failCalls).toBe(2);
  });

  it('trata HTTP e tamanho acima do limite', async () => {
    const notFound = new CatalogClient({ fetch: async () => textResponse('', 404), timeoutMs: 50 });
    expect(await notFound.loadIndex()).toMatchObject({ ok: false, code: 'http', status: 404 });
    const huge = new CatalogClient({
      fetch: async () => bytesResponse(new Uint8Array(2 * 1024 * 1024 + 1), 200, { get: () => null }),
      timeoutMs: 50,
    });
    expect(await huge.loadIndex()).toMatchObject({ ok: false, code: 'too_large' });
  });

  it('imagem: valida URL, limite de 500 KB, assinatura PNG/JPEG/WebP e cacheia por URL', async () => {
    const fetched: string[] = [];
    const client = new CatalogClient({
      timeoutMs: 50,
      makeImageUrl: (_b, m) => `blob:${m}`,
      fetch: async (url) => {
        fetched.push(url);
        if (url.includes('grande')) return bytesResponse(new Uint8Array(CATALOG_MAX_IMAGE_BYTES + 1));
        if (url.endsWith('.png')) return bytesResponse(PNG);
        if (url.endsWith('.jpg')) return bytesResponse(JPG);
        if (url.endsWith('.webp')) return bytesResponse(WEBP);
        return bytesResponse(new Uint8Array(CATALOG_MAX_IMAGE_BYTES + 1));
      },
    });
    const url = `${RAW}imagens/dev.exemplo.ferramenta.png`;
    const first = await client.loadImage(url);
    const second = await client.loadImage(url);
    expect(first).toMatchObject({ ok: true, mime: 'image/png', kind: 'png', url: 'blob:image/png' });
    expect(second).toMatchObject({ ok: true, mime: 'image/png' });
    expect(fetched.filter((u) => u === url)).toHaveLength(1);

    expect(await client.loadImage(`${RAW}imagens/a.jpg`)).toMatchObject({ ok: true, kind: 'jpg', mime: 'image/jpeg' });
    expect(await client.loadImage(`${RAW}imagens/a.webp`)).toMatchObject({ ok: true, kind: 'webp', mime: 'image/webp' });
    expect(await client.loadImage(`${RAW}imagens/grande.png`)).toMatchObject({ ok: false, code: 'too_large' });
    expect(await client.loadImage('https://evil.example/a.png')).toMatchObject({ ok: false, code: 'invalid_url' });
    const wrongMagic = new CatalogClient({ timeoutMs: 50, fetch: async () => bytesResponse(new TextEncoder().encode('not an image')) });
    expect(await wrongMagic.loadImage(`${RAW}imagens/a.png`)).toMatchObject({ ok: false, code: 'invalid_format' });
    const mismatch = new CatalogClient({ timeoutMs: 50, fetch: async () => bytesResponse(JPG) });
    expect(await mismatch.loadImage(`${RAW}imagens/a.png`)).toMatchObject({ ok: false, code: 'invalid_format' });
  });
});
