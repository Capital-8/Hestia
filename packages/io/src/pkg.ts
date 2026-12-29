/**
 * Pacote de suplemento `.hestiapkg` (docs/plugins/08 §8): zip com `manifest.json` na raiz.
 *
 * Aqui só se VALIDA e se organiza o conteúdo; nada é executado. O manifesto é dado não confiável. Esta leitura é o mínimo
 * que o carregador precisa (identidade, runtime, entrada, limites, permissões pedidas); a validação completa do manifesto
 * 2.0 e das contribuições é da Fase B e deve ser chamada pelo carregador em seguida (o objeto `raw` é repassado para isso).
 * Tamanhos em bytes, tempos em milissegundos (ms), memória em mebibytes (MiB).
 */
import { PKG_ZIP_LIMITS, readZip, safeEntryPath, ZipReadError, type ZipEntryData, type ZipReadLimits } from './zipRead.ts';

/** Tamanho máximo do pacote inteiro: 16 MiB. */
export const PKG_MAX_BYTES = 16 * 1024 * 1024;
/** Tamanho máximo do manifesto: 256 KiB. */
export const MANIFEST_MAX_BYTES = 256 * 1024;
/** Extensões aceitas dentro do pacote (`.wasm` é asset de código validado por cabeçalho; ver docs/plugins/12-wasm.md). */
export const PKG_ALLOWED_EXT: readonly string[] = ['json', 'js', 'mjs', 'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'html', 'css', 'md', 'txt', 'wasm'];
/** Extensões de executável recusadas com mensagem própria. */
const EXECUTABLE_EXT = ['exe', 'dll', 'so', 'dylib', 'bat', 'cmd', 'sh', 'msi', 'app'];

/** Limites dos assets `.wasm`: mesmo teto por arquivo/total do pacote, com cabeçalho `\0asm` versão 1. */
export const PKG_WASM_MIME = 'application/wasm' as const;
export const PKG_WASM_MAX_BYTES = 8 * 1024 * 1024;
export const PKG_WASM_MAX_TOTAL_BYTES = 16 * 1024 * 1024;
export const PKG_WASM_MAX_ASSETS = 200;
export const PKG_WASM_VERSION = 1;

export type PkgRuntime = 'declarative' | 'script' | 'external';

/** Limites pedidos pelo suplemento de script (ainda sem o teto do host; ver `resolveLimits` em plugin-api). */
export interface PkgLimits {
  timeoutMs?: number;
  memoryMiB?: number;
  maxCommandsPerAction?: number;
}

/** Leitura mínima do manifesto. `raw` é o objeto completo, para a validação 2.0 da Fase B. */
export interface PkgManifest {
  id: string;
  name: string;
  version: string;
  runtime: PkgRuntime;
  entry?: string;
  capabilities: string[];
  limits?: PkgLimits;
  dataSchema: number;
  raw: Record<string, unknown>;
}

export type PkgErrorCode =
  | ZipReadError['code']
  | 'too_big_pkg'
  | 'no_manifest'
  | 'manifest_big'
  | 'manifest_json'
  | 'manifest_field'
  | 'file_type'
  | 'wasm'
  | 'entry_missing';

/** Erro de validação do pacote, com código estável. */
export class PkgError extends Error {
  readonly code: PkgErrorCode;
  constructor(code: PkgErrorCode, message: string) {
    super(message);
    this.name = 'PkgError';
    this.code = code;
  }
}

/** Descritor serializável de um asset `.wasm` validado (os bytes ficam em `files`). */
export interface PkgWasmAsset {
  /** Caminho relativo dentro do pacote, por exemplo `wasm/calc.wasm`. */
  name: string;
  size: number;
  mime: typeof PKG_WASM_MIME;
  /** SHA-256 dos bytes em hexadecimal minúsculo. */
  sha256: string;
}

/** Pacote validado. Os arquivos ficam em memória (limite de 16 MiB). */
export interface OpenedPackage {
  manifest: PkgManifest;
  /** Caminho → bytes, sem o `manifest.json`. */
  files: ReadonlyMap<string, Uint8Array>;
  /** Assets `.wasm` validados (metadados; os bytes estão em `files`). */
  wasm: readonly PkgWasmAsset[];
  /** Avisos para a tela de instalação (ex.: pacote sem assinatura). */
  warnings: string[];
  /** Texto do `README.md`, se houver, para mostrar ao instalar. */
  readme?: string;
}

const ID_RE = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const SEMVER_RE = /^\d+\.\d+\.\d+([-+][0-9A-Za-z.-]+)?$/;
const CAP_RE = /^[a-z][a-z.]*$/;
const WASM_SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const RESERVED_SEGMENT_RE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;

/** Nome/caminho válido de asset `.wasm`: relativo com `/`, segmentos simples em ASCII e extensão `.wasm` minúscula. */
export function isValidWasmAssetName(name: string): boolean {
  if (name.length === 0 || name.length > 240) return false;
  if (name.startsWith('/') || name.includes('\\') || /^[a-zA-Z]:/.test(name)) return false;
  if (!name.endsWith('.wasm')) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return false;
  const parts = name.split('/');
  for (const p of parts) {
    if (p === '' || p === '.' || p === '..' || RESERVED_SEGMENT_RE.test(p) || !WASM_SEGMENT_RE.test(p)) return false;
  }
  const base = parts[parts.length - 1]!;
  return base.length > '.wasm'.length;
}

/** Confere a assinatura mágica `\0asm` e a versão 1. Devolve o motivo (ou `null` se o cabeçalho é válido). */
export function wasmHeaderIssue(bytes: Uint8Array): string | null {
  if (bytes.length < 8) return 'arquivo .wasm menor que 8 bytes';
  if (bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) return 'assinatura mágica ausente (esperado \\0asm)';
  const version = ((bytes[4]! | (bytes[5]! << 8) | (bytes[6]! << 16) | (bytes[7]! << 24)) >>> 0);
  if (version !== PKG_WASM_VERSION) return `versão ${version} não suportada (esperado ${PKG_WASM_VERSION})`;
  return null;
}

/** SHA-256 síncrono em JS puro (hexadecimal minúsculo), sem depender de WebCrypto assíncrono. */
function sha256Hex(bytes: Uint8Array): string {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const total = bytes.length;
  const padded = new Uint8Array((((total + 9 + 63) >> 6) << 6));
  padded.set(bytes, 0);
  padded[total] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 8, Math.floor((total * 8) / 0x100000000), false);
  dv.setUint32(padded.length - 4, (total * 8) >>> 0, false);
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const rotr = (x: number, n: number): number => ((x >>> n) | (x << (32 - n))) >>> 0;
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i += 1) w[i] = dv.getUint32(off + i * 4, false);
    for (let i = 16; i < 64; i += 1) {
      const s0 = rotr(w[i - 15]!, 7) ^ rotr(w[i - 15]!, 18) ^ (w[i - 15]! >>> 3);
      const s1 = rotr(w[i - 2]!, 17) ^ rotr(w[i - 2]!, 19) ^ (w[i - 2]! >>> 10);
      w[i] = (w[i - 16]! + s0 + w[i - 7]! + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!];
    for (let i = 0; i < 64; i += 1) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i]! + w[i]!) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const mj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + mj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = b; b = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0]! + a) >>> 0; h[1] = (h[1]! + b) >>> 0; h[2] = (h[2]! + c) >>> 0; h[3] = (h[3]! + d) >>> 0;
    h[4] = (h[4]! + e) >>> 0; h[5] = (h[5]! + f) >>> 0; h[6] = (h[6]! + g) >>> 0; h[7] = (h[7]! + hh) >>> 0;
  }
  return Array.from(h, (x) => x.toString(16).padStart(8, '0')).join('');
}

