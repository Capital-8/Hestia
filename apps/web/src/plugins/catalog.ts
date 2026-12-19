/**
 * Catálogo de suplementos (docs/plugins/11): índice JSON lido sob demanda de um endereço único, validado como dado não
 * confiável, com cache apenas durante a sessão. Nada aqui busca a rede na importação nem na inicialização do app.
 * Formatos de imagem aceitos: PNG, JPEG e WebP; todo texto do índice é exibido como texto simples (nunca HTML).
 */
import { isCapabilityV2 } from '@hestia/plugin-api';
import { PKG_MAX_BYTES } from '@hestia/io';

export const CATALOG_FORMAT_VERSION = 1;
export const CATALOG_REPO_URL = 'https://github.com/engdennylsonsantos-cloud/Hestia-suplementos';
/** Endereço único do formulário de envio do catálogo (usado pela validação e pela abertura no navegador). */
export const CATALOG_SUBMIT_FORM_URL = `${CATALOG_REPO_URL}/issues/new`;
export const CATALOG_RAW_BASE = 'https://raw.githubusercontent.com/engdennylsonsantos-cloud/Hestia-suplementos/main/';
export const CATALOG_INDEX_URL = `${CATALOG_RAW_BASE}catalogo.json`;
export const CATALOG_MAX_INDEX_BYTES = 2 * 1024 * 1024;
export const CATALOG_MAX_ENTRIES = 1000;
export const CATALOG_MAX_BLOCKED = 1000;
export const CATALOG_MAX_DESCRIPTION_CHARS = 200;
export const CATALOG_MAX_IMAGE_BYTES = 500 * 1024;
export const CATALOG_MAX_PACKAGE_BYTES = PKG_MAX_BYTES;
/** Tempo limite curto da releitura do índice para bloqueio ativo (ativação/início do app). */
export const CATALOG_BLOCK_TIMEOUT_MS = 3000;
/** Tempo limite curto da releitura manual do índice (botão Atualizar). */
export const CATALOG_REFRESH_TIMEOUT_MS = 5000;
/** Depois deste tempo, abrir a aba do catálogo relê o índice sozinho (10 minutos). */
export const CATALOG_STALE_MS = 10 * 60 * 1000;

export type CatalogBadge = 'reviewed' | 'community';
export type CatalogLang = 'pt' | 'en' | 'es' | 'de' | 'fr' | 'it' | 'pl';
export type CatalogDescription = { pt: string; en: string } & Partial<Record<Exclude<CatalogLang, 'pt' | 'en'>, string>>;

export interface CatalogPackage {
  url: string;
  sha256: string;
  size: number;
}

export interface CatalogEntry {
  id: string;
  name: string;
  version: string;
  author: string;
  license: string;
  description: CatalogDescription;
  image: string;
  package: CatalogPackage;
  permissions: string[];
  badge: CatalogBadge;
}

export interface CatalogBlocked {
  id: string;
  versions: string[];
  reason: string;
}

export interface CatalogIndex {
  formatVersion: 1;
  generatedAt?: string;
  entries: CatalogEntry[];
  blocked: CatalogBlocked[];
}

export type CatalogParseErrorCode =
  | 'too_large'
  | 'invalid_json'
  | 'invalid_schema'
  | 'invalid_version'
  | 'invalid_entry'
  | 'invalid_blocked'
  | 'duplicate';

export type CatalogParseResult =
  | { ok: true; index: CatalogIndex }
  | { ok: false; code: CatalogParseErrorCode; detail?: string };

const ID_RE = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const SEMVER_RE = /^\d{1,6}\.\d{1,6}\.\d{1,6}(-[0-9A-Za-z.-]{1,20})?$/;
const SHA_RE = /^[a-f0-9]{64}$/;
const REPO_PATH_PREFIX = '/engdennylsonsantos-cloud/Hestia-suplementos/main/';
const LANGS: readonly CatalogLang[] = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'];

/** Texto simples, limitado, sem caracteres de controle nem marcação HTML. */
function plainText(v: unknown, max: number): string | null {
  if (typeof v !== 'string') return null;
  const t = v.trim();
  if (t.length === 0 || t.length > max) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f<>]/.test(t)) return null;
  return t;
}

function allowLangKey(k: string): k is CatalogLang {
  return (LANGS as readonly string[]).includes(k);
}

