/**
 * Assets `.wasm` de suplementos (docs/plugins/12-wasm.md, Onda 2 da plataforma).
 *
 * O `.wasm` é um asset do PRÓPRIO pacote (como o `entry` JavaScript): não dá acesso novo ao editor e não pede permissão
 * extra. Aqui ficam a validação de nome/cabeçalho, os limites, o hash, o armazenamento defensivo do host, a porta para o
 * runtime `script` e helpers para o Worker. Nada aqui executa bytes de terceiros; `loadWasmAsset` só é chamado pelo
 * código do suplemento (ou por um teste) depois que o host validou o pacote.
 *
 * Formato aceito: cabeçalho de 8 bytes `00 61 73 6d` (`\0asm`) + versão 1 em little-endian (`01 00 00 00`).
 * Limites: 8 MiB por arquivo, 16 MiB somados, 200 assets; nome/caminho relativo com `/` e extensão `.wasm` minúscula.
 */

/** MIME oficial de módulos WebAssembly. */
export const WASM_ASSET_MIME = 'application/wasm' as const;

/** Limites (os mesmos do `.hestiapkg`; o host nunca amplia). */
export const WASM_ASSET_LIMITS = {
  maxBytes: 8 * 1024 * 1024,
  maxTotalBytes: 16 * 1024 * 1024,
  maxAssets: 200,
  maxNameLength: 240,
  version: 1,
} as const;

export type WasmAssetErrorCode =
  | 'bad_name'
  | 'too_many'
  | 'too_big'
  | 'too_big_total'
  | 'bad_magic'
  | 'bad_version'
  | 'not_found'
  | 'bad_response';

/** Erro estável de asset `.wasm` (sanitização, limites, cabeçalho ou resposta da porta). */
export class WasmAssetError extends Error {
  readonly code: WasmAssetErrorCode;
  constructor(code: WasmAssetErrorCode, message: string) {
    super(message);
    this.name = 'WasmAssetError';
    this.code = code;
  }
}

const WASM_SEGMENT_RE = /^[A-Za-z0-9_][A-Za-z0-9._-]*$/;
const RESERVED_SEGMENT_RE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\..*)?$/i;
const PLUGIN_ID_RE = /^[a-z][a-z0-9-]*(\.[a-z][a-z0-9-]*)+$/;
const WASM_EXT = '.wasm';

/**
 * Nome/caminho de asset `.wasm`: relativo com `/`, sem `..`, sem `/` inicial, sem `\`, sem unidade do Windows, sem
 * caractere de controle, sem segmento oculto ou nome reservado, segmentos ASCII simples e extensão `.wasm` minúscula.
 */
export function isValidWasmAssetName(name: string): boolean {
  if (typeof name !== 'string' || name.length === 0 || name.length > WASM_ASSET_LIMITS.maxNameLength) return false;
  if (name.startsWith('/') || name.includes('\\') || /^[a-zA-Z]:/.test(name)) return false;
  if (!name.endsWith(WASM_EXT)) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(name)) return false;
  const parts = name.split('/');
  for (const p of parts) {
    if (p === '' || p === '.' || p === '..' || RESERVED_SEGMENT_RE.test(p) || !WASM_SEGMENT_RE.test(p)) return false;
  }
  const base = parts[parts.length - 1]!;
  return base.length > WASM_EXT.length;
}

/** Valida o nome e devolve-o; lança `WasmAssetError('bad_name')` fora do padrão. */
export function assertWasmAssetName(name: string): string {
  if (!isValidWasmAssetName(name)) throw new WasmAssetError('bad_name', `nome de asset .wasm inválido: ${String(name).slice(0, 80)}`);
  return name;
}

/** Confere cabeçalho: assinatura `\0asm` e versão 1. Devolve o motivo ou `null` se válido. */
export function wasmHeaderIssue(bytes: Uint8Array): string | null {
  if (bytes.length < 8) return 'arquivo .wasm menor que 8 bytes';
  if (bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) return 'assinatura mágica ausente (esperado \\0asm)';
  const version = (bytes[4]! | (bytes[5]! << 8) | (bytes[6]! << 16) | (bytes[7]! << 24)) >>> 0;
  if (version !== WASM_ASSET_LIMITS.version) return `versão ${version} não suportada (esperado ${WASM_ASSET_LIMITS.version})`;
  return null;
}

