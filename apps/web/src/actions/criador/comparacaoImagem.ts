/**
 * Montagem da imagem única lado a lado de `criador.comparar` (e contorno sobreposto na vista lateral).
 * - No navegador: fotografa o modelo limpo via `fotografar` e compõe em `<canvas>`.
 * - Em Node (testes headless sem DOM): projeta a silhueta por CPU e codifica PNG real via `node:zlib`.
 */

import type { ChatDiffMedida } from '@hestia/action-api';
import type { Familia, Material } from '@hestia/model';
import {
  analisarFundoEContorno,
  compararContornos,
  desenharPoligonoContorno,
  rasterizarContornoPoligono,
  type ResultadoContorno,
  type ResultadoFundo,
} from './contorno.ts';
import type { CameraComparacao, VistaComparacao } from './comparacao.ts';
import { solidosDe, uniao, type Solido } from './geometria.ts';

export interface RgbaBuffer {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8Array;
}

export interface ResultadoImagemComparacao {
  readonly imagemBase64: string;
  readonly width: number;
  readonly height: number;
  readonly contorno: ResultadoContorno;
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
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
  return Buffer.from(out).toString('base64');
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

/** Projeta as caixas/triângulos do modelo em CPU puro (usado quando não há WebGL/DOM). */
export function projetarSilhuetaCpu(
  solidos: readonly Solido[],
  camera: CameraComparacao,
  width: number,
  height: number,
): RgbaBuffer {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = 240;
    data[i * 4 + 1] = 239;
    data[i * 4 + 2] = 236;
    data[i * 4 + 3] = 255;
  }
  const caixa = uniao(solidos);
  if (!caixa) return { width, height, data };
  const cx = (caixa.min[0] + caixa.max[0]) / 2;
  const cy = (caixa.min[1] + caixa.max[1]) / 2;
  const cz = (caixa.min[2] + caixa.max[2]) / 2;
  const az = (camera.azimute * Math.PI) / 180;
  const el = (camera.elevacao * Math.PI) / 180;
  const dirX = Math.sin(az) * Math.cos(el);
  const dirY = -Math.cos(az) * Math.cos(el);
  const dirZ = Math.sin(el);
  const rX = Math.cos(az);
  const rY = Math.sin(az);
  const uX = -Math.sin(az) * Math.sin(el);
  const uY = Math.cos(az) * Math.sin(el);
  const uZ = Math.cos(el);
  const raio = Math.max(100, Math.hypot(caixa.max[0] - caixa.min[0], caixa.max[1] - caixa.min[1], caixa.max[2] - caixa.min[2]) / 2);
  const escala = (Math.min(width, height) * 0.4) / raio;

  const pintar = (px: number, py: number, lum: number): void => {
    const ix = Math.round(px);
    const iy = Math.round(py);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return;
    const i = (iy * width + ix) * 4;
    const v = Math.max(55, Math.min(200, Math.round(lum)));
    data[i] = v;
    data[i + 1] = Math.round(v * 0.98);
    data[i + 2] = Math.round(v * 0.96);
    data[i + 3] = 255;
  };

  for (const s of solidos) {
    const bminX = s.min[0], bminY = s.min[1], bminZ = s.min[2];
    const bmaxX = s.max[0], bmaxY = s.max[1], bmaxZ = s.max[2];
    const maiorPx = Math.max(bmaxX - bminX, bmaxY - bminY, bmaxZ - bminZ) * escala;
    const passos = Math.max(16, Math.min(120, Math.ceil(maiorPx * 1.4)));
    for (let a = 0; a <= passos; a++) {
      for (let b = 0; b <= passos; b++) {
        const ta = a / passos;
        const tb = b / passos;
        const pts: [number, number, number, number][] = [
          [bminX + (bmaxX - bminX) * ta, bminY + (bmaxY - bminY) * tb, bmaxZ, 175],
          [bminX + (bmaxX - bminX) * ta, bminY, bminZ + (bmaxZ - bminZ) * tb, 145],
          [bmaxX, bminY + (bmaxY - bminY) * ta, bminZ + (bmaxZ - bminZ) * tb, 130],
          [bminX, bminY + (bmaxY - bminY) * ta, bminZ + (bmaxZ - bminZ) * tb, 125],
          [bminX + (bmaxX - bminX) * ta, bmaxY, bminZ + (bmaxZ - bminZ) * tb, 120],
        ];
        for (const [wx, wy, wz, baseLum] of pts) {
          const dx = wx - cx;
          const dy = wy - cy;
          const dz = wz - cz;
          const sx = width / 2 + (dx * rX + dy * rY) * escala;
          const sy = height / 2 - (dx * uX + dy * uY + dz * uZ) * escala;
          const prof = (dx * dirX + dy * dirY + dz * dirZ) / raio;
          pintar(sx, sy, baseLum + prof * 18);
          pintar(sx + 1, sy, baseLum + prof * 18);
          pintar(sx, sy + 1, baseLum + prof * 18);
        }
      }
    }
  }
  return { width, height, data };
}

