import { createHash } from 'node:crypto';
import { createZip } from '@hestia/io';
import { describe, expect, it, vi } from 'vitest';
import { installCatalogEntry, verifyCatalogPackage, type CatalogRuntime } from './catalogInstall.ts';
import type { CatalogEntry } from './catalog.ts';
import type { InstallResult } from './installer.ts';

const MANIFEST = {
  manifestVersion: 2,
  id: 'dev.exemplo.cat',
  name: 'Exemplo catálogo',
  version: '1.0.0',
  hestiaApi: '1.0',
  runtime: 'script',
  entry: 'main.js',
  capabilities: ['model.read'],
  license: 'MIT',
  author: 'Fulana',
  description: 'Exemplo',
};
const ZIP = createZip([
  { path: 'manifest.json', data: JSON.stringify(MANIFEST) },
  { path: 'main.js', data: 'export async function oi() { return 1; }' },
], new Date(Date.UTC(2026, 0, 2)));
const SHA = createHash('sha256').update(ZIP).digest('hex');

function catalogEntry(over: Partial<CatalogEntry> = {}): CatalogEntry {
  const base = 'https://raw.githubusercontent.com/engdennylsonsantos-cloud/Hestia-suplementos/main/';
  return {
    id: MANIFEST.id,
    name: MANIFEST.name,
    version: MANIFEST.version,
    author: MANIFEST.author,
    license: 'MIT',
    description: { pt: 'Exemplo', en: 'Example' },
    image: `${base}imagens/dev.exemplo.cat.png`,
    package: { url: `${base}pacotes/dev.exemplo.cat/1.0.0.hestiapkg`, sha256: SHA, size: ZIP.length },
    permissions: ['model.read'],
    badge: 'community',
    ...over,
  };
}

function okInstall(id: string): InstallResult {
  return { ok: true, id, requested: ['model.read'], needsGrant: ['model.read'], warnings: [], replaced: false };
}

function fakeRuntime(): { rt: CatalogRuntime; install: ReturnType<typeof vi.fn>; update: ReturnType<typeof vi.fn> } {
  const install = vi.fn(async (_src: unknown, expectId?: string) => okInstall(expectId ?? MANIFEST.id));
  const update = vi.fn(async (id: string) => ({ ...okInstall(id), replaced: true }));
  return { rt: { install, update, snapshot: () => [] }, install, update };
}

describe('verificação do pacote do catálogo antes de abrir', () => {
  it('aceita bytes com tamanho e SHA-256 iguais aos do índice', async () => {
    expect(await verifyCatalogPackage(ZIP, catalogEntry())).toEqual({ ok: true });
  });

  it('recusa hash divergente e tamanho divergente', async () => {
    const entry = catalogEntry({ package: { ...catalogEntry().package, sha256: 'b'.repeat(64) } });
    expect(await verifyCatalogPackage(ZIP, entry)).toMatchObject({ ok: false, code: 'sha256_mismatch' });
    const size = catalogEntry({ package: { ...catalogEntry().package, size: ZIP.length + 1 } });
    expect(await verifyCatalogPackage(ZIP, size)).toMatchObject({ ok: false, code: 'size_mismatch' });
  });
});

describe('instalação pelo catálogo', () => {
  it('instala com o instalador existente e confere o id (expectId)', async () => {
    const { rt, install, update } = fakeRuntime();
    const client = { loadPackage: async () => ({ ok: true as const, bytes: ZIP }) };
    const r = await installCatalogEntry(client, rt, catalogEntry());
    expect(r).toMatchObject({ ok: true, community: true, updated: false });
    expect(install).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
    expect(install.mock.calls[0]![1]).toBe(MANIFEST.id);
  });

  it('recusa hash divergente sem chamar o instalador', async () => {
    const { rt, install, update } = fakeRuntime();
    const client = { loadPackage: async () => ({ ok: true as const, bytes: ZIP }) };
    const tampered = new Uint8Array(ZIP);
    tampered[tampered.length - 1] = (tampered[tampered.length - 1]! ^ 0xff) & 0xff;
    const r = await installCatalogEntry(client, rt, catalogEntry({ package: { ...catalogEntry().package, sha256: SHA } }));
    expect(r).toMatchObject({ ok: true });
    // Bytes alterados com o mesmo tamanho precisam falhar no SHA-256.
    const clientBad = { loadPackage: async () => ({ ok: true as const, bytes: tampered }) };
    const bad = await installCatalogEntry(clientBad, rt, catalogEntry({ package: { ...catalogEntry().package, sha256: SHA } }));
    expect(bad).toMatchObject({ ok: false, code: 'sha256_mismatch' });
    expect(install).toHaveBeenCalledTimes(1);
    expect(update).not.toHaveBeenCalled();
  });

  it('atualiza um suplemento já instalado e avisa selo Comunidade', async () => {
    const { rt, install, update } = fakeRuntime();
    const client = { loadPackage: async () => ({ ok: true as const, bytes: ZIP }) };
    const r = await installCatalogEntry(client, rt, catalogEntry({ version: '1.1.0' }), true);
    expect(r).toMatchObject({ ok: true, community: true, updated: true });
    expect(update).toHaveBeenCalledWith(MANIFEST.id, expect.objectContaining({ kind: 'package' }));
    expect(install).not.toHaveBeenCalled();
  });

  it('repassa falha de download sem abrir o pacote', async () => {
    const { rt, install } = fakeRuntime();
    const client = { loadPackage: async () => ({ ok: false as const, code: 'network' as const }) };
    const r = await installCatalogEntry(client, rt, catalogEntry());
    expect(r).toMatchObject({ ok: false, code: 'download_network' });
    expect(install).not.toHaveBeenCalled();
  });
});
