/**
 * PNG determinístico a partir de RGBA (MATERIAL-UNICO §3, B3.4).
 *
 * As texturas procedurais (B3.5) precisam chegar ao sidecar como bytes, e os bytes não podem depender do motor nem da
 * versão da plataforma: nada de `CompressionStream`, nada de compressão. O PNG leva UM IDAT com zlib em blocos
 * **armazenados** (sem compressão), CRC-32 e Adler-32 próprios — a mesma entrada dá exatamente os mesmos bytes aqui e em
 * qualquer outro lugar. O alfa é preservado (o render o descarta depois, mas o PNG é válido como imagem).
 */

/** Assinatura PNG (8 bytes). */
const ASSINATURA = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Maior quantidade de bytes de um bloco armazenado do deflate (RFC 1951, LEN é 16 bits). */
const MAX_BLOCO_ARMAZENADO = 65_535;

/** CRC-32 (polinômio 0xEDB88320, o do PNG), tabela calculada uma vez. */
const TABELA_CRC = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabela[n] = c >>> 0;
  }
  return tabela;
})();

/** Adler-32 NMAX: maior número de bytes antes de aplicar módulo 65521 sem overflow de uint32. */
const ADLER_NMAX = 5552;
const ADLER_MOD = 65_521;

function crc32Trecho(bytes: Uint8Array, inicio: number, fim: number): number {
  let c = 0xffffffff;
  for (let i = inicio; i < fim; i++) c = TABELA_CRC[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function escreverU32(destino: Uint8Array, posicao: number, valor: number): void {
  destino[posicao] = (valor >>> 24) & 0xff;
  destino[posicao + 1] = (valor >>> 16) & 0xff;
  destino[posicao + 2] = (valor >>> 8) & 0xff;
  destino[posicao + 3] = valor & 0xff;
}

/**
 * Codifica RGBA (8 bits por canal, `largura × altura × 4` bytes, linha a linha) em PNG determinístico:
 * assinatura, IHDR (8 bits, RGBA), UM IDAT com zlib sem compressão e IEND. Cada linha leva o filtro 0 (None).
 * Alocação única e Adler-32 em blocos de 5552 bytes — saída **bit a bit idêntica** ao formato original.
 * Lança `Error` para dimensões inválidas ou tamanho de `rgba` diferente de `largura × altura × 4`.
 */
export function codificarPngRgba(largura: number, altura: number, rgba: Uint8Array | readonly number[]): Uint8Array {
  if (!Number.isInteger(largura) || !Number.isInteger(altura) || largura <= 0 || altura <= 0) {
    throw new Error(`PNG: dimensões inválidas ${largura}×${altura}`);
  }
  if (largura > 0x7fffffff || altura > 0x7fffffff) throw new Error(`PNG: dimensões grandes demais ${largura}×${altura}`);
  const pixels = rgba instanceof Uint8Array ? rgba : Uint8Array.from(rgba);
  const esperado = largura * altura * 4;
  if (pixels.length !== esperado) throw new Error(`PNG: ${pixels.length} bytes de RGBA para ${largura}×${altura} (esperado ${esperado})`);

  const stride = largura * 4;
  const rawStride = 1 + stride;
  const rawLen = altura * rawStride;
  const numBlocks = Math.max(1, Math.ceil(rawLen / MAX_BLOCO_ARMAZENADO));
  const zlibLen = 2 + rawLen + numBlocks * 5 + 4;
  // 8 (assinatura) + 25 (IHDR) + 12 + zlibLen (IDAT) + 12 (IEND)
  const out = new Uint8Array(8 + 25 + 12 + zlibLen + 12);

  // Assinatura PNG
  out.set(ASSINATURA, 0);

  // IHDR
  let p = 8;
  escreverU32(out, p, 13);
  out[p + 4] = 0x49; out[p + 5] = 0x48; out[p + 6] = 0x44; out[p + 7] = 0x52; // IHDR
  escreverU32(out, p + 8, largura);
  escreverU32(out, p + 12, altura);
  out[p + 16] = 8; // profundidade de bits
  out[p + 17] = 6; // tipo de cor: RGBA
  out[p + 18] = 0; // compressão: deflate
  out[p + 19] = 0; // filtro: adaptativo
  out[p + 20] = 0; // entrelaçamento: nenhum
  escreverU32(out, p + 21, crc32Trecho(out, p + 4, p + 21));
  p += 25;

  // IDAT (cabeçalho)
  const idatTipoInicio = p + 4;
  escreverU32(out, p, zlibLen);
  out[p + 4] = 0x49; out[p + 5] = 0x44; out[p + 6] = 0x41; out[p + 7] = 0x54; // IDAT
  p += 8;

  // zlib cabeçalho sem compressão (78 01)
  out[p++] = 0x78;
  out[p++] = 0x01;

  // Escreve os blocos armazenados (<= 65535 bytes) direto no buffer final enquanto acumula Adler-32
  let a = 1;
  let b = 0;
  let adlerRest = ADLER_NMAX;
  let rawPos = 0;
  let blockLeft = 0;
  let y = 0;
  let xOff = 0; // 0 = byte de filtro da linha, 1..stride = offset nos pixels da linha + 1

  while (rawPos < rawLen) {
    if (blockLeft === 0) {
      const n = Math.min(MAX_BLOCO_ARMAZENADO, rawLen - rawPos);
      const ultimo = rawPos + n >= rawLen;
      out[p++] = ultimo ? 0x01 : 0x00;
      out[p++] = n & 0xff;
      out[p++] = (n >>> 8) & 0xff;
      const comp = ~n & 0xffff;
      out[p++] = comp & 0xff;
      out[p++] = (comp >>> 8) & 0xff;
      blockLeft = n;
    }

    if (xOff === 0) {
      // Byte de filtro 0 (None)
      out[p++] = 0;
      b += a;
      adlerRest -= 1;
      if (adlerRest === 0) {
        a %= ADLER_MOD;
        b %= ADLER_MOD;
        adlerRest = ADLER_NMAX;
      }
      rawPos += 1;
      blockLeft -= 1;
      xOff = 1;
      continue;
    }

    const rowRem = stride - (xOff - 1);
    const take = Math.min(rowRem, blockLeft);
    const srcStart = y * stride + (xOff - 1);
    const srcEnd = srcStart + take;
    out.set(pixels.subarray(srcStart, srcEnd), p);

    // Adler-32 em lotes de até ADLER_NMAX bytes sem módulo por byte
    let i = srcStart;
    while (i < srcEnd) {
      const lim = Math.min(srcEnd, i + adlerRest);
      adlerRest -= lim - i;
      for (; i < lim; i++) {
        a += pixels[i]!;
        b += a;
      }
      if (adlerRest === 0) {
        a %= ADLER_MOD;
        b %= ADLER_MOD;
        adlerRest = ADLER_NMAX;
      }
    }

    p += take;
    rawPos += take;
    blockLeft -= take;
    xOff += take;
    if (xOff > stride) {
      xOff = 0;
      y += 1;
    }
  }

  a %= ADLER_MOD;
  b %= ADLER_MOD;
  escreverU32(out, p, ((b << 16) | a) >>> 0);
  p += 4;

  // CRC-32 do IDAT (tipo + dados zlib)
  escreverU32(out, p, crc32Trecho(out, idatTipoInicio, p));
  p += 4;

  // IEND
  escreverU32(out, p, 0);
  out[p + 4] = 0x49; out[p + 5] = 0x45; out[p + 6] = 0x4e; out[p + 7] = 0x44; // IEND
  escreverU32(out, p + 8, 0xae426082);
  return out;
}
