/**
 * BLAKE3 mínimo (hash de 32 bytes) em TS puro, sem dependência.
 *
 * `Project.render` projeta o `settings` canônico e o `settingsHash` é BLAKE3 desse JSON
 * (`SCHEMAS §1.3/§7`; `CONTRATO-CENA §5.4`). A F1 não tem binding nativo no modelo (o hash
 * de cena/malha vem depois), então a implementação mora aqui, do mesmo lado da canonização
 * do JSON, para TS e Rust (F1.5) compararem o mesmo valor. Só o modo hash (`flags` de chunk/
 * parent/root) é usado; keyed_hash e derive_key não fazem parte do contrato.
 */

const IV0 = 0x6a09e667;
const IV1 = 0xbb67ae85;
const IV2 = 0x3c6ef372;
const IV3 = 0xa54ff53a;
const IV4 = 0x510e527f;
const IV5 = 0x9b05688c;
const IV6 = 0x1f83d9ab;
const IV7 = 0x5be0cd19;

const CHUNK_START = 1 << 0;
const CHUNK_END = 1 << 1;
const PARENT = 1 << 2;
const ROOT = 1 << 3;

/** 1024 bytes. */
const CHUNK_LEN = 1024;
/** 64 bytes. */
const BLOCK_LEN = 64;

const HEX_LUT = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
const textEncoder = new TextEncoder();

const WORK_CV = new Uint32Array(8);
const WORK_PARENT_BLOCK = new Uint32Array(16);
const WORK_OUT = new Uint32Array(16);
const WORK_MSG = new Uint32Array(16);
const WORK_STACK = Array.from({ length: 64 }, () => new Uint32Array(8));

