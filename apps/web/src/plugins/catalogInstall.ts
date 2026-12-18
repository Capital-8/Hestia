/**
 * Instalação a partir do catálogo: baixa o pacote, confere tamanho e SHA-256 do índice ANTES de abrir e só então usa o
 * instalador existente (mesmas validações e mesma tela de permissões). Divergência recusa sem gravar nada.
 */
import type { InstallResult } from './installer.ts';
import type { InstallSource } from './supRuntime.ts';
import type { CatalogClient, CatalogEntry } from './catalog.ts';

export type CatalogPackageCheck =
  | { ok: true }
  | { ok: false; code: 'size_mismatch' | 'sha256_mismatch' | 'hash_unavailable' | 'too_big'; message: string };

/** SHA-256 em hexadecimal minúsculo pela WebCrypto (navegador, app instalado e testes). */
export async function sha256Hex(bytes: Uint8Array): Promise<string | null> {
  const subtle = (globalThis as { crypto?: { subtle?: SubtleCrypto } }).crypto?.subtle;
  if (!subtle || typeof subtle.digest !== 'function') return null;
  try {
    const digest = await subtle.digest('SHA-256', bytes as unknown as BufferSource);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

/** Confere tamanho e hash contra a entrada do índice (sem abrir o pacote). */
export async function verifyCatalogPackage(
  bytes: Uint8Array,
  entry: Pick<CatalogEntry, 'package'>,
): Promise<CatalogPackageCheck> {
  if (bytes.length !== entry.package.size) {
    return { ok: false, code: 'size_mismatch', message: `${bytes.length} != ${entry.package.size}` };
  }
  const hash = await sha256Hex(bytes);
  if (hash === null) return { ok: false, code: 'hash_unavailable', message: 'SHA-256 indisponível' };
  if (hash !== entry.package.sha256) {
    return { ok: false, code: 'sha256_mismatch', message: `${hash} != ${entry.package.sha256}` };
  }
  return { ok: true };
}

/** Parte do runtime usada pelo catálogo (facilita testar sem Workers). */
export interface CatalogRuntime {
  install(src: InstallSource, expectId?: string): Promise<InstallResult>;
  update(id: string, src: InstallSource): Promise<InstallResult>;
  snapshot(): readonly { id: string; version: string }[];
}

export type CatalogInstallOutcome =
  | { ok: true; result: Extract<InstallResult, { ok: true }>; community: boolean; updated: boolean }
  | { ok: false; code: string; message: string };

/**
 * Fluxo completo: baixar → conferir tamanho/hash → instalar/atualizar pelo instalador existente. O `id` da entrada é
 * conferido pelo próprio instalador (`expectId`), inclusive na primeira instalação.
 */
export async function installCatalogEntry(
  client: Pick<CatalogClient, 'loadPackage'>,
  rt: CatalogRuntime,
  entry: CatalogEntry,
  installed = rt.snapshot().some((r) => r.id === entry.id),
): Promise<CatalogInstallOutcome> {
  const download = await client.loadPackage(entry);
  if (!download.ok) {
    const detail = download.detail ?? (download.status !== undefined ? String(download.status) : '');
    return { ok: false, code: `download_${download.code}`, message: detail };
  }
  const check = await verifyCatalogPackage(download.bytes, entry);
  if (!check.ok) return { ok: false, code: check.code, message: check.message };
  const result = installed
    ? await rt.update(entry.id, { kind: 'package', bytes: download.bytes })
    : await rt.install({ kind: 'package', bytes: download.bytes }, entry.id);
  if (!result.ok) return { ok: false, code: result.code, message: result.message };
  return { ok: true, result, community: entry.badge === 'community', updated: installed };
}
