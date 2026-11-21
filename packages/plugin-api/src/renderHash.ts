/**
 * BLAKE3 + JSON canônico **dentro do `plugin-api`** (sem dependência de `@hestia/model`, que a
 * fronteira `check-boundaries` proíbe). O algoritmo é o mesmo de `packages/model/src/blake3.ts`;
 * a duplicação é de propósito para o pacote continuar sem dependências, e o teste de paridade
 * compara o hash daqui com o do modelo/Rust (`SCHEMAS §1.3`, `CONTRATO-CENA §5.4`).
 */

const IV = new Uint32Array([
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
]);

/** Permutação da mensagem entre rodadas (`MSG_SCHEDULE` do BLAKE3). */
const MSG_PERMUTATION = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8] as const;

const CHUNK_START = 1 << 0;
const CHUNK_END = 1 << 1;
const PARENT = 1 << 2;
const ROOT = 1 << 3;

/** 1024 bytes. */
const CHUNK_LEN = 1024;
/** 64 bytes. */
const BLOCK_LEN = 64;

const rotr = (x: number, n: number): number => ((x >>> n) | (x << (32 - n))) >>> 0;

/** `G` do BLAKE3 (igual ao do BLAKE2s), sobre os 16 words do estado. */
function g(s: Uint32Array, a: number, b: number, c: number, d: number, x: number, y: number): void {
  s[a] = (s[a]! + s[b]! + x) >>> 0;
  s[d] = rotr(s[d]! ^ s[a]!, 16);
  s[c] = (s[c]! + s[d]!) >>> 0;
  s[b] = rotr(s[b]! ^ s[c]!, 12);
  s[a] = (s[a]! + s[b]! + y) >>> 0;
  s[d] = rotr(s[d]! ^ s[a]!, 8);
  s[c] = (s[c]! + s[d]!) >>> 0;
  s[b] = rotr(s[b]! ^ s[c]!, 7);
}

/**
 * Compressão: 7 rodadas sobre o estado de 16 words. Devolve os 16 words de saída; os 8
 * primeiros são o chaining value e os 8 primeiros little-endian são o digest na raiz.
 */
function compress(cv: Uint32Array, block: Uint32Array, counterLo: number, counterHi: number, blockLen: number, flags: number): Uint32Array {
  const s = new Uint32Array(16);
  s.set(cv, 0);
  s[8] = IV[0]!;
  s[9] = IV[1]!;
  s[10] = IV[2]!;
  s[11] = IV[3]!;
  s[12] = counterLo >>> 0;
  s[13] = counterHi >>> 0;
  s[14] = blockLen >>> 0;
  s[15] = flags >>> 0;
  let m = Uint32Array.from(block);
  for (let round = 0; round < 7; round++) {
    g(s, 0, 4, 8, 12, m[0]!, m[1]!);
    g(s, 1, 5, 9, 13, m[2]!, m[3]!);
    g(s, 2, 6, 10, 14, m[4]!, m[5]!);
    g(s, 3, 7, 11, 15, m[6]!, m[7]!);
    g(s, 0, 5, 10, 15, m[8]!, m[9]!);
    g(s, 1, 6, 11, 12, m[10]!, m[11]!);
    g(s, 2, 7, 8, 13, m[12]!, m[13]!);
    g(s, 3, 4, 9, 14, m[14]!, m[15]!);
    if (round === 6) break;
    const next = new Uint32Array(16);
    for (let i = 0; i < 16; i++) next[i] = m[MSG_PERMUTATION[i]!]!;
    m = next;
  }
  for (let i = 0; i < 8; i++) {
    s[i] = (s[i]! ^ s[i + 8]!) >>> 0;
    s[i + 8] = (s[i + 8]! ^ cv[i]!) >>> 0;
  }
  return s;
}

/** Words little-endian de um bloco de até 64 bytes (zeros além do fim). */
function blockWords(input: Uint8Array, start: number, len: number): Uint32Array {
  const w = new Uint32Array(16);
  for (let i = 0; i < len; i++) w[i >> 2] = (w[i >> 2]! | (input[start + i]! << ((i & 3) * 8))) >>> 0;
  return w;
}

const cvOf = (out: Uint32Array): Uint32Array => out.slice(0, 8);

interface Output {
  cv: Uint32Array;
  block: Uint32Array;
  counterLo: number;
  counterHi: number;
  blockLen: number;
  flags: number;
}

