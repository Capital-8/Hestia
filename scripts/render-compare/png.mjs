// W1-B — PNG mínimo em Node puro (`node:zlib`), sem nenhuma dependência externa.
//
// decodePng(buffer) -> {width, height, data}
//   Suportado: bit depth 8, cor tipo 2 (RGB) e 6 (RGBA), sem entrelaçamento, os 5 filtros
//   (None, Sub, Up, Average, Paeth), qualquer quantidade de chunks IDAT e CRC conferido em
//   todo chunk. Fora do suportado (tipo/bit-depth/outro) o erro é sempre `throw new Error`
//   com o motivo — nunca silêncio nem imagem errada.
//
// encodePng({width, height, data}, {filter?}) -> Buffer
//   `data` é RGBA 8-bit; `filter` (0 a 4) é aplicado a todas as linhas; CRC32 próprio.
//
// Sem data/hora, sem aleatoriedade: a mesma entrada gera exatamente o mesmo buffer
// (regra de determinismo da frente do renderizador).

import zlib from 'node:zlib';

const ASSINATURA = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// CRC-32 ISO 3309 (mesmo polinômio do PNG), tabela gerada na carga do módulo.
const TABELA_CRC = (() => {
  const tabela = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabela[n] = c >>> 0;
  }
  return tabela;
})();