function extOf(path: string): string {
  const base = path.slice(path.lastIndexOf('/') + 1);
  const dot = base.lastIndexOf('.');
  return dot < 0 ? '' : base.slice(dot + 1).toLowerCase();
}

function str(o: Record<string, unknown>, k: string, max: number, required = true): string | undefined {
  const v = o[k];
  if (v === undefined && !required) return undefined;
  if (typeof v !== 'string' || v.length === 0 || v.length > max) throw new PkgError('manifest_field', `campo "${k}" ausente ou inválido`);
  return v;
}

function posInt(v: unknown, k: string): number | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) throw new PkgError('manifest_field', `"limits.${k}" deve ser inteiro positivo`);
  return v;
}

/** Valida o texto do manifesto (mínimo do carregador). Campos desconhecidos não são repassados fora de `raw`. */
export function parseManifestText(text: string): PkgManifest {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new PkgError('manifest_json', 'manifest.json não é JSON válido');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) throw new PkgError('manifest_json', 'manifest.json deve ser um objeto');
  const o = parsed as Record<string, unknown>;
  const id = str(o, 'id', 100)!;
  if (!ID_RE.test(id)) throw new PkgError('manifest_field', 'id fora do padrão reverso-DNS minúsculo');
  const name = str(o, 'name', 80)!;
  const version = str(o, 'version', 40)!;
  if (!SEMVER_RE.test(version)) throw new PkgError('manifest_field', 'version deve ser semver x.y.z');
  const runtime = o.runtime;
  if (runtime !== 'declarative' && runtime !== 'script' && runtime !== 'external') throw new PkgError('manifest_field', 'runtime deve ser declarative, script ou external');
  const caps = o.capabilities ?? [];
  if (!Array.isArray(caps) || caps.length > 40 || caps.some((c) => typeof c !== 'string' || !CAP_RE.test(c)) || new Set(caps).size !== caps.length) {
    throw new PkgError('manifest_field', 'capabilities inválido (lista de até 40 textos sem repetição)');
  }
  let entry: string | undefined;
  if (runtime === 'script') {
    entry = str(o, 'entry', 200)!;
    if (safeEntryPath(entry) === null || entry.endsWith('/') || !['js', 'mjs'].includes(extOf(entry))) throw new PkgError('manifest_field', 'entry deve ser .js ou .mjs dentro do pacote');
  } else if (o.entry !== undefined) {
    throw new PkgError('manifest_field', 'entry só vale para runtime script');
  }
  if (runtime === 'declarative' && (o.external !== undefined || (caps as string[]).includes('model.write'))) {
    throw new PkgError('manifest_field', 'suplemento declarativo não pode pedir model.write nem external');
  }
  let limits: PkgLimits | undefined;
  if (o.limits !== undefined) {
    if (runtime !== 'script') throw new PkgError('manifest_field', 'limits só vale para runtime script');
    const l = o.limits;
    if (typeof l !== 'object' || l === null || Array.isArray(l)) throw new PkgError('manifest_field', 'limits deve ser objeto');
    const lo = l as Record<string, unknown>;
    limits = {};
    const t = posInt(lo.timeoutMs, 'timeoutMs');
    const m = posInt(lo.memoryMiB, 'memoryMiB');
    const c = posInt(lo.maxCommandsPerAction, 'maxCommandsPerAction');
    if (t !== undefined) limits.timeoutMs = t;
    if (m !== undefined) limits.memoryMiB = m;
    if (c !== undefined) limits.maxCommandsPerAction = c;
  }
  const ds = o.dataSchema ?? 1;
  if (typeof ds !== 'number' || !Number.isInteger(ds) || ds < 1 || ds > 9999) throw new PkgError('manifest_field', 'dataSchema deve ser inteiro de 1 a 9999');
  const manifest: PkgManifest = { id, name, version, runtime, capabilities: caps as string[], dataSchema: ds, raw: o };
  if (entry !== undefined) manifest.entry = entry;
  if (limits) manifest.limits = limits;
  return manifest;
}