/** Valida bytes de um asset `.wasm` (tamanho e cabeçalho). Lança `WasmAssetError`. */
export function validateWasmAssetBytes(bytes: Uint8Array, name = '?'): void {
  if (!(bytes instanceof Uint8Array)) throw new WasmAssetError('bad_magic', `asset .wasm precisa ser Uint8Array: ${name}`);
  if (bytes.length > WASM_ASSET_LIMITS.maxBytes) throw new WasmAssetError('too_big', `asset .wasm acima de 8 MiB: ${name}`);
  if (bytes.length < 8) throw new WasmAssetError('bad_magic', `arquivo .wasm menor que 8 bytes: ${name}`);
  if (bytes[0] !== 0x00 || bytes[1] !== 0x61 || bytes[2] !== 0x73 || bytes[3] !== 0x6d) {
    throw new WasmAssetError('bad_magic', `assinatura mágica ausente (esperado \\0asm): ${name}`);
  }
  const version = (bytes[4]! | (bytes[5]! << 8) | (bytes[6]! << 16) | (bytes[7]! << 24)) >>> 0;
  if (version !== WASM_ASSET_LIMITS.version) {
    throw new WasmAssetError('bad_version', `versão ${version} não suportada (esperado ${WASM_ASSET_LIMITS.version}): ${name}`);
  }
}