/** Saída (chaining + bloco final) de um chunk de até 1024 bytes. */
function chunkOutput(chunk: Uint8Array, chunkIndex: number): Output {
  let cv: Uint32Array = IV.slice();
  const blocks = Math.max(1, Math.ceil(chunk.length / BLOCK_LEN));
  for (let i = 0; i < blocks - 1; i++) {
    cv = cvOf(compress(cv, blockWords(chunk, i * BLOCK_LEN, BLOCK_LEN), chunkIndex >>> 0, Math.floor(chunkIndex / 0x100000000), BLOCK_LEN, i === 0 ? CHUNK_START : 0));
  }
  const lastStart = (blocks - 1) * BLOCK_LEN;
  const lastLen = Math.min(BLOCK_LEN, chunk.length - lastStart);
  const flags = (blocks === 1 ? CHUNK_START : 0) | CHUNK_END;
  return {
    cv,
    block: blockWords(chunk, lastStart, lastLen),
    counterLo: chunkIndex >>> 0,
    counterHi: Math.floor(chunkIndex / 0x100000000),
    blockLen: lastLen,
    flags,
  };
}

const parentOutput = (left: Uint32Array, right: Uint32Array): Output => {
  const block = new Uint32Array(16);
  block.set(left, 0);
  block.set(right, 8);
  return { cv: IV.slice(), block, counterLo: 0, counterHi: 0, blockLen: BLOCK_LEN, flags: PARENT };
};

const chainingValue = (o: Output): Uint32Array =>
  cvOf(compress(o.cv, o.block, o.counterLo, o.counterHi, o.blockLen, o.flags));

/** Digest de 32 bytes do `Output` raiz (primeiros 8 words little-endian). */
function rootDigest(o: Output): Uint8Array {
  const words = compress(o.cv, o.block, o.counterLo, o.counterHi, o.blockLen, o.flags | ROOT);
  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    const w = words[i]!;
    out[i * 4] = w & 0xff;
    out[i * 4 + 1] = (w >>> 8) & 0xff;
    out[i * 4 + 2] = (w >>> 16) & 0xff;
    out[i * 4 + 3] = (w >>> 24) & 0xff;
  }
  return out;
}

/** Árvore: empilha o CV de um chunk já fechado, mesclando os irmãos completos. */
function addChunkCv(stack: Uint32Array[], cv: Uint32Array, totalChunks: number): void {
  let c = cv;
  let total = totalChunks;
  while ((total & 1) === 0) {
    const left = stack.pop();
    if (!left) break;
    c = chainingValue(parentOutput(left, c));
    total >>>= 1;
  }
  stack.push(c);
}

/** BLAKE3 hash (32 bytes) de `input`. */
export function blake3(input: Uint8Array): Uint8Array {
  const stack: Uint32Array[] = [];
  let offset = 0;
  let chunksDone = 0;
  while (input.length - offset > CHUNK_LEN) {
    const o = chunkOutput(input.subarray(offset, offset + CHUNK_LEN), chunksDone);
    chunksDone += 1;
    addChunkCv(stack, chainingValue(o), chunksDone);
    offset += CHUNK_LEN;
  }
  let out = chunkOutput(input.subarray(offset), chunksDone);
  while (stack.length > 0) {
    out = parentOutput(stack.pop()!, chainingValue(out));
  }
  return rootDigest(out);
}

/** BLAKE3 em hexadecimal minúsculo (64 caracteres). */
export function blake3Hex(input: Uint8Array): string {
  const bytes = blake3(input);
  let hex = '';
  for (const b of bytes) hex += b.toString(16).padStart(2, '0');
  return hex;
}

export const blake3OfText = (text: string): string => blake3Hex(new TextEncoder().encode(text));

/**
 * JSON canônico (`CONTRATO-CENA §5.4`): chaves ordenadas, `-0` → `0`, só números finitos.
 * Mesma forma de `canonicalJson` em `@hestia/model`; comparação coberta por `parity.test.ts`.
 */
export function canonicalJson(value: unknown): string {
  if (value === null) return 'null';
  switch (typeof value) {
    case 'boolean':
      return value ? 'true' : 'false';
    case 'number':
      if (!Number.isFinite(value)) throw new Error('JSON canônico não aceita NaN/Infinity.');
      return Object.is(value, -0) ? '0' : JSON.stringify(value);
    case 'string':
      return JSON.stringify(value);
    case 'object': {
      if (Array.isArray(value)) return `[${value.map((v) => canonicalJson(v === undefined ? null : v)).join(',')}]`;
      const obj = value as Record<string, unknown>;
      const keys = Object.keys(obj)
        .filter((k) => obj[k] !== undefined)
        .sort();
      return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
    }
    default:
      throw new Error(`JSON canônico não aceita ${typeof value}.`);
  }
}

/** `settingsHash` = `blake3:<64 hex>` do JSON canônico do settings projetado. */
export function renderSettingsHash(settings: unknown): string {
  return `blake3:${blake3OfText(canonicalJson(settings))}`;
}