function redimensionarRgba(src: RgbaBuffer, w: number, h: number): RgbaBuffer {
  if (src.width === w && src.height === h) return src;
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / h));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / w));
      const si = (sy * src.width + sx) * 4;
      const di = (y * w + x) * 4;
      data[di] = src.data[si]!;
      data[di + 1] = src.data[si + 1]!;
      data[di + 2] = src.data[si + 2]!;
      data[di + 3] = src.data[si + 3]!;
    }
  }
  return { width: w, height: h, data };
}

function colarPainel(dst: Uint8Array, dstW: number, src: RgbaBuffer, offX: number, offY: number): void {
  for (let y = 0; y < src.height; y++) {
    const si = y * src.width * 4;
    const di = ((offY + y) * dstW + offX) * 4;
    dst.set(src.data.subarray(si, si + src.width * 4), di);
  }
}

function escalarPoligono(
  pts: readonly (readonly [number, number])[],
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): readonly (readonly [number, number])[] {
  const sx = srcW > 0 ? dstW / srcW : 1;
  const sy = srcH > 0 ? dstH / srcH : 1;
  return pts.map(([x, y]) => [x * sx, y * sy] as const);
}

function avaliarContornoInformado(
  contornoRef: readonly (readonly [number, number])[] | undefined,
  fundoMod: ResultadoFundo,
  srcW: number,
  srcH: number,
  pw: number,
  ph: number,
): { contorno: ResultadoContorno; pts?: readonly (readonly [number, number])[] } {
  if (!contornoRef || contornoRef.length < 3) {
    return { contorno: { medido: false, motivo: 'contorno da referência não informado' } };
  }
  const pts = escalarPoligono(contornoRef, srcW, srcH, pw, ph);
  const mascRef = rasterizarContornoPoligono(pts, pw, ph);
  if (!mascRef) return { contorno: { medido: false, motivo: 'contorno da referência inválido' } };
  return { contorno: compararContornos(mascRef, fundoMod, pw, ph), pts };
}

