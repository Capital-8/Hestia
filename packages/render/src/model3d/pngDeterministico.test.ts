/**
 * B3.4: PNG determinístico — bytes literais do MATERIAL-UNICO §3, CRC/Adler corretos e zlib sem compressão.
 * O teste também decodifica com o zlib do Node: se o envelope ou o Adler estiverem errados, `inflateSync` lança.
 */
import { inflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { codificarPngRgba } from './pngDeterministico.ts';

const PNG_1X1 =
  '89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c48900000010494441547801010500faff00ff0000ff050001fffa5c88d10000000049454e44ae426082';

function hex(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('hex');
}

function lerU32(bytes: Uint8Array, p: number): number {
  return ((bytes[p]! << 24) | (bytes[p + 1]! << 16) | (bytes[p + 2]! << 8) | bytes[p + 3]!) >>> 0;
}

function ascii(bytes: Uint8Array): string {
  return String.fromCharCode(...bytes);
}

interface Chunk {
  tipo: string;
  dados: Uint8Array;
  crc: number;
  /** Bytes de tipo + dados, o que o CRC cobre. */
  corpo: Uint8Array;
}

function chunks(png: Uint8Array): Chunk[] {
  const saida: Chunk[] = [];
  let p = 8;
  while (p < png.length) {
    const tamanho = lerU32(png, p);
    const tipo = ascii(png.subarray(p + 4, p + 8));
    const dados = png.subarray(p + 8, p + 8 + tamanho);
    saida.push({ tipo, dados, crc: lerU32(png, p + 8 + tamanho), corpo: png.subarray(p + 4, p + 8 + tamanho) });
    p += 12 + tamanho;
  }
  return saida;
}

/** CRC-32 independente (bitwise), só para conferir o que o codificador gravou. */
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  return (c ^ 0xffffffff) >>> 0;
}

describe('codificarPngRgba', () => {
  it('1×1 vermelho opaco: 73 bytes literais do documento', () => {
    const png = codificarPngRgba(1, 1, Uint8Array.from([0xff, 0, 0, 0xff]));
    expect(png.length).toBe(73);
    expect(hex(png)).toBe(PNG_1X1);

    const blocos = chunks(png);
    expect(blocos.map((b) => b.tipo)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect([...blocos[0]!.dados]).toEqual([0, 0, 0, 1, 0, 0, 0, 1, 8, 6, 0, 0, 0]);
    expect(blocos[0]!.crc).toBe(0x1f15c489);
    // zlib sem compressão: 78 01 + bloco armazenado final (01) + LEN 5 / NLEN fffa + filtro+pixel + Adler literal.
    expect([...blocos[1]!.dados]).toEqual([0x78, 0x01, 0x01, 0x05, 0x00, 0xfa, 0xff, 0x00, 0xff, 0x00, 0x00, 0xff, 0x05, 0x00, 0x01, 0xff]);
    expect(blocos[2]!.crc).toBe(0xae426082);
    for (const b of blocos) expect(b.crc).toBe(crc32(b.corpo));
  });

  it('2×2: prefixo/sufixo literais do documento, 86 bytes e linhas decodificáveis', () => {
    const rgba = Uint8Array.from([0xff, 0, 0, 0xff, 0, 0xff, 0, 0xff, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    const png = codificarPngRgba(2, 2, rgba);
    expect(png.length).toBe(86);
    expect(hex(png.subarray(0, 33))).toBe('89504e470d0a1a0a0000000d494844520000000200000002080600000072b60d24');
    expect(hex(png.subarray(-12))).toBe('0000000049454e44ae426082');

    const blocos = chunks(png);
    expect(blocos.map((b) => b.tipo)).toEqual(['IHDR', 'IDAT', 'IEND']);
    expect(blocos[0]!.crc).toBe(0x72b60d24);
    for (const b of blocos) expect(b.crc).toBe(crc32(b.corpo));

    // Dado cru do IDAT: filtro 0 + as duas linhas de RGBA.
    const cru = Uint8Array.from([0, 0xff, 0, 0, 0xff, 0, 0xff, 0, 0xff, 0, 0, 0, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]);
    expect([...inflateSync(Buffer.from(blocos[1]!.dados))]).toEqual([...cru]);
    // Envelope sem compressão: 78 01, bloco final armazenado (01), LEN 18 (0x12 0x00), NLEN 0xffed, e o Adler literal.
    expect([...blocos[1]!.dados.subarray(0, 7)]).toEqual([0x78, 0x01, 0x01, 0x12, 0x00, 0xed, 0xff]);
    expect([...blocos[1]!.dados.subarray(-4)]).toEqual([0x49, 0xc8, 0x09, 0xf7]);
  });

  it('determinístico: três codificações da mesma entrada dão os mesmos bytes', () => {
    const rgba = Uint8Array.from([0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc, 0xde, 0xf0, 0x11, 0x22, 0x33, 0x44]);
    const a = hex(codificarPngRgba(1, 3, rgba));
    const b = hex(codificarPngRgba(1, 3, rgba));
    const c = hex(codificarPngRgba(1, 3, rgba));
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('imagem que passa de 65 535 bytes crus usa mais de um bloco armazenado', () => {
    const largura = 200;
    const altura = 100;
    const rgba = new Uint8Array(largura * altura * 4);
    for (let i = 0; i < rgba.length; i++) rgba[i] = i % 251;
    const png = codificarPngRgba(largura, altura, rgba);
    const idat = chunks(png).find((b) => b.tipo === 'IDAT')!;
    expect(idat.dados[2]).toBe(0x00); // primeiro bloco: NÃO final, armazenado
    expect(idat.dados[3]).toBe(0xff); // LEN 65535 (little-endian)
    expect(idat.dados[4]).toBe(0xff);
    // Segundo bloco começa em 2 + 5 + 65535, É final (01) e leva o resto dos bytes crus (14565).
    const inicioSegundo = 2 + 5 + 65535;
    expect(idat.dados[inicioSegundo]).toBe(0x01);
    expect([...idat.dados.subarray(inicioSegundo + 1, inicioSegundo + 3)]).toEqual([0xe5, 0x38]); // 14565

    const linhas = new Uint8Array(altura * (1 + largura * 4));
    for (let y = 0; y < altura; y++) linhas.set(rgba.subarray(y * largura * 4, (y + 1) * largura * 4), y * (1 + largura * 4) + 1);
    expect([...inflateSync(Buffer.from(idat.dados))]).toEqual([...linhas]);
  });

  it('recusa dimensões inválidas e tamanho de RGBA diferente de largura × altura × 4', () => {
    expect(() => codificarPngRgba(0, 1, new Uint8Array(0))).toThrow('dimensões inválidas');
    expect(() => codificarPngRgba(1.5, 1, new Uint8Array(6))).toThrow('dimensões inválidas');
    expect(() => codificarPngRgba(2, 2, new Uint8Array(15))).toThrow('esperado 16');
  });
});
