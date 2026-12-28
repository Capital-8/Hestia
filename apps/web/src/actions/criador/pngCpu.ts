/**
 * Codec PNG mínimo em CPU puro (Node headless) e conversão base64 em blocos seguros para arquivos grandes (5+ MB).
 */

export interface RgbaBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

/** Converte Uint8Array para base64 em blocos de 32 KB (nunca estoura pilha com spread `...bytes`). */
export function bytesParaBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  const bloco = 0x8000;
  let bin = '';
  for (let i = 0; i < bytes.length; i += bloco) {
    const fatia = bytes.subarray(i, Math.min(i + bloco, bytes.length));
    bin += String.fromCharCode.apply(null, Array.from(fatia));
  }
  return btoa(bin);
}

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    c ^= bytes[i]!;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function chunkPng(tipo: string, dados: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + dados.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, dados.length, false);
  for (let i = 0; i < 4; i++) out[4 + i] = tipo.charCodeAt(i);
  out.set(dados, 8);
  const crc = crc32(out.subarray(4, 8 + dados.length));
  view.setUint32(8 + dados.length, crc, false);
  return out;
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

async function zlibMod(): Promise<{ deflateSync: (b: Uint8Array) => Uint8Array; inflateSync: (b: Uint8Array) => Uint8Array }> {
  const nome = 'node:zlib';
  return (await import(/* @vite-ignore */ nome)) as {
    deflateSync: (b: Uint8Array) => Uint8Array;
    inflateSync: (b: Uint8Array) => Uint8Array;
  };
}

/** Codifica buffer RGBA para PNG base64 (Node, sem depender de canvas). */
export async function codificarPngNode(img: RgbaBuffer): Promise<string> {
  const { deflateSync } = await zlibMod();
  const stride = img.width * 4;
  const raw = new Uint8Array((stride + 1) * img.height);
  for (let y = 0; y < img.height; y++) {
    raw[y * (stride + 1)] = 0;
    raw.set(img.data.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1);
  }
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, img.width, false);
  dv.setUint32(4, img.height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const idat = deflateSync(raw);
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const partes = [sig, chunkPng('IHDR', ihdr), chunkPng('IDAT', idat), chunkPng('IEND', new Uint8Array(0))];
  const total = partes.reduce((s, p) => s + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of partes) {
    out.set(p, off);
    off += p.length;
  }
  return bytesParaBase64(out);
}

/** Decodifica PNG simples (RGB/RGBA 8 bits) para RGBA (Node). */
export async function decodificarPngNode(bytes: Uint8Array): Promise<RgbaBuffer | null> {
  if (bytes.length < 24) return null;
  const { inflateSync } = await zlibMod();
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let pos = 8;
  let width = 0;
  let height = 0;
  let colorType = 6;
  let bitDepth = 8;
  const idats: Uint8Array[] = [];
  while (pos + 8 <= bytes.length) {
    const len = view.getUint32(pos, false);
    const tipo = String.fromCharCode(bytes[pos + 4]!, bytes[pos + 5]!, bytes[pos + 6]!, bytes[pos + 7]!);
    const dados = bytes.subarray(pos + 8, pos + 8 + len);
    pos += 12 + len;
    if (tipo === 'IHDR' && dados.length >= 13) {
      const hv = new DataView(dados.buffer, dados.byteOffset, dados.byteLength);
      width = hv.getUint32(0, false);
      height = hv.getUint32(4, false);
      bitDepth = dados[8]!;
      colorType = dados[9]!;
    } else if (tipo === 'IDAT') {
      idats.push(dados);
    } else if (tipo === 'IEND') {
      break;
    }
  }
  if (width <= 0 || height <= 0 || bitDepth !== 8 || (colorType !== 6 && colorType !== 2)) return null;
  const bpp = colorType === 6 ? 4 : 3;
  const joinedLen = idats.reduce((s, a) => s + a.length, 0);
  const joined = new Uint8Array(joinedLen);
  let off = 0;
  for (const a of idats) {
    joined.set(a, off);
    off += a.length;
  }
  let raw: Uint8Array;
  try {
    raw = inflateSync(joined);
  } catch {
    return null;
  }
  const stride = width * bpp;
  const dec = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)]!;
    const linhaRaw = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const linhaOut = dec.subarray(y * stride, (y + 1) * stride);
    for (let x = 0; x < stride; x++) {
      const cur = linhaRaw[x]!;
      const a = x >= bpp ? linhaOut[x - bpp]! : 0;
      const b = y > 0 ? dec[(y - 1) * stride + x]! : 0;
      const c = x >= bpp && y > 0 ? dec[(y - 1) * stride + x - bpp]! : 0;
      let val = cur;
      if (f === 1) val = (cur + a) & 255;
      else if (f === 2) val = (cur + b) & 255;
      else if (f === 3) val = (cur + ((a + b) >> 1)) & 255;
      else if (f === 4) val = (cur + paeth(a, b, c)) & 255;
      linhaOut[x] = val;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    if (bpp === 4) {
      rgba.set(dec.subarray(i * 4, i * 4 + 4), i * 4);
    } else {
      rgba[i * 4] = dec[i * 3]!;
      rgba[i * 4 + 1] = dec[i * 3 + 1]!;
      rgba[i * 4 + 2] = dec[i * 3 + 2]!;
      rgba[i * 4 + 3] = 255;
    }
  }
  return { width, height, data: rgba };
}
