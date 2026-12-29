/**
 * Instalação a partir do catálogo: baixa o pacote, confere tamanho e SHA-256 do índice ANTES de abrir e só então usa o
 * instalador existente (mesmas validações e mesma tela de permissões). Divergência recusa sem gravar nada.
 */
import { openPackage, PkgError, ZipReadError } from '@hestia/io';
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

/** Pacote baixado e aberto só para leitura: permissões reais do manifesto comparadas às anunciadas no índice. */
export interface CatalogPreparedPackage {
  bytes: Uint8Array;
  /** Permissões pedidas pelo manifesto do pacote (lista REAL). */
  manifestPermissions: string[];
  /** Permissões que o índice do catálogo anunciou no cartão. */
  catalogPermissions: string[];
  /** Permissões do manifesto que o índice não informava (não vazias = o pacote pede mais do que o catálogo). */
  extraPermissions: string[];
  community: boolean;
}

export type CatalogPrepareOutcome =
  | { ok: true; prepared: CatalogPreparedPackage }
  | { ok: false; code: string; message: string };

export type CatalogInstallOutcome =
  | { ok: true; result: Extract<InstallResult, { ok: true }>; community: boolean; updated: boolean }
  | { ok: false; code: string; message: string; realPermissions?: string[]; catalogPermissions?: string[] };

/**
 * Baixa o pacote, confere tamanho/SHA-256 do índice e lê o manifesto (sem executar) para comparar as permissões reais
 * com as anunciadas no cartão. O anexo nunca é aberto pelo instalador antes desta conferência.
 */
export async function prepareCatalogPackage(
  client: Pick<CatalogClient, 'loadPackage'>,
  entry: CatalogEntry,
): Promise<CatalogPrepareOutcome> {
  const download = await client.loadPackage(entry);
  if (!download.ok) {
    const detail = download.detail ?? (download.status !== undefined ? String(download.status) : '');
    return { ok: false, code: `download_${download.code}`, message: detail };
  }
  const check = await verifyCatalogPackage(download.bytes, entry);
  if (!check.ok) return { ok: false, code: check.code, message: check.message };
  try {
    const pkg = await openPackage(download.bytes);
    const manifestPermissions = [...pkg.manifest.capabilities];
    const catalogPermissions = [...entry.permissions];
    const extraPermissions = manifestPermissions.filter((cap) => !catalogPermissions.includes(cap));
    return {
      ok: true,
      prepared: {
        bytes: download.bytes,
        manifestPermissions,
        catalogPermissions,
        extraPermissions,
        community: entry.badge === 'community',
      },
    };
  } catch (e) {
    const code = e instanceof PkgError || e instanceof ZipReadError ? e.code : 'unexpected';
    return { ok: false, code, message: e instanceof Error ? e.message : String(e) };
  }
}

/** Instala/atualiza um pacote já baixado, conferido e (quando necessário) confirmado pela pessoa. */
export async function installPreparedCatalogPackage(
  rt: CatalogRuntime,
  entry: CatalogEntry,
  prepared: CatalogPreparedPackage,
  installed = rt.snapshot().some((r) => r.id === entry.id),
): Promise<CatalogInstallOutcome> {
  const result = installed
    ? await rt.update(entry.id, { kind: 'package', bytes: prepared.bytes })
    : await rt.install({ kind: 'package', bytes: prepared.bytes }, entry.id);
  if (!result.ok) return { ok: false, code: result.code, message: result.message };
  return { ok: true, result, community: prepared.community, updated: installed };
}

/**
 * Fluxo completo: baixar → conferir tamanho/hash → comparar permissões do manifesto com o índice → instalar/atualizar
 * pelo instalador existente. Se o manifesto pedir permissão a mais que o índice, recusa sem instalar até a confirmação
 * explícita (`confirmExtraPermissions`) e devolve a lista real para a tela de revisão. O `id` é conferido pelo próprio
 * instalador (`expectId`), inclusive na primeira instalação.
 */
export async function installCatalogEntry(
  client: Pick<CatalogClient, 'loadPackage'>,
  rt: CatalogRuntime,
  entry: CatalogEntry,
  installed = rt.snapshot().some((r) => r.id === entry.id),
  opts: { confirmExtraPermissions?: boolean } = {},
): Promise<CatalogInstallOutcome> {
  const prep = await prepareCatalogPackage(client, entry);
  if (!prep.ok) return prep;
  const { prepared } = prep;
  if (prepared.extraPermissions.length > 0 && !opts.confirmExtraPermissions) {
    return {
      ok: false,
      code: 'permissions_extra',
      message: prepared.extraPermissions.join(', '),
      realPermissions: prepared.manifestPermissions,
      catalogPermissions: prepared.catalogPermissions,
    };
  }
  return installPreparedCatalogPackage(rt, entry, prepared, installed);
}