function parseDescription(v: unknown): CatalogDescription | null {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  for (const k of Object.keys(o)) if (!allowLangKey(k)) return null;
  const pt = plainText(o.pt, CATALOG_MAX_DESCRIPTION_CHARS);
  const en = plainText(o.en, CATALOG_MAX_DESCRIPTION_CHARS);
  if (pt === null || en === null) return null;
  const out: CatalogDescription = { pt, en };
  for (const lang of LANGS) {
    if (lang === 'pt' || lang === 'en' || o[lang] === undefined) continue;
    const txt = plainText(o[lang], CATALOG_MAX_DESCRIPTION_CHARS);
    if (txt === null) return null;
    out[lang] = txt;
  }
  return out;
}

/** URL de arquivo do repositório do catálogo, por https, sem consulta/fragmento e sem travessia de caminho. */
export function catalogFileUrl(raw: unknown, kind: 'package' | 'image'): string | null {
  if (typeof raw !== 'string' || raw.length > 500) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  if (u.protocol !== 'https:' || u.hostname !== 'raw.githubusercontent.com' || u.username !== '' || u.password !== '' || u.port !== '' || u.search !== '' || u.hash !== '') return null;
  if (!u.pathname.startsWith(REPO_PATH_PREFIX)) return null;
  const rel = u.pathname.slice(REPO_PATH_PREFIX.length);
  if (rel.length === 0 || rel.length > 240 || !/^[A-Za-z0-9._/-]+$/.test(rel)) return null;
  const parts = rel.split('/');
  for (const p of parts) if (p === '' || p === '.' || p === '..') return null;
  if (kind === 'image') {
    if (!rel.startsWith('imagens/') || !/\.(png|jpe?g|webp)$/i.test(rel)) return null;
  } else if (!rel.startsWith('pacotes/') || !/\.(hestiapkg|zip)$/i.test(rel)) {
    return null;
  }
  return raw;
}

export type CatalogImageKind = 'png' | 'jpg' | 'webp';

/** Tipo real da imagem pela assinatura mágica (não confia em extensão nem em Content-Type). */
export function catalogImageKind(bytes: Uint8Array): CatalogImageKind | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'png';
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return 'webp';
  return null;
}

export function catalogImageMime(kind: CatalogImageKind): string {
  return kind === 'png' ? 'image/png' : kind === 'jpg' ? 'image/jpeg' : 'image/webp';
}

export function catalogImageExtensionMatches(url: string, kind: CatalogImageKind): boolean {
  if (kind === 'png') return /\.png$/i.test(url);
  if (kind === 'webp') return /\.webp$/i.test(url);
  return /\.jpe?g$/i.test(url);
}

function parseEntry(raw: unknown): CatalogEntry | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return null;
  const name = plainText(o.name, 80);
  if (name === null) return null;
  if (typeof o.version !== 'string' || !SEMVER_RE.test(o.version)) return null;
  const author = plainText(o.author, 120);
  const license = plainText(o.license, 40);
  if (author === null || license === null) return null;
  const description = parseDescription(o.description);
  if (description === null) return null;
  const image = catalogFileUrl(o.image, 'image');
  if (image === null) return null;
  if (typeof o.package !== 'object' || o.package === null || Array.isArray(o.package)) return null;
  const p = o.package as Record<string, unknown>;
  const pkgUrl = catalogFileUrl(p.url, 'package');
  if (pkgUrl === null || typeof p.sha256 !== 'string' || !SHA_RE.test(p.sha256)) return null;
  if (typeof p.size !== 'number' || !Number.isInteger(p.size) || p.size < 1 || p.size > CATALOG_MAX_PACKAGE_BYTES) return null;
  if (!Array.isArray(o.permissions) || o.permissions.length > 40) return null;
  const permissions: string[] = [];
  for (const c of o.permissions) {
    if (typeof c !== 'string' || !isCapabilityV2(c) || permissions.includes(c)) return null;
    permissions.push(c);
  }
  if (o.badge !== 'reviewed' && o.badge !== 'community') return null;
  return {
    id: o.id, name, version: o.version, author, license, description, image,
    package: { url: pkgUrl, sha256: p.sha256, size: p.size }, permissions, badge: o.badge,
  };
}

function parseBlocked(raw: unknown): CatalogBlocked | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.id !== 'string' || !ID_RE.test(o.id)) return null;
  if (!Array.isArray(o.versions) || o.versions.length === 0 || o.versions.length > 200) return null;
  const versions: string[] = [];
  for (const v of o.versions) {
    if (typeof v !== 'string' || (v !== '*' && !SEMVER_RE.test(v)) || versions.includes(v)) return null;
    versions.push(v);
  }
  const reason = plainText(o.reason, 240);
  if (reason === null) return null;
  return { id: o.id, versions, reason };
}

