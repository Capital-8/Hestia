import { readFileSync } from 'node:fs';
import { inflateSync } from 'node:zlib';

export interface Imagem {
  w: number;
  h: number;
  rgba: Uint8Array;
}

/** Leitor mínimo de PNG de 8 bits RGB/RGBA sem entrelaçamento (o formato das texturas de folha e flor). */
export function lerPng(caminho: string): Imagem {
  const buf = readFileSync(caminho);
  let o = 8;
  let w = 0;
  let h = 0;
  let canais = 4;
  const idat: Buffer[] = [];
  while (o < buf.length) {
    const len = buf.readUInt32BE(o);
    const tipo = buf.toString('ascii', o + 4, o + 8);
    const dados = buf.subarray(o + 8, o + 8 + len);
    if (tipo === 'IHDR') {
      w = dados.readUInt32BE(0);
      h = dados.readUInt32BE(4);
      if (dados[8] !== 8 || (dados[9] !== 6 && dados[9] !== 2) || dados[12] !== 0) throw new Error(`PNG não suportado: ${caminho}`);
      canais = dados[9] === 6 ? 4 : 3;
    } else if (tipo === 'IDAT') idat.push(dados);
    o += 12 + len;
  }
  const cru = inflateSync(Buffer.concat(idat));
  const passo = w * canais;
  const px = new Uint8Array(passo * h);
  for (let y = 0; y < h; y++) {
    const filtro = cru[y * (passo + 1)]!;
    for (let x = 0; x < passo; x++) {
      const v = cru[y * (passo + 1) + 1 + x]!;
      const a = x >= canais ? px[y * passo + x - canais]! : 0;
      const b = y > 0 ? px[(y - 1) * passo + x]! : 0;
      const c = x >= canais && y > 0 ? px[(y - 1) * passo + x - canais]! : 0;
      let p = 0;
      if (filtro === 1) p = a;
      else if (filtro === 2) p = b;
      else if (filtro === 3) p = (a + b) >> 1;
      else if (filtro === 4) {
        const pa = Math.abs(b - c);
        const pb = Math.abs(a - c);
        const pc = Math.abs(a + b - 2 * c);
        p = pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[y * passo + x] = (v + p) & 255;
    }
  }
  const rgba = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    rgba[i * 4] = px[i * canais]!;
    rgba[i * 4 + 1] = px[i * canais + 1]!;
    rgba[i * 4 + 2] = px[i * canais + 2]!;
    rgba[i * 4 + 3] = canais === 4 ? px[i * canais + 3]! : 255;
  }
  return { w, h, rgba };
}
