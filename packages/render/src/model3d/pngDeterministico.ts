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

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Adler-32 (o trailer do zlib). */
function adler32(bytes: Uint8Array): number {
  let a = 1;
  let b = 0;
  for (let i = 0; i < bytes.length; i++) {
    a = (a + bytes[i]!) % 65_521;
    b = (b + a) % 65_521;
  }
  return ((b << 16) | a) >>> 0;
}

function escreverU32(destino: Uint8Array, posicao: number, valor: number): void {
  destino[posicao] = (valor >>> 24) & 0xff;
  destino[posicao + 1] = (valor >>> 16) & 0xff;
  destino[posicao + 2] = (valor >>> 8) & 0xff;
  destino[posicao + 3] = valor & 0xff;
}

function concatenar(partes: Uint8Array[]): Uint8Array {
  const total = partes.reduce((soma, p) => soma + p.length, 0);
  const saida = new Uint8Array(total);
  let p = 0;
  for (const parte of partes) {
    saida.set(parte, p);
    p += parte.length;
  }
  return saida;
}

/** Um chunk PNG: tamanho (BE) + tipo + dados + CRC-32 de (tipo + dados). */
function bloco(tipo: string, dados: Uint8Array): Uint8Array {
  const corpo = new Uint8Array(4 + dados.length);
  for (let i = 0; i < 4; i++) corpo[i] = tipo.charCodeAt(i);
  corpo.set(dados, 4);
  const saida = new Uint8Array(12 + dados.length);
  escreverU32(saida, 0, dados.length);
  saida.set(corpo, 4);
  escreverU32(saida, 8 + dados.length, crc32(corpo));
  return saida;
}

/**
 * zlib com blocos armazenados: cabeçalho `78 01`, cada bloco `BFINAL/BTYPE=00` + LEN/NLEN (little-endian) + bytes, e o
 * Adler-32 dos dados crus. Sem compressão: o resultado não depende da implementação de zlib do motor.
 */
function zlibArmazenado(dados: Uint8Array): Uint8Array {
  const quantidade = Math.max(1, Math.ceil(dados.length / MAX_BLOCO_ARMAZENADO));
  const saida = new Uint8Array(2 + dados.length + quantidade * 5 + 4);
  saida[0] = 0x78;
  saida[1] = 0x01;
  let p = 2;
  let lido = 0;
  while (lido < dados.length || lido === 0) {
    const n = Math.min(MAX_BLOCO_ARMAZENADO, dados.length - lido);
    const ultimo = lido + n >= dados.length;
    saida[p++] = ultimo ? 0x01 : 0x00; // BFINAL, BTYPE=00 (armazenado, alinhado ao byte)
    saida[p++] = n & 0xff;
    saida[p++] = (n >>> 8) & 0xff;
    const complemento = ~n & 0xffff;
    saida[p++] = complemento & 0xff;
    saida[p++] = (complemento >>> 8) & 0xff;
    saida.set(dados.subarray(lido, lido + n), p);
    p += n;
    lido += n;
    if (ultimo) break;
  }
  escreverU32(saida, p, adler32(dados));
  p += 4;
  return saida.subarray(0, p);
}

/**
 * Codifica RGBA (8 bits por canal, `largura × altura × 4` bytes, linha a linha) em PNG determinístico:
 * assinatura, IHDR (8 bits, RGBA), UM IDAT com zlib sem compressão e IEND. Cada linha leva o filtro 0 (None).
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

  // Filtro 0 por linha + a linha de pixels: o dado cru do IDAT antes do zlib.
  const linhas = new Uint8Array(altura * (1 + largura * 4));
  for (let y = 0; y < altura; y++) {
    const origem = y * largura * 4;
    const destino = y * (1 + largura * 4);
    linhas[destino] = 0;
    linhas.set(pixels.subarray(origem, origem + largura * 4), destino + 1);
  }

  const ihdr = new Uint8Array(13);
  escreverU32(ihdr, 0, largura);
  escreverU32(ihdr, 4, altura);
  ihdr[8] = 8; // profundidade de bits
  ihdr[9] = 6; // tipo de cor: RGBA
  ihdr[10] = 0; // compressão: deflate
  ihdr[11] = 0; // filtro: adaptativo
  ihdr[12] = 0; // entrelaçamento: nenhum

  return concatenar([ASSINATURA, bloco('IHDR', ihdr), bloco('IDAT', zlibArmazenado(linhas)), bloco('IEND', new Uint8Array(0))]);
}