/** Compressão BLAKE3 sem alocações: 7 rodadas sobre variáveis escalares locais. */
function compressInto(
  cv: Uint32Array,
  block: Uint32Array,
  counterLo: number,
  counterHi: number,
  blockLen: number,
  flags: number,
  dest: Uint32Array,
): void {
  let s0 = cv[0]!, s1 = cv[1]!, s2 = cv[2]!, s3 = cv[3]!;
  let s4 = cv[4]!, s5 = cv[5]!, s6 = cv[6]!, s7 = cv[7]!;
  let s8 = IV0, s9 = IV1, s10 = IV2, s11 = IV3;
  let s12 = counterLo >>> 0, s13 = counterHi >>> 0, s14 = blockLen >>> 0, s15 = flags >>> 0;

  let m0 = block[0]!, m1 = block[1]!, m2 = block[2]!, m3 = block[3]!;
  let m4 = block[4]!, m5 = block[5]!, m6 = block[6]!, m7 = block[7]!;
  let m8 = block[8]!, m9 = block[9]!, m10 = block[10]!, m11 = block[11]!;
  let m12 = block[12]!, m13 = block[13]!, m14 = block[14]!, m15 = block[15]!;

  for (let round = 0; round < 7; round++) {
    s0 = (s0 + s4 + m0) | 0; s12 ^= s0; s12 = (s12 >>> 16) | (s12 << 16);
    s8 = (s8 + s12) | 0; s4 ^= s8; s4 = (s4 >>> 12) | (s4 << 20);
    s0 = (s0 + s4 + m1) | 0; s12 ^= s0; s12 = (s12 >>> 8) | (s12 << 24);
    s8 = (s8 + s12) | 0; s4 ^= s8; s4 = (s4 >>> 7) | (s4 << 25);

    s1 = (s1 + s5 + m2) | 0; s13 ^= s1; s13 = (s13 >>> 16) | (s13 << 16);
    s9 = (s9 + s13) | 0; s5 ^= s9; s5 = (s5 >>> 12) | (s5 << 20);
    s1 = (s1 + s5 + m3) | 0; s13 ^= s1; s13 = (s13 >>> 8) | (s13 << 24);
    s9 = (s9 + s13) | 0; s5 ^= s9; s5 = (s5 >>> 7) | (s5 << 25);

    s2 = (s2 + s6 + m4) | 0; s14 ^= s2; s14 = (s14 >>> 16) | (s14 << 16);
    s10 = (s10 + s14) | 0; s6 ^= s10; s6 = (s6 >>> 12) | (s6 << 20);
    s2 = (s2 + s6 + m5) | 0; s14 ^= s2; s14 = (s14 >>> 8) | (s14 << 24);
    s10 = (s10 + s14) | 0; s6 ^= s10; s6 = (s6 >>> 7) | (s6 << 25);

    s3 = (s3 + s7 + m6) | 0; s15 ^= s3; s15 = (s15 >>> 16) | (s15 << 16);
    s11 = (s11 + s15) | 0; s7 ^= s11; s7 = (s7 >>> 12) | (s7 << 20);
    s3 = (s3 + s7 + m7) | 0; s15 ^= s3; s15 = (s15 >>> 8) | (s15 << 24);
    s11 = (s11 + s15) | 0; s7 ^= s11; s7 = (s7 >>> 7) | (s7 << 25);

    s0 = (s0 + s5 + m8) | 0; s15 ^= s0; s15 = (s15 >>> 16) | (s15 << 16);
    s10 = (s10 + s15) | 0; s5 ^= s10; s5 = (s5 >>> 12) | (s5 << 20);
    s0 = (s0 + s5 + m9) | 0; s15 ^= s0; s15 = (s15 >>> 8) | (s15 << 24);
    s10 = (s10 + s15) | 0; s5 ^= s10; s5 = (s5 >>> 7) | (s5 << 25);

    s1 = (s1 + s6 + m10) | 0; s12 ^= s1; s12 = (s12 >>> 16) | (s12 << 16);
    s11 = (s11 + s12) | 0; s6 ^= s11; s6 = (s6 >>> 12) | (s6 << 20);
    s1 = (s1 + s6 + m11) | 0; s12 ^= s1; s12 = (s12 >>> 8) | (s12 << 24);
    s11 = (s11 + s12) | 0; s6 ^= s11; s6 = (s6 >>> 7) | (s6 << 25);

    s2 = (s2 + s7 + m12) | 0; s13 ^= s2; s13 = (s13 >>> 16) | (s13 << 16);
    s8 = (s8 + s13) | 0; s7 ^= s8; s7 = (s7 >>> 12) | (s7 << 20);
    s2 = (s2 + s7 + m13) | 0; s13 ^= s2; s13 = (s13 >>> 8) | (s13 << 24);
    s8 = (s8 + s13) | 0; s7 ^= s8; s7 = (s7 >>> 7) | (s7 << 25);

    s3 = (s3 + s4 + m14) | 0; s14 ^= s3; s14 = (s14 >>> 16) | (s14 << 16);
    s9 = (s9 + s14) | 0; s4 ^= s9; s4 = (s4 >>> 12) | (s4 << 20);
    s3 = (s3 + s4 + m15) | 0; s14 ^= s3; s14 = (s14 >>> 8) | (s14 << 24);
    s9 = (s9 + s14) | 0; s4 ^= s9; s4 = (s4 >>> 7) | (s4 << 25);

    if (round === 6) break;
    const t0 = m0, t1 = m1, t2 = m2, t3 = m3, t4 = m4, t5 = m5, t6 = m6, t7 = m7;
    const t8 = m8, t9 = m9, t10 = m10, t11 = m11, t12 = m12, t13 = m13, t14 = m14, t15 = m15;
    m0 = t2; m1 = t6; m2 = t3; m3 = t10; m4 = t7; m5 = t0; m6 = t4; m7 = t13;
    m8 = t1; m9 = t11; m10 = t12; m11 = t5; m12 = t9; m13 = t14; m14 = t15; m15 = t8;
  }

  dest[0] = (s0 ^ s8) >>> 0;
  dest[1] = (s1 ^ s9) >>> 0;
  dest[2] = (s2 ^ s10) >>> 0;
  dest[3] = (s3 ^ s11) >>> 0;
  dest[4] = (s4 ^ s12) >>> 0;
  dest[5] = (s5 ^ s13) >>> 0;
  dest[6] = (s6 ^ s14) >>> 0;
  dest[7] = (s7 ^ s15) >>> 0;
}

function readBlockWords(input: Uint8Array, start: number, len: number, dest: Uint32Array): void {
  if (len === BLOCK_LEN) {
    let p = start;
    for (let i = 0; i < 16; i++, p += 4) {
      dest[i] = (input[p]! | (input[p + 1]! << 8) | (input[p + 2]! << 16) | (input[p + 3]! << 24)) >>> 0;
    }
    return;
  }
  dest.fill(0);
  const full = len >> 2;
  let p = start;
  for (let i = 0; i < full; i++, p += 4) {
    dest[i] = (input[p]! | (input[p + 1]! << 8) | (input[p + 2]! << 16) | (input[p + 3]! << 24)) >>> 0;
  }
  const rem = len & 3;
  if (rem > 0) {
    let w = 0;
    for (let j = 0; j < rem; j++) w |= input[p + j]! << (j * 8);
    dest[full] = w >>> 0;
  }
}