/** Valida o texto JSON do índice. Qualquer entrada inválida recusa o índice inteiro. */
export function parseCatalogIndex(text: string): CatalogParseResult {
  if (typeof text !== 'string') return { ok: false, code: 'invalid_json' };
  if (text.length > CATALOG_MAX_INDEX_BYTES) return { ok: false, code: 'too_large' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, code: 'invalid_json' };
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ok: false, code: 'invalid_schema' };
  const o = parsed as Record<string, unknown>;
  if (o.formatVersion !== CATALOG_FORMAT_VERSION) return { ok: false, code: 'invalid_version' };
  if (o.generatedAt !== undefined && (typeof o.generatedAt !== 'string' || o.generatedAt.length > 40 || !/^[0-9T:.\-Z+]+$/.test(o.generatedAt))) {
    return { ok: false, code: 'invalid_schema', detail: 'generatedAt' };
  }
  if (!Array.isArray(o.entries) || o.entries.length > CATALOG_MAX_ENTRIES) return { ok: false, code: 'invalid_schema', detail: 'entries' };
  const entries: CatalogEntry[] = [];
  const ids = new Set<string>();
  for (const raw of o.entries) {
    const e = parseEntry(raw);
    if (e === null) return { ok: false, code: 'invalid_entry' };
    if (ids.has(e.id)) return { ok: false, code: 'duplicate', detail: e.id };
    ids.add(e.id);
    entries.push(e);
  }
  if (o.blocked !== undefined && !Array.isArray(o.blocked)) return { ok: false, code: 'invalid_schema', detail: 'blocked' };
  const blockedRaw = (o.blocked ?? []) as unknown[];
  if (blockedRaw.length > CATALOG_MAX_BLOCKED) return { ok: false, code: 'invalid_schema', detail: 'blocked' };
  const blocked: CatalogBlocked[] = [];
  for (const raw of blockedRaw) {
    const b = parseBlocked(raw);
    if (b === null) return { ok: false, code: 'invalid_blocked' };
    blocked.push(b);
  }
  const index: CatalogIndex = { formatVersion: 1, entries, blocked };
  if (typeof o.generatedAt === 'string') index.generatedAt = o.generatedAt;
  return { ok: true, index };
}

export function compareSemver(a: string, b: string): number {
  const pa = a.split(/[-+]/, 1)[0]!.split('.').map(Number);
  const pb = b.split(/[-+]/, 1)[0]!.split('.').map(Number);
  for (let i = 0; i < 3; i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d < 0 ? -1 : 1;
  }
  return a === b ? 0 : a < b ? -1 : 1;
}

export function entryNeedsUpdate(entry: Pick<CatalogEntry, 'version'>, installedVersion: string): boolean {
  return compareSemver(entry.version, installedVersion) > 0;
}

/** Motivo do bloqueio para a versão instalada, ou `null`. */
export function blockReason(index: CatalogIndex, id: string, version: string): string | null {
  for (const b of index.blocked) {
    if (b.id === id && (b.versions.includes('*') || b.versions.includes(version))) return b.reason;
  }
  return null;
}

export function installedBlocked(
  index: CatalogIndex,
  installed: readonly { id: string; version: string; name?: string }[],
): Array<{ id: string; version: string; name?: string; reason: string }> {
  const out: Array<{ id: string; version: string; name?: string; reason: string }> = [];
  for (const row of installed) {
    const reason = blockReason(index, row.id, row.version);
    if (reason !== null) out.push({ ...row, reason });
  }
  return out;
}

const norm = (s: string): string => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function catalogDescription(entry: CatalogEntry, lang: CatalogLang): string {
  return entry.description[lang] ?? entry.description.en;
}

/** Busca por texto no nome, id, autor, licença e descrições (sem acento nem maiúsculas). */
export function filterCatalogEntries(entries: readonly CatalogEntry[], query: string): CatalogEntry[] {
  const needle = norm(query.trim());
  if (needle === '') return [...entries];
  return entries.filter((e) => {
    const hay = [e.name, e.id, e.author, e.license, e.description.pt, e.description.en, e.description.es ?? '', e.description.de ?? '', e.description.fr ?? '', e.description.it ?? '', e.description.pl ?? ''].join(' ');
    return norm(hay).includes(needle);
  });
}