export function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = TABELA_CRC[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

// Preditor de Paeth (PNG spec 9.4): p = a + b - c; escolhe a, b ou c pela menor distância.
function paeth(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function lerIHDR(dados) {
  if (dados.length !== 13) throw new Error(`PNG: IHDR com ${dados.length} bytes (esperado 13)`);
  const width = dados.readUInt32BE(0);
  const height = dados.readUInt32BE(4);
  const bitDepth = dados[8];
  const colorType = dados[9];
  const compression = dados[10];
  const filtro = dados[11];
  const interlace = dados[12];
  if (width === 0 || height === 0) throw new Error('PNG: largura/altura zerada no IHDR');
  if (bitDepth !== 8) throw new Error(`PNG: bit depth ${bitDepth} não suportado (somente 8)`);
  if (colorType !== 2 && colorType !== 6) {
    throw new Error(`PNG: tipo de cor ${colorType} não suportado (somente 2 = RGB e 6 = RGBA)`);
  }
  if (compression !== 0) throw new Error(`PNG: método de compressão ${compression} não suportado (somente 0 = deflate)`);
  if (filtro !== 0) throw new Error(`PNG: método de filtro ${filtro} não suportado (somente 0)`);
  if (interlace !== 0) throw new Error(`PNG: entrelaçamento ${interlace} não suportado (somente 0 = sem entrelaçamento)`);
  return { width, height, colorType };
}

export function decodePng(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  if (buf.length < ASSINATURA.length || !buf.subarray(0, ASSINATURA.length).equals(ASSINATURA)) {
    throw new Error('PNG: assinatura inválida (o arquivo não começa com os 8 bytes da assinatura PNG)');
  }

  let pos = ASSINATURA.length;
  let ihdr = null;
  const idats = [];
  let viuIend = false;

  while (pos + 12 <= buf.length) {
    const comprimento = buf.readUInt32BE(pos);
    const tipo = buf.toString('latin1', pos + 4, pos + 8);
    const fim = pos + 12 + comprimento;
    if (fim > buf.length) {
      throw new Error(`PNG: chunk ${tipo} truncado (anuncia ${comprimento} bytes e só restam ${buf.length - pos - 8})`);
    }
    const crcEsperado = buf.readUInt32BE(pos + 8 + comprimento);
    const crcCalculado = crc32(buf.subarray(pos + 4, pos + 8 + comprimento));
    if (crcEsperado !== crcCalculado) {
      throw new Error(`PNG: CRC inválido no chunk ${tipo} (esperado 0x${crcEsperado.toString(16)}, calculado 0x${crcCalculado.toString(16)})`);
    }
    const dados = buf.subarray(pos + 8, pos + 8 + comprimento);

    if (tipo === 'IHDR') {
      if (ihdr) throw new Error('PNG: dois chunks IHDR');
      if (pos !== ASSINATURA.length) throw new Error('PNG: o IHDR não é o primeiro chunk');
      ihdr = lerIHDR(dados);
    } else if (tipo === 'IDAT') {
      idats.push(dados);
    } else if (tipo === 'IEND') {
      viuIend = true;
    }
    pos = fim;
    if (viuIend) break;
  }

  if (!ihdr) throw new Error('PNG: chunk IHDR ausente');
  if (idats.length === 0) throw new Error('PNG: chunk IDAT ausente');
  if (!viuIend) throw new Error('PNG: chunk IEND ausente (arquivo truncado)');

  let bruto;
  try {
    bruto = zlib.inflateSync(Buffer.concat(idats));
  } catch (err) {
    throw new Error(`PNG: falha ao descomprimir os ${idats.length} chunk(s) IDAT (${err.message})`);
  }

  const bpp = ihdr.colorType === 6 ? 4 : 3;
  const stride = ihdr.width * bpp;
  const esperado = ihdr.height * (stride + 1);
  if (bruto.length < esperado) {
    throw new Error(`PNG: dados descomprimidos incompletos (${bruto.length} bytes, esperado ${esperado})`);
  }

  // Reconstrói as linhas no domínio do PNG (cada byte depende do anterior/reconstruído).
  const recon = new Uint8Array(stride * ihdr.height);
  for (let y = 0; y < ihdr.height; y++) {
    const origem = y * (stride + 1);
    const tipoFiltro = bruto[origem];
    if (tipoFiltro > 4) throw new Error(`PNG: filtro ${tipoFiltro} inválido na linha ${y} (0–4)`);
    const dst = y * stride;
    for (let x = 0; x < stride; x++) {
      const filtrado = bruto[origem + 1 + x];
      const esq = x >= bpp ? recon[dst + x - bpp] : 0;
      const cima = y > 0 ? recon[dst - stride + x] : 0;
      const canto = y > 0 && x >= bpp ? recon[dst - stride + x - bpp] : 0;
      let preditor = 0;
      if (tipoFiltro === 1) preditor = esq;
      else if (tipoFiltro === 2) preditor = cima;
      else if (tipoFiltro === 3) preditor = (esq + cima) >> 1;
      else if (tipoFiltro === 4) preditor = paeth(esq, cima, canto);
      recon[dst + x] = (filtrado + preditor) & 0xff;
    }
  }

  // Normaliza para RGBA: tipo 6 já é RGBA; tipo 2 ganha alfa 255.
  const data = new Uint8Array(ihdr.width * ihdr.height * 4);
  if (bpp === 4) {
    data.set(recon);
  } else {
    const pixels = ihdr.width * ihdr.height;
    for (let i = 0; i < pixels; i++) {
      const o = i * 3;
      const d = i * 4;
      data[d] = recon[o];
      data[d + 1] = recon[o + 1];
      data[d + 2] = recon[o + 2];
      data[d + 3] = 255;
    }
  }
  return { width: ihdr.width, height: ihdr.height, data };
}

function chunk(tipo, dados) {
  const buf = Buffer.alloc(12 + dados.length);
  buf.writeUInt32BE(dados.length, 0);
  buf.write(tipo, 4, 'latin1');
  dados.copy(buf, 8);
  buf.writeUInt32BE(crc32(buf.subarray(4, 8 + dados.length)), 8 + dados.length);
  return buf;
}

export function encodePng({ width, height, data }, { filter = 0 } = {}) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0) {
    throw new Error(`encodePng: dimensão inválida (${width}×${height})`);
  }
  if (!Number.isInteger(filter) || filter < 0 || filter > 4) {
    throw new Error(`encodePng: filtro ${filter} inválido (esperado inteiro 0–4)`);
  }
  const esperado = width * height * 4;
  if (!data || data.length !== esperado) {
    throw new Error(`encodePng: data com ${data?.length ?? 0} bytes (esperado ${esperado} = ${width}×${height}×4 RGBA)`);
  }

  const bpp = 4;
  const stride = width * bpp;
  const bruto = Buffer.alloc(height * (stride + 1));
  for (let y = 0; y < height; y++) {
    const linha = y * (stride + 1);
    bruto[linha] = filter;
    const origem = y * stride;
    const cima = (y - 1) * stride;
    for (let x = 0; x < stride; x++) {
      const atual = data[origem + x];
      const esq = x >= bpp ? data[origem + x - bpp] : 0;
      const acima = y > 0 ? data[cima + x] : 0;
      const canto = y > 0 && x >= bpp ? data[cima + x - bpp] : 0;
      let preditor = 0;
      if (filter === 1) preditor = esq;
      else if (filter === 2) preditor = acima;
      else if (filter === 3) preditor = (esq + acima) >> 1;
      else if (filter === 4) preditor = paeth(esq, acima, canto);
      bruto[linha + 1 + x] = (atual - preditor) & 0xff;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // cor tipo 6 = RGBA
  ihdr[10] = 0; // compressão: deflate
  ihdr[11] = 0; // filtro padrão
  ihdr[12] = 0; // sem entrelaçamento

  const idat = zlib.deflateSync(bruto, { level: 6 });
  return Buffer.concat([
    ASSINATURA,
    chunk('IHDR', ihdr),
    chunk('IDAT', idat),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