/** Confere cada arquivo (tipo, caminho) e monta o pacote. Comum ao zip e à pasta de desenvolvimento. */
function assemble(entries: readonly ZipEntryData[]): OpenedPackage {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let manifestBytes: Uint8Array | undefined;
  const files = new Map<string, Uint8Array>();
  const wasm: PkgWasmAsset[] = [];
  let wasmTotal = 0;
  for (const e of entries) {
    const path = safeEntryPath(e.path);
    if (path === null) throw new PkgError('bad_path', `caminho inválido: ${e.path.slice(0, 80)}`);
    const ext = extOf(path);
    if (ext === 'wasm') {
      if (!isValidWasmAssetName(path)) throw new PkgError('bad_path', `nome de asset .wasm inválido: ${path}`);
      if (e.data.length > PKG_WASM_MAX_BYTES) throw new PkgError('too_big_file', `arquivo .wasm grande demais: ${path}`);
      const issue = wasmHeaderIssue(e.data);
      if (issue) throw new PkgError('wasm', `${issue}: ${path}`);
      if (wasm.length >= PKG_WASM_MAX_ASSETS) throw new PkgError('too_many_files', `mais de ${PKG_WASM_MAX_ASSETS} assets .wasm`);
      wasmTotal += e.data.length;
      if (wasmTotal > PKG_WASM_MAX_TOTAL_BYTES) throw new PkgError('too_big_total', 'assets .wasm grandes demais');
      files.set(path, e.data);
      wasm.push({ name: path, size: e.data.length, mime: PKG_WASM_MIME, sha256: sha256Hex(e.data) });
      continue;
    }
    if (EXECUTABLE_EXT.includes(ext)) throw new PkgError('file_type', `executável não permitido: ${path}`);
    if (!PKG_ALLOWED_EXT.includes(ext)) throw new PkgError('file_type', `tipo de arquivo não permitido: ${path}`);
    if (path === 'manifest.json') manifestBytes = e.data;
    else files.set(path, e.data);
  }
  if (!manifestBytes) throw new PkgError('no_manifest', 'manifest.json ausente na raiz do pacote');
  if (manifestBytes.length > MANIFEST_MAX_BYTES) throw new PkgError('manifest_big', 'manifest.json acima de 256 KiB');
  let text: string;
  try {
    text = decoder.decode(manifestBytes);
  } catch {
    throw new PkgError('manifest_json', 'manifest.json não está em UTF-8');
  }
  const manifest = parseManifestText(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  if (manifest.entry !== undefined && !files.has(manifest.entry)) throw new PkgError('entry_missing', `arquivo de entrada ausente: ${manifest.entry}`);
  const pkg: OpenedPackage = { manifest, files, wasm, warnings: ['Pacote sem assinatura: instale só de quem você confia.'] };
  const readme = files.get('README.md');
  if (readme) pkg.readme = new TextDecoder().decode(readme).slice(0, 20000);
  return pkg;
}

/** Abre e valida um `.hestiapkg` (bytes do zip). Nada é executado. Lança `PkgError` ou `ZipReadError`. */
export async function openPackage(bytes: Uint8Array, limits: ZipReadLimits = PKG_ZIP_LIMITS): Promise<OpenedPackage> {
  if (bytes.length > PKG_MAX_BYTES) throw new PkgError('too_big_pkg', 'pacote acima de 16 MiB');
  return assemble(await readZip(bytes, limits));
}

/** Pasta de desenvolvimento já lida (caminho relativo → bytes): mesmas regras do zip, mesmos limites. */
export function openPackageFolder(files: readonly ZipEntryData[], limits: ZipReadLimits = PKG_ZIP_LIMITS): OpenedPackage {
  if (files.length > limits.maxFiles) throw new PkgError('too_many_files', `mais de ${limits.maxFiles} arquivos`);
  let total = 0;
  for (const f of files) {
    if (f.data.length > limits.maxFileBytes) throw new PkgError('too_big_file', `arquivo grande demais: ${f.path}`);
    total += f.data.length;
  }
  if (total > limits.maxTotalBytes) throw new PkgError('too_big_total', 'conteúdo grande demais');
  const pkg = assemble(files);
  pkg.warnings.push('Pasta de desenvolvimento (não é um pacote .hestiapkg).');
  return pkg;
}