// ---- cliente de sessão (índice, imagens e pacotes) ----

export interface CatalogFetchResponse {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  arrayBuffer(): Promise<ArrayBuffer>;
}

export type CatalogFetch = (url: string, init?: { signal?: AbortSignal }) => Promise<CatalogFetchResponse>;

export interface CatalogFetchOptions {
  fetch?: CatalogFetch;
  indexUrl?: string;
  timeoutMs?: number;
  makeImageUrl?: (bytes: Uint8Array, mime: string) => string;
  /** Relógio injetável (testes da validade do cache); padrão `Date.now`. */
  now?: () => number;
}

export type CatalogLoadResult =
  | { ok: true; index: CatalogIndex }
  | { ok: false; code: 'network' | 'http' | 'too_large' | 'invalid_json' | 'invalid_schema' | 'invalid_version' | 'invalid_entry' | 'invalid_blocked' | 'duplicate'; detail?: string; status?: number };

export type CatalogDownloadResult<T> = { ok: true; bytes: T } | { ok: false; code: 'network' | 'http' | 'too_large' | 'invalid_url'; detail?: string; status?: number };

export interface CatalogImageResult {
  ok: true;
  url: string;
  mime: string;
  kind: CatalogImageKind;
  bytes: Uint8Array;
}
export type CatalogImageLoad =
  | CatalogImageResult
  | { ok: false; code: 'network' | 'http' | 'too_large' | 'invalid_url' | 'invalid_format'; detail?: string; status?: number };