function setIv(cv: Uint32Array): void {
  cv[0] = IV0; cv[1] = IV1; cv[2] = IV2; cv[3] = IV3;
  cv[4] = IV4; cv[5] = IV5; cv[6] = IV6; cv[7] = IV7;
}

function compressChunk(input: Uint8Array, start: number, len: number, chunkIndex: number, isRoot: boolean, dest: Uint32Array): void {
  const cv = WORK_CV;
  setIv(cv);
  const counterLo = chunkIndex >>> 0;
  const counterHi = Math.floor(chunkIndex / 0x100000000);
  const blocks = len <= BLOCK_LEN ? 1 : ((len + BLOCK_LEN - 1) >> 6);
  const msg = WORK_MSG;
  for (let i = 0; i < blocks - 1; i++) {
    readBlockWords(input, start + (i << 6), BLOCK_LEN, msg);
    compressInto(cv, msg, counterLo, counterHi, BLOCK_LEN, i === 0 ? CHUNK_START : 0, cv);
  }
  const lastStart = start + ((blocks - 1) << 6);
  const lastLen = len - ((blocks - 1) << 6);
  readBlockWords(input, lastStart, lastLen, msg);
  const flags = (blocks === 1 ? CHUNK_START : 0) | CHUNK_END | (isRoot ? ROOT : 0);
  compressInto(cv, msg, counterLo, counterHi, lastLen, flags, dest);
}

/** BLAKE3 hash (32 bytes) de `input`. */
export function blake3(input: Uint8Array): Uint8Array {
  const len = input.length;
  let stackLen = 0;
  let offset = 0;
  let chunksDone = 0;
  const ivCv = WORK_OUT;
  const parentBlock = WORK_PARENT_BLOCK;

  while (len - offset > CHUNK_LEN) {
    const slot = WORK_STACK[stackLen]!;
    compressChunk(input, offset, CHUNK_LEN, chunksDone, false, slot);
    chunksDone += 1;
    let total = chunksDone;
    stackLen += 1;
    while ((total & 1) === 0 && stackLen >= 2) {
      const right = WORK_STACK[stackLen - 1]!;
      const left = WORK_STACK[stackLen - 2]!;
      parentBlock.set(left, 0);
      parentBlock.set(right, 8);
      setIv(ivCv);
      compressInto(ivCv, parentBlock, 0, 0, BLOCK_LEN, PARENT, left);
      stackLen -= 1;
      total >>>= 1;
    }
    offset += CHUNK_LEN;
  }

  const outWords = WORK_OUT;
  if (stackLen === 0) {
    compressChunk(input, offset, len - offset, chunksDone, true, outWords);
  } else {
    compressChunk(input, offset, len - offset, chunksDone, false, WORK_STACK[stackLen]!);
    let right = WORK_STACK[stackLen]!;
    while (stackLen > 1) {
      const left = WORK_STACK[stackLen - 1]!;
      parentBlock.set(left, 0);
      parentBlock.set(right, 8);
      setIv(WORK_CV);
      compressInto(WORK_CV, parentBlock, 0, 0, BLOCK_LEN, PARENT, left);
      right = left;
      stackLen -= 1;
    }
    const left = WORK_STACK[0]!;
    parentBlock.set(left, 0);
    parentBlock.set(right, 8);
    setIv(WORK_CV);
    compressInto(WORK_CV, parentBlock, 0, 0, BLOCK_LEN, PARENT | ROOT, outWords);
  }

  const out = new Uint8Array(32);
  for (let i = 0; i < 8; i++) {
    const w = outWords[i]!;
    out[i * 4] = w & 0xff;
    out[i * 4 + 1] = (w >>> 8) & 0xff;
    out[i * 4 + 2] = (w >>> 16) & 0xff;
    out[i * 4 + 3] = (w >>> 24) & 0xff;
  }
  return out;
}

/** BLAKE3 em hexadecimal minúsculo (64 caracteres). */
export function blake3Hex(input: Uint8Array): string {
  const bytes = blake3(input);
  let hex = '';
  for (let i = 0; i < 32; i++) hex += HEX_LUT[bytes[i]!]!;
  return hex;
}

export const blake3OfText = (text: string): string => blake3Hex(textEncoder.encode(text));