/** SHA-256 síncrono em JS puro (hexadecimal minúsculo); igual em navegador, Worker e Node. */
export function sha256Hex(bytes: Uint8Array): string {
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

/** Metadados serializáveis de um asset `.wasm` (sem os bytes). */
export interface PluginWasmAssetInfo {
  name: string;
  size: number;
  mime: typeof WASM_ASSET_MIME;
  sha256: string;
}

/** Asset `.wasm` validado guardado pelo host (os bytes são cópias defensivas). */
export interface PluginWasmAsset extends PluginWasmAssetInfo {
  bytes: Uint8Array;
}

/** Armazenamento somente-leitura dos assets `.wasm` de UM suplemento (o host nunca mistura pacotes). */
export interface WasmAssetStore {
  /** Nomes ordenados. */
  list(): string[];
  has(name: string): boolean;
  size(name: string): number | null;
  sha256(name: string): string | null;
  /** Metadados (cópia) ou null. */
  info(name: string): PluginWasmAssetInfo | null;
  /** Lista de metadados em ordem de nome (pronta para serializar em JSON/IndexedDB). */
  infos(): PluginWasmAssetInfo[];
  /** Cópia dos bytes ou null (nome inválido também devolve null). */
  bytes(name: string): Uint8Array | null;
  /** Como `bytes`, mas lança `WasmAssetError` (`bad_name`/`not_found`). */
  require(name: string): Uint8Array;
  readonly count: number;
  readonly totalBytes: number;
}

export interface WasmAssetStoreOptions {
  maxBytes?: number;
  maxTotalBytes?: number;
  maxAssets?: number;
}

/**
 * Valida os arquivos `.wasm` de um pacote (mapa caminho → bytes) e devolve o armazenamento do suplemento. Arquivos que
 * não terminam em `.wasm` são ignorados (js, json, png etc.). Lança `WasmAssetError` no primeiro problema.
 */
export function createWasmAssetStore(
  files: ReadonlyMap<string, Uint8Array> | Readonly<Record<string, Uint8Array>>,
  opts: WasmAssetStoreOptions = {},
): WasmAssetStore {
  const maxBytes = opts.maxBytes ?? WASM_ASSET_LIMITS.maxBytes;
  const maxTotalBytes = opts.maxTotalBytes ?? WASM_ASSET_LIMITS.maxTotalBytes;
  const maxAssets = opts.maxAssets ?? WASM_ASSET_LIMITS.maxAssets;
  const entries: Array<[string, Uint8Array]> = files instanceof Map ? [...files.entries()] : Object.entries(files);
  const stored = new Map<string, PluginWasmAsset>();
  let totalBytes = 0;
  for (const [name, raw] of entries) {
    if (typeof name !== 'string' || !name.toLowerCase().endsWith(WASM_EXT)) continue;
    assertWasmAssetName(name);
    if (!(raw instanceof Uint8Array)) throw new WasmAssetError('bad_magic', `asset .wasm precisa ser Uint8Array: ${name}`);
    if (raw.length > maxBytes) throw new WasmAssetError('too_big', `asset .wasm acima de ${maxBytes} bytes: ${name}`);
    validateWasmAssetBytes(raw, name);
    if (stored.size >= maxAssets) throw new WasmAssetError('too_many', `mais de ${maxAssets} assets .wasm`);
    totalBytes += raw.length;
    if (totalBytes > maxTotalBytes) throw new WasmAssetError('too_big_total', `assets .wasm acima de ${maxTotalBytes} bytes no total`);
    if (stored.has(name)) throw new WasmAssetError('bad_name', `asset .wasm repetido: ${name}`);
    const copy = raw.slice();
    stored.set(name, {
      name,
      size: copy.length,
      mime: WASM_ASSET_MIME,
      sha256: sha256Hex(copy),
      bytes: copy,
    });
  }
  const names = [...stored.keys()].sort();
  const pick = (name: string): PluginWasmAsset | undefined =>
    typeof name === 'string' && isValidWasmAssetName(name) ? stored.get(name) : undefined;
  const info = (name: string): PluginWasmAssetInfo | null => {
    const a = pick(name);
    return a ? { name: a.name, size: a.size, mime: a.mime, sha256: a.sha256 } : null;
  };
  return {
    list: () => [...names],
    has: (name) => pick(name) !== undefined,
    size: (name) => pick(name)?.size ?? null,
    sha256: (name) => pick(name)?.sha256 ?? null,
    info,
    infos: () => names.map((n) => info(n)!),
    bytes: (name) => pick(name)?.bytes.slice() ?? null,
    require: (name) => {
      assertWasmAssetName(name);
      const a = stored.get(name);
      if (!a) throw new WasmAssetError('not_found', `asset .wasm não encontrado: ${name}`);
      return a.bytes.slice();
    },
    get count() {
      return stored.size;
    },
    get totalBytes() {
      return totalBytes;
    },
  };
}

// ---- contrato da porta Worker ↔ host (`ctx.assets`) ----

/** Métodos de porta que o Worker usa; o host implementa com `pluginWasmScriptPorts`. */
export const PLUGIN_ASSET_PORT_METHODS = {
  list: 'assets.list',
  get: 'assets.get',
} as const;

/** Portas síncronas para o `ScriptPorts` do host (ligar no `scriptHost.ts`). */
export interface PluginWasmScriptPorts {
  assetsList: () => string[];
  assetsGet: (name: string) => Uint8Array | null;
}

/** Adapta o armazenamento do pacote às portas do `ScriptHost` (nomes conferidos; bytes sempre cópia). */
export function pluginWasmScriptPorts(store: WasmAssetStore): PluginWasmScriptPorts {
  return {
    assetsList: () => store.list(),
    assetsGet: (name: string) => store.bytes(name),
  };
}

/** Vista assíncrona que o runtime `script` expõe em `ctx.assets` (o Worker não tem acesso síncrono ao pacote). */
export interface PluginAssetsApi {
  /** Nomes dos assets `.wasm` do próprio suplemento. */
  list(): Promise<string[]>;
  /** Cópia dos bytes de um asset `.wasm` (ou null se não existir). */
  bytes(name: string): Promise<Uint8Array | null>;
}

/** Transporte de porta usado pelo Worker (normalmente `port` do `workerRuntime`). */
export type AssetPortRequest = (method: string, args: unknown[]) => Promise<unknown>;

/**
 * Monta `ctx.assets` sobre o transporte de porta do Worker. Valida nome/resposta do host dos dois lados e devolve
 * sempre uma cópia validada dos bytes. Exemplo de uso futuro em `workerRuntime.ts`:
 *   ctx.assets = createPluginAssetsApi((method, args) => port(method as PortMethod, args));
 */
export function createPluginAssetsApi(request: AssetPortRequest): PluginAssetsApi {
  return {
    async list() {
      const v = await request(PLUGIN_ASSET_PORT_METHODS.list, []);
      if (!Array.isArray(v) || v.length > WASM_ASSET_LIMITS.maxAssets) {
        throw new WasmAssetError('bad_response', 'resposta inválida de assets.list');
      }
      const out: string[] = [];
      const seen = new Set<string>();
      for (const n of v) {
        if (typeof n !== 'string' || !isValidWasmAssetName(n) || seen.has(n)) {
          throw new WasmAssetError('bad_response', 'resposta inválida de assets.list');
        }
        seen.add(n);
        out.push(n);
      }
      return out.sort();
    },
    async bytes(name: string) {
      assertWasmAssetName(name);
      const v = await request(PLUGIN_ASSET_PORT_METHODS.get, [name]);
      if (v === null || v === undefined) return null;
      if (!(v instanceof Uint8Array)) throw new WasmAssetError('bad_response', `resposta inválida de assets.get: ${name}`);
      validateWasmAssetBytes(v, name);
      return v.slice();
    },
  };
}

/**
 * Compila os bytes do asset `.wasm` do pacote (via `ctx.assets.bytes`). Não há rede: o módulo vem do pacote instalado.
 * `imports` segue a API padrão do WebAssembly (ex.: `{ env: { memória } }`).
 */
export async function compileWasmAsset(assets: PluginAssetsApi, name: string): Promise<WebAssembly.Module> {
  assertWasmAssetName(name);
  const bytes = await assets.bytes(name);
  if (!bytes) throw new WasmAssetError('not_found', `asset .wasm não encontrado: ${name}`);
  // Cópia com ArrayBuffer próprio: o tipo de WebAssembly.compile exige BufferSource<ArrayBuffer> no TypeScript 5.7+.
  const buf = new Uint8Array(bytes.byteLength);
  buf.set(bytes);
  return WebAssembly.compile(buf);
}

/** Instancia um asset `.wasm` do pacote; atalho para `compileWasmAsset` + `WebAssembly.instantiate`. */
export async function loadWasmAsset(
  assets: PluginAssetsApi,
  name: string,
  imports: WebAssembly.Imports = {},
): Promise<WebAssembly.Instance> {
  const module = await compileWasmAsset(assets, name);
  return WebAssembly.instantiate(module, imports);
}

// ---- helpers de URL (opcionais; o runtime script usa bytes via porta) ----

export const PLUGIN_ASSET_URL_SCHEME = 'plugin-asset:';

/** URL virtual determinística de um asset do suplemento: `plugin-asset://<pluginId>/<nome.wasm>`. */
export function pluginAssetUrl(pluginId: string, name: string): string {
  if (!PLUGIN_ID_RE.test(pluginId)) throw new WasmAssetError('bad_name', 'pluginId inválido');
  assertWasmAssetName(name);
  return `${PLUGIN_ASSET_URL_SCHEME}//${pluginId}/${name}`;
}

/** Lê uma URL `plugin-asset://<pluginId>/<nome.wasm>`; devolve null se não for válida. */
export function parsePluginAssetUrl(url: string): { pluginId: string; name: string } | null {
  if (typeof url !== 'string' || !url.startsWith(`${PLUGIN_ASSET_URL_SCHEME}//`)) return null;
  const resto = url.slice(`${PLUGIN_ASSET_URL_SCHEME}//`.length);
  const barra = resto.indexOf('/');
  if (barra <= 0 || barra === resto.length - 1) return null;
  const pluginId = resto.slice(0, barra);
  const name = resto.slice(barra + 1);
  if (!PLUGIN_ID_RE.test(pluginId) || !isValidWasmAssetName(name)) return null;
  return { pluginId, name };
}

/**
 * Cria um `blob:` URL com `application/wasm` para APIs que aceitam URL (ex.: `<script type="module">` ou download).
 * Quem chama deve chamar `revokeWasmObjectUrl` quando terminar. Só para uso no host/thread principal.
 */
export function createWasmObjectUrl(bytes: Uint8Array): string {
  validateWasmAssetBytes(bytes);
  if (typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function' || typeof Blob === 'undefined') {
    throw new Error('URL.createObjectURL indisponível neste ambiente');
  }
  return URL.createObjectURL(new Blob([bytes.slice()], { type: WASM_ASSET_MIME }));
}

/** Revoga um `blob:` URL criado por `createWasmObjectUrl`. */
export function revokeWasmObjectUrl(url: string): void {
  if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(url);
}