export function bytesToBase64(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out += alphabet[a >> 2]! + alphabet[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
    out += b === undefined ? '=' : alphabet[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
    out += c === undefined ? '=' : alphabet[c & 63]!;
  }
  return out;
}

function defaultImageUrl(bytes: Uint8Array, mime: string): string {
  try {
    const U = (globalThis as { URL?: typeof URL }).URL;
    const B = (globalThis as { Blob?: typeof Blob }).Blob;
    if (U && typeof U.createObjectURL === 'function' && B) return U.createObjectURL(new B([bytes as BlobPart], { type: mime }));
  } catch {
    /* sem URL/Blob: cai no data URL */
  }
  return `data:${mime};base64,${bytesToBase64(bytes)}`;
}

function declaredTooBig(res: CatalogFetchResponse, max: number): boolean {
  const n = Number(res.headers?.get?.('content-length') ?? Number.NaN);
  return Number.isFinite(n) && n > max;
}

export class CatalogClient {
  private readonly fetchFn: CatalogFetch;
  private readonly indexUrl: string;
  private readonly timeoutMs: number;
  private readonly makeImageUrl: (bytes: Uint8Array, mime: string) => string;
  private readonly now: () => number;
  private indexPromise: Promise<CatalogLoadResult> | null = null;
  /** Último índice lido na aba Catálogo nesta sessão (sem rede), ou `null`. */
  indexCache: CatalogIndex | null = null;
  /** Instante do último carregamento bem-sucedido; base da releitura automática ao abrir a aba. */
  private indexLoadedAt: number | null = null;
  private readonly images = new Map<string, Promise<CatalogImageLoad>>();

  /** Releitura do índice com tempo limite curto (bloqueio ativo); `null` sem rede/erro, sem tocar no cache da aba. */
  async reloadBlockedIndex(timeoutMs = CATALOG_BLOCK_TIMEOUT_MS): Promise<CatalogIndex | null> {
    try {
      const r = await this.fetchIndex(timeoutMs);
      return r.ok ? r.index : null;
    } catch {
      return null;
    }
  }

  constructor(opts: CatalogFetchOptions = {}) {
    this.fetchFn = opts.fetch ?? ((url, init) => fetch(url, init) as unknown as Promise<CatalogFetchResponse>);
    this.indexUrl = opts.indexUrl ?? CATALOG_INDEX_URL;
    this.timeoutMs = opts.timeoutMs ?? 15000;
    this.makeImageUrl = opts.makeImageUrl ?? defaultImageUrl;
    this.now = opts.now ?? (() => Date.now());
  }

  /**
   * Lê o índice: sucesso fica em cache enquanto tiver menos de 10 minutos (abrir a aba depois disso relê sozinho);
   * falha pode ser repetida. `force` e `refreshIndex` ignoram o cache e usam o tempo limite pedido.
   */
  loadIndex(force = false, timeoutMs = this.timeoutMs): Promise<CatalogLoadResult> {
    if (!force && this.indexPromise) {
      const fresco = this.indexLoadedAt === null || this.now() - this.indexLoadedAt < CATALOG_STALE_MS;
      if (fresco) return this.indexPromise;
    }
    const p = this.fetchIndex(timeoutMs);
    this.indexPromise = p;
    void p.then((r) => {
      if (this.indexPromise !== p) return;
      if (r.ok) {
        this.indexCache = r.index; this.indexLoadedAt = this.now();
      } else {
        this.indexPromise = null;
        this.indexLoadedAt = null;
      }
    });
    return p;
  }

  /** Releitura manual do índice (botão Atualizar), com tempo limite curto e sem tocar no cache antes da resposta. */
  refreshIndex(timeoutMs = CATALOG_REFRESH_TIMEOUT_MS): Promise<CatalogLoadResult> {
    return this.loadIndex(true, timeoutMs);
  }

  private async request(url: string, timeoutMs = this.timeoutMs): Promise<CatalogFetchResponse> {
    const controle = new AbortController();
    const timer = setTimeout(() => controle.abort(), timeoutMs);
    try {
      return await this.fetchFn(url, { signal: controle.signal });
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchIndex(timeoutMs = this.timeoutMs): Promise<CatalogLoadResult> {
    try {
      const res = await this.request(this.indexUrl, timeoutMs);
      if (!res.ok) return { ok: false, code: 'http', status: res.status };
      if (declaredTooBig(res, CATALOG_MAX_INDEX_BYTES)) return { ok: false, code: 'too_large' };
      const buf = await res.arrayBuffer();
      if (buf.byteLength > CATALOG_MAX_INDEX_BYTES) return { ok: false, code: 'too_large' };
      let text: string;
      try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
      } catch {
        return { ok: false, code: 'invalid_json' };
      }
      return parseCatalogIndex(text);
    } catch (e) {
      return { ok: false, code: 'network', detail: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Baixa o pacote de uma entrada já validada (sem abrir nem executar). */
  async loadPackage(entry: Pick<CatalogEntry, 'package'>): Promise<CatalogDownloadResult<Uint8Array>> {
    const url = catalogFileUrl(entry.package.url, 'package');
    if (url === null) return { ok: false, code: 'invalid_url' };
    try {
      const res = await this.request(url);
      if (!res.ok) return { ok: false, code: 'http', status: res.status };
      if (declaredTooBig(res, CATALOG_MAX_PACKAGE_BYTES)) return { ok: false, code: 'too_large' };
      const buf = await res.arrayBuffer();
      if (buf.byteLength > CATALOG_MAX_PACKAGE_BYTES) return { ok: false, code: 'too_large' };
      return { ok: true, bytes: new Uint8Array(buf) };
    } catch (e) {
      return { ok: false, code: 'network', detail: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Imagem do catálogo: cache por URL na sessão, teto de 500 KiB e assinatura PNG/JPEG/WebP conferida. */
  loadImage(rawUrl: string): Promise<CatalogImageLoad> {
    const cached = this.images.get(rawUrl);
    if (cached) return cached;
    const p = this.fetchImage(rawUrl);
    this.images.set(rawUrl, p);
    void p.then((r) => {
      if (!r.ok && this.images.get(rawUrl) === p) this.images.delete(rawUrl);
    });
    return p;
  }

  private async fetchImage(rawUrl: string): Promise<CatalogImageLoad> {
    const url = catalogFileUrl(rawUrl, 'image');
    if (url === null) return { ok: false, code: 'invalid_url' };
    try {
      const res = await this.request(url);
      if (!res.ok) return { ok: false, code: 'http', status: res.status };
      if (declaredTooBig(res, CATALOG_MAX_IMAGE_BYTES)) return { ok: false, code: 'too_large' };
      const buf = await res.arrayBuffer();
      if (buf.byteLength > CATALOG_MAX_IMAGE_BYTES) return { ok: false, code: 'too_large' };
      const bytes = new Uint8Array(buf);
      const kind = catalogImageKind(bytes);
      if (kind === null || !catalogImageExtensionMatches(url, kind)) return { ok: false, code: 'invalid_format' };
      const mime = catalogImageMime(kind);
      return { ok: true, url: this.makeImageUrl(bytes, mime), mime, kind, bytes };
    } catch (e) {
      return { ok: false, code: 'network', detail: e instanceof Error ? e.message : String(e) };
    }
  }
}

/** Cliente único do app: o índice e as imagens ficam em cache durante a sessão. */
export const catalogClient = new CatalogClient();