export async function montarComparacaoImagem(opts: {
  readonly familia: Familia;
  readonly solidos?: readonly Solido[];
  readonly vista: VistaComparacao;
  readonly camera: CameraComparacao;
  readonly larguraPainel: number;
  readonly alturaPainel: number;
  readonly referenciaBytes?: Uint8Array;
  readonly contornoReferencia?: readonly (readonly [number, number])[];
  readonly medidas?: readonly ChatDiffMedida[];
  readonly materiais?: readonly Material[];
}): Promise<ResultadoImagemComparacao> {
  const pw = opts.larguraPainel;
  const ph = opts.alturaPainel;
  const solidos = opts.solidos ?? solidosDe(opts.familia).solidos;
  const temDom = typeof document !== 'undefined';

  if (temDom) {
    const { fotografar } = await import('./foto.ts');
    const camExplicita =
      opts.camera.olho && opts.camera.alvo
        ? { olho: [...opts.camera.olho] as [number, number, number], alvo: [...opts.camera.alvo] as [number, number, number], fov: opts.camera.fov }
        : undefined;
    const [urlModelo] = await fotografar(
      opts.familia,
      [{ azimute: opts.camera.azimute, elevacao: opts.camera.elevacao, fov: opts.camera.fov }],
      { largura: pw, altura: ph, materiais: opts.materiais ?? [], ...(camExplicita ? { cameraExplicita: camExplicita } : {}) },
    );
    const carregarImg = (src: string): Promise<HTMLImageElement> =>
      new Promise((ok, falha) => {
        const img = new Image();
        img.onload = () => ok(img);
        img.onerror = falha;
        img.src = src;
      });
    const imgMod = await carregarImg(urlModelo!);
    const cMod = document.createElement('canvas');
    cMod.width = pw; cMod.height = ph;
    const ctxMod = cMod.getContext('2d')!;
    ctxMod.drawImage(imgMod, 0, 0, pw, ph);
    const dataMod = new Uint8Array(ctxMod.getImageData(0, 0, pw, ph).data);
    const fundoMod = analisarFundoEContorno(dataMod, pw, ph, 42);

    let imgRef: HTMLImageElement | null = null;
    let srcW = pw; let srcH = ph;
    if (opts.referenciaBytes) {
      const b64 = btoa(String.fromCharCode(...opts.referenciaBytes));
      imgRef = await carregarImg(`data:image/png;base64,${b64}`);
      srcW = imgRef.naturalWidth || pw; srcH = imgRef.naturalHeight || ph;
    }
    const av = avaliarContornoInformado(opts.contornoReferencia, fundoMod, srcW, srcH, pw, ph);
    const paineis = imgRef ? (av.pts ? 3 : 2) : 1;
    const rodape = opts.medidas && opts.medidas.length > 0 ? 48 : 0;
    const totalW = paineis * pw;
    const totalH = ph + 28 + rodape;
    const out = document.createElement('canvas');
    out.width = totalW; out.height = totalH;
    const ctx = out.getContext('2d')!;
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, totalW, totalH);
    ctx.fillStyle = '#1f2328'; ctx.font = 'bold 14px sans-serif';
    const suf = opts.camera.posicaoAproximada ? ' [aprox.]' : '';
    ctx.fillText(`${opts.familia.nome} — ${opts.vista} (az ${opts.camera.azimute}°, el ${opts.camera.elevacao}°, fov ${opts.camera.fov}°)${suf}`, 10, 19);
    if (imgRef) {
      ctx.drawImage(imgRef, 0, 28, pw, ph);
      ctx.drawImage(imgMod, pw, 28, pw, ph);
      if (av.pts) {
        const over = desenharPoligonoContorno(dataMod, av.pts, pw, ph);
        const cOver = document.createElement('canvas');
        cOver.width = pw; cOver.height = ph;
        cOver.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(over), pw, ph), 0, 0);
        ctx.drawImage(cOver, pw * 2, 28, pw, ph);
      }
    } else {
      ctx.drawImage(imgMod, 0, 28, pw, ph);
    }
    if (rodape > 0 && opts.medidas) {
      ctx.fillStyle = '#333333'; ctx.font = '12px sans-serif';
      ctx.fillText(opts.medidas.map((m) => `${m.nome}: ${m.modeloMm}/${m.fichaMm}mm (${m.diferencaPct >= 0 ? '+' : ''}${m.diferencaPct}%)`).join('  |  '), 10, ph + 54);
    }
    const url = out.toDataURL('image/png');
    return { imagemBase64: url.slice(url.indexOf(',') + 1), width: totalW, height: totalH, contorno: av.contorno };
  }

  // Fallback CPU puro em Node (testes headless)
  const modBuf = projetarSilhuetaCpu(solidos, opts.camera, pw, ph);
  const fundoMod = analisarFundoEContorno(modBuf.data, pw, ph, 25);
  let refBuf: RgbaBuffer | null = null;
  let srcW = pw; let srcH = ph;
  if (opts.referenciaBytes) {
    const dec = await decodificarPngNode(opts.referenciaBytes);
    if (dec) { srcW = dec.width; srcH = dec.height; refBuf = redimensionarRgba(dec, pw, ph); }
  }
  const av = avaliarContornoInformado(opts.contornoReferencia, fundoMod, srcW, srcH, pw, ph);
  const paineis = refBuf ? (av.pts ? 3 : 2) : 1;
  const totalW = paineis * pw;
  const totalH = ph;
  const data = new Uint8Array(totalW * totalH * 4);
  data.fill(255);
  if (refBuf) {
    colarPainel(data, totalW, refBuf, 0, 0);
    colarPainel(data, totalW, modBuf, pw, 0);
    if (av.pts) {
      colarPainel(data, totalW, { width: pw, height: ph, data: desenharPoligonoContorno(modBuf.data, av.pts, pw, ph) }, pw * 2, 0);
    }
  } else {
    colarPainel(data, totalW, modBuf, 0, 0);
  }
  return { imagemBase64: await codificarPngNode({ width: totalW, height: totalH, data }), width: totalW, height: totalH, contorno: av.contorno };
}
