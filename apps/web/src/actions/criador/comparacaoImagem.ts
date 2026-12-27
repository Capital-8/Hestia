/**
 * Montagem da imagem única lado a lado de `criador.comparar` (preservando proporção, sem esticar).
 * - Fotos grandes (5+ MB): base64 em blocos e `Blob` object URL com MIME real (`png`/`jpeg`/`webp`).
 * - Com câmera informada: sobreposição usa exatamente aquela câmera e proporção.
 * - Sem câmera: alinha caixa e escala uniforme antes de sobrepor e marca `[aprox.]`; se não alinhar, omite contorno/%.
 */

import type { ChatDiffMedida } from '@hestia/action-api';
import type { Familia, Material } from '@hestia/model';
import {
  alinharPoligonoACaixa,
  analisarFundoEContorno,
  calcularEncaixe,
  compararMascarasPixel,
  desenharPoligonoContorno,
  rasterizarContornoPoligono,
  transformarPoligono,
  type CaixaMascara,
  type EncaixeProporcional,
  type ResultadoContorno,
  type ResultadoFundo,
} from './contorno.ts';
import type { CameraComparacao, VistaComparacao } from './comparacao.ts';
import { solidosDe, uniao, type Solido } from './geometria.ts';
import { codificarPngNode, decodificarPngNode, type RgbaBuffer } from './pngCpu.ts';

export { bytesParaBase64, codificarPngNode, decodificarPngNode, type RgbaBuffer } from './pngCpu.ts';

export interface ResultadoImagemComparacao {
  readonly imagemBase64: string;
  readonly width: number;
  readonly height: number;
  readonly contorno: ResultadoContorno;
}

const caixaValida = (b: CaixaMascara | undefined): b is CaixaMascara =>
  Boolean(b && b.maxX - b.minX >= 4 && b.maxY - b.minY >= 4);

/** Projeta as caixas do modelo em CPU puro (fallback headless quando não há WebGL/DOM). */
export function projetarSilhuetaCpu(
  solidos: readonly Solido[],
  camera: CameraComparacao,
  width: number,
  height: number,
): RgbaBuffer {
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    data[i * 4] = 240; data[i * 4 + 1] = 239; data[i * 4 + 2] = 236; data[i * 4 + 3] = 255;
  }
  const caixa = uniao(solidos);
  if (!caixa) return { width, height, data };
  const cx = (caixa.min[0] + caixa.max[0]) / 2;
  const cy = (caixa.min[1] + caixa.max[1]) / 2;
  const cz = (caixa.min[2] + caixa.max[2]) / 2;
  const az = (camera.azimute * Math.PI) / 180;
  const el = (camera.elevacao * Math.PI) / 180;
  const dirX = Math.sin(az) * Math.cos(el), dirY = -Math.cos(az) * Math.cos(el), dirZ = Math.sin(el);
  const rX = Math.cos(az), rY = Math.sin(az);
  const uX = -Math.sin(az) * Math.sin(el), uY = Math.cos(az) * Math.sin(el), uZ = Math.cos(el);
  const raio = Math.max(100, Math.hypot(caixa.max[0] - caixa.min[0], caixa.max[1] - caixa.min[1], caixa.max[2] - caixa.min[2]) / 2);
  let maxProjX = 1; let maxProjY = 1;
  for (let c = 0; c < 8; c++) {
    const dx = (c & 1 ? caixa.max[0] : caixa.min[0]) - cx;
    const dy = (c & 2 ? caixa.max[1] : caixa.min[1]) - cy;
    const dz = (c & 4 ? caixa.max[2] : caixa.min[2]) - cz;
    maxProjX = Math.max(maxProjX, Math.abs(dx * rX + dy * rY));
    maxProjY = Math.max(maxProjY, Math.abs(dx * uX + dy * uY + dz * uZ));
  }
  const escala = Math.min((width * 0.42) / maxProjX, (height * 0.42) / maxProjY);

  const pintar = (px: number, py: number, lum: number): void => {
    const ix = Math.round(px); const iy = Math.round(py);
    if (ix < 0 || ix >= width || iy < 0 || iy >= height) return;
    const i = (iy * width + ix) * 4;
    const v = Math.max(55, Math.min(200, Math.round(lum)));
    data[i] = v; data[i + 1] = Math.round(v * 0.98); data[i + 2] = Math.round(v * 0.96); data[i + 3] = 255;
  };
  for (const s of solidos) {
    const bminX = s.min[0], bminY = s.min[1], bminZ = s.min[2];
    const bmaxX = s.max[0], bmaxY = s.max[1], bmaxZ = s.max[2];
    const maiorPx = Math.max(bmaxX - bminX, bmaxY - bminY, bmaxZ - bminZ) * escala;
    const passos = Math.max(16, Math.min(120, Math.ceil(maiorPx * 1.4)));
    for (let a = 0; a <= passos; a++) {
      for (let b = 0; b <= passos; b++) {
        const ta = a / passos; const tb = b / passos;
        const pts: [number, number, number, number][] = [
          [bminX + (bmaxX - bminX) * ta, bminY + (bmaxY - bminY) * tb, bmaxZ, 175],
          [bminX + (bmaxX - bminX) * ta, bminY, bminZ + (bmaxZ - bminZ) * tb, 145],
          [bmaxX, bminY + (bmaxY - bminY) * ta, bminZ + (bmaxZ - bminZ) * tb, 130],
          [bminX, bminY + (bmaxY - bminY) * ta, bminZ + (bmaxZ - bminZ) * tb, 125],
          [bminX + (bmaxX - bminX) * ta, bmaxY, bminZ + (bmaxZ - bminZ) * tb, 120],
        ];
        for (const [wx, wy, wz, baseLum] of pts) {
          const dx = wx - cx; const dy = wy - cy; const dz = wz - cz;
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

/** Encaixa `src` em `dstW × dstH` preservando proporção (sem distorcer círculos). */
function redimensionarComProporcao(src: RgbaBuffer, dstW: number, dstH: number, enc: EncaixeProporcional): RgbaBuffer {
  const data = new Uint8Array(dstW * dstH * 4);
  for (let i = 0; i < dstW * dstH; i++) {
    data[i * 4] = 248; data[i * 4 + 1] = 249; data[i * 4 + 2] = 250; data[i * 4 + 3] = 255;
  }
  for (let y = 0; y < enc.drawH; y++) {
    const sy = Math.min(src.height - 1, Math.floor((y * src.height) / enc.drawH));
    for (let x = 0; x < enc.drawW; x++) {
      const sx = Math.min(src.width - 1, Math.floor((x * src.width) / enc.drawW));
      const si = (sy * src.width + sx) * 4;
      const dx = enc.offX + x; const dy = enc.offY + y;
      if (dx < 0 || dx >= dstW || dy < 0 || dy >= dstH) continue;
      const di = (dy * dstW + dx) * 4;
      data[di] = src.data[si]!; data[di + 1] = src.data[si + 1]!;
      data[di + 2] = src.data[si + 2]!; data[di + 3] = src.data[si + 3]!;
    }
  }
  return { width: dstW, height: dstH, data };
}

function colarPainel(dst: Uint8Array, dstW: number, src: RgbaBuffer, offX: number, offY: number): void {
  for (let y = 0; y < src.height; y++) {
    const si = y * src.width * 4;
    const di = ((offY + y) * dstW + offX) * 4;
    dst.set(src.data.subarray(si, si + src.width * 4), di);
  }
}

function expandirFundoAoPainel(
  fundo: ResultadoFundo,
  srcW: number,
  srcH: number,
  pw: number,
  ph: number,
  enc: EncaixeProporcional,
): ResultadoFundo {
  if (!fundo.fundoSeparavel || !fundo.mascara || !fundo.caixa) return fundo;
  const mascara = new Uint8Array(pw * ph);
  for (let y = 0; y < srcH; y++) {
    const dy = enc.offY + y;
    if (dy < 0 || dy >= ph) continue;
    for (let x = 0; x < srcW; x++) {
      const dx = enc.offX + x;
      if (dx < 0 || dx >= pw) continue;
      if (fundo.mascara[y * srcW + x]) mascara[dy * pw + dx] = 1;
    }
  }
  return {
    ...fundo,
    mascara,
    caixa: {
      minX: fundo.caixa.minX + enc.offX,
      minY: fundo.caixa.minY + enc.offY,
      maxX: fundo.caixa.maxX + enc.offX,
      maxY: fundo.caixa.maxY + enc.offY,
    },
  };
}

function avaliarContornoComAlinhamento(
  contornoRef: readonly (readonly [number, number])[] | undefined,
  fundoMod: ResultadoFundo,
  enc: EncaixeProporcional,
  pw: number,
  ph: number,
  explicita: boolean,
): { contorno: ResultadoContorno; pts?: readonly (readonly [number, number])[] } {
  if (!contornoRef || contornoRef.length < 3) {
    return { contorno: { medido: false, motivo: 'contorno da referência não informado' } };
  }
  const ptsPainel = transformarPoligono(contornoRef, enc.offX, enc.offY, enc.scale);
  const mascRef = rasterizarContornoPoligono(ptsPainel, pw, ph);
  if (!mascRef || !mascRef.mascara || !caixaValida(mascRef.caixa)) {
    return { contorno: { medido: false, motivo: 'não foi possível alinhar a silhueta do modelo ao contorno da referência' } };
  }
  if (!fundoMod.fundoSeparavel || !fundoMod.mascara || !caixaValida(fundoMod.caixa)) {
    return { contorno: { medido: false, motivo: 'não foi possível alinhar a silhueta do modelo ao contorno da referência' } };
  }
  if (explicita) {
    return { contorno: compararMascarasPixel(mascRef.mascara, fundoMod.mascara), pts: ptsPainel };
  }
  const alinhados = alinharPoligonoACaixa(ptsPainel, mascRef.caixa, fundoMod.caixa);
  const mascAlinhada = rasterizarContornoPoligono(alinhados, pw, ph);
  if (!mascAlinhada || !mascAlinhada.mascara) {
    return { contorno: { medido: false, motivo: 'não foi possível alinhar a silhueta do modelo ao contorno da referência' } };
  }
  return { contorno: compararMascarasPixel(mascAlinhada.mascara, fundoMod.mascara), pts: alinhados };
}

function rasterRgbParaRgba(r: { largura: number; altura: number; rgb: Uint8ClampedArray }): RgbaBuffer {
  const data = new Uint8Array(r.largura * r.altura * 4);
  for (let i = 0; i < r.largura * r.altura; i++) {
    data[i * 4] = r.rgb[i * 3]!;
    data[i * 4 + 1] = r.rgb[i * 3 + 1]!;
    data[i * 4 + 2] = r.rgb[i * 3 + 2]!;
    data[i * 4 + 3] = 255;
  }
  return { width: r.largura, height: r.altura, data };
}

export async function montarComparacaoImagem(opts: {
  readonly familia: Familia;
  readonly solidos?: readonly Solido[];
  readonly vista: VistaComparacao;
  readonly camera: CameraComparacao;
  readonly larguraPainel: number;
  readonly alturaPainel: number;
  readonly referenciaBytes?: Uint8Array;
  readonly referenciaMime?: 'image/png' | 'image/jpeg' | 'image/webp';
  readonly referenciaRaster?: { largura: number; altura: number; rgb: Uint8ClampedArray };
  readonly contornoReferencia?: readonly (readonly [number, number])[];
  readonly omitirMedicaoContorno?: boolean;
  readonly medidas?: readonly ChatDiffMedida[];
  readonly materiais?: readonly Material[];
}): Promise<ResultadoImagemComparacao> {
  const pw = opts.larguraPainel;
  const ph = opts.alturaPainel;
  const solidos = opts.solidos ?? solidosDe(opts.familia).solidos;
  const temDom = typeof document !== 'undefined';
  const cameraExplicita = opts.camera.posicaoAproximada === false;
  const mimeRef = opts.referenciaMime ?? 'image/png';

  if (temDom) {
    const carregarImg = (src: string): Promise<HTMLImageElement> =>
      new Promise((ok, falha) => {
        const img = new Image();
        img.onload = () => ok(img);
        img.onerror = falha;
        img.src = src;
      });
    let imgRef: HTMLImageElement | null = null;
    let blobUrl: string | null = null;
    let enc: EncaixeProporcional = { scale: 1, drawW: pw, drawH: ph, offX: 0, offY: 0 };
    try {
      if (opts.referenciaRaster) {
        const rr = opts.referenciaRaster;
        const cRef = document.createElement('canvas');
        cRef.width = rr.largura;
        cRef.height = rr.altura;
        const buf = rasterRgbParaRgba(rr);
        cRef.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(buf.data), rr.largura, rr.altura), 0, 0);
        imgRef = await carregarImg(cRef.toDataURL('image/png'));
        enc = calcularEncaixe(rr.largura, rr.altura, pw, ph, 8);
      } else if (opts.referenciaBytes) {
        const copiado = new Uint8Array(opts.referenciaBytes);
        blobUrl = URL.createObjectURL(new Blob([copiado], { type: mimeRef }));
        imgRef = await carregarImg(blobUrl);
        enc = calcularEncaixe(imgRef.naturalWidth || pw, imgRef.naturalHeight || ph, pw, ph, 8);
      }
      const encMod = imgRef ? enc : calcularEncaixe(pw, ph, pw, ph, 8);
      const modW = Math.max(60, encMod.drawW);
      const modH = Math.max(60, encMod.drawH);
      const { fotografar } = await import('./foto.ts');
      const camFoto =
        opts.camera.olho && opts.camera.alvo
          ? { olho: [...opts.camera.olho] as [number, number, number], alvo: [...opts.camera.alvo] as [number, number, number], fov: opts.camera.fov }
          : undefined;
      const [urlModelo] = await fotografar(
        opts.familia,
        [{ azimute: opts.camera.azimute, elevacao: opts.camera.elevacao, fov: opts.camera.fov }],
        { largura: modW, altura: modH, materiais: opts.materiais ?? [], ...(camFoto ? { cameraExplicita: camFoto } : {}) },
      );
      const imgMod = await carregarImg(urlModelo!);
      const cMod = document.createElement('canvas');
      cMod.width = pw; cMod.height = ph;
      const ctxMod = cMod.getContext('2d')!;
      ctxMod.fillStyle = '#f8f9fa'; ctxMod.fillRect(0, 0, pw, ph);
      ctxMod.drawImage(imgMod, encMod.offX, encMod.offY, modW, modH);
      const dataMod = new Uint8Array(ctxMod.getImageData(0, 0, pw, ph).data);
      const cModBruto = document.createElement('canvas');
      cModBruto.width = modW; cModBruto.height = modH;
      const ctxModBruto = cModBruto.getContext('2d')!;
      ctxModBruto.drawImage(imgMod, 0, 0, modW, modH);
      const fundoBruto = analisarFundoEContorno(new Uint8Array(ctxModBruto.getImageData(0, 0, modW, modH).data), modW, modH, 42);
      const fundoMod = expandirFundoAoPainel(fundoBruto, modW, modH, pw, ph, encMod);
      const av = opts.omitirMedicaoContorno
        ? {
            contorno: { medido: true } as ResultadoContorno,
            ...(opts.contornoReferencia && opts.contornoReferencia.length >= 3
              ? { pts: transformarPoligono(opts.contornoReferencia, enc.offX, enc.offY, enc.scale) }
              : {}),
          }
        : avaliarContornoComAlinhamento(opts.contornoReferencia, fundoMod, enc, pw, ph, cameraExplicita);
      const paineis = imgRef ? (av.pts ? 3 : 2) : 1;
      const rodape = opts.medidas && opts.medidas.length > 0 ? 48 : 0;
      const totalW = paineis * pw;
      const totalH = ph + 28 + rodape;
      const out = document.createElement('canvas');
      out.width = totalW; out.height = totalH;
      const ctx = out.getContext('2d')!;
      ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, totalW, totalH);
      ctx.fillStyle = '#1f2328'; ctx.font = 'bold 14px sans-serif';
      const suf = cameraExplicita ? '' : ' [aprox.]';
      ctx.fillText(`${opts.familia.nome} — ${opts.vista} (az ${opts.camera.azimute}°, el ${opts.camera.elevacao}°, fov ${opts.camera.fov}°)${suf}`, 10, 19);
      if (imgRef) {
        ctx.fillStyle = '#f8f9fa'; ctx.fillRect(0, 28, pw, ph);
        ctx.drawImage(imgRef, enc.offX, 28 + enc.offY, enc.drawW, enc.drawH);
        ctx.drawImage(cMod, pw, 28, pw, ph);
        if (av.pts) {
          const over = desenharPoligonoContorno(dataMod, av.pts, pw, ph);
          const cOver = document.createElement('canvas');
          cOver.width = pw; cOver.height = ph;
          cOver.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(over), pw, ph), 0, 0);
          ctx.drawImage(cOver, pw * 2, 28, pw, ph);
        }
      } else {
        ctx.drawImage(cMod, 0, 28, pw, ph);
      }
      if (rodape > 0 && opts.medidas) {
        ctx.fillStyle = '#333333'; ctx.font = '12px sans-serif';
        ctx.fillText(opts.medidas.map((m) => `${m.nome}: ${m.modeloMm}/${m.fichaMm}mm (${m.diferencaPct >= 0 ? '+' : ''}${m.diferencaPct}%)`).join('  |  '), 10, ph + 54);
      }
      const url = out.toDataURL('image/png');
      return { imagemBase64: url.slice(url.indexOf(',') + 1), width: totalW, height: totalH, contorno: av.contorno };
    } finally {
      if (blobUrl) URL.revokeObjectURL(blobUrl);
    }
  }

  // Fallback CPU puro em Node (testes headless)
  let refBuf: RgbaBuffer | null = null;
  let enc: EncaixeProporcional = { scale: 1, drawW: pw, drawH: ph, offX: 0, offY: 0 };
  if (opts.referenciaRaster) {
    const dec = rasterRgbParaRgba(opts.referenciaRaster);
    enc = calcularEncaixe(dec.width, dec.height, pw, ph, 8);
    refBuf = redimensionarComProporcao(dec, pw, ph, enc);
  } else if (opts.referenciaBytes && mimeRef === 'image/png') {
    const dec = await decodificarPngNode(opts.referenciaBytes);
    if (dec) {
      enc = calcularEncaixe(dec.width, dec.height, pw, ph, 8);
      refBuf = redimensionarComProporcao(dec, pw, ph, enc);
    }
  }
  const temRef = Boolean(opts.referenciaRaster || opts.referenciaBytes);
  const encModCpu = refBuf ? enc : calcularEncaixe(pw, ph, pw, ph, 8);
  const modW = Math.max(60, encModCpu.drawW);
  const modH = Math.max(60, encModCpu.drawH);
  const modBruto = projetarSilhuetaCpu(solidos, opts.camera, modW, modH);
  const modBuf = redimensionarComProporcao(modBruto, pw, ph, { ...encModCpu, drawW: modW, drawH: modH });
  const av = opts.omitirMedicaoContorno
    ? {
        contorno: { medido: true } as ResultadoContorno,
        ...(opts.contornoReferencia && opts.contornoReferencia.length >= 3
          ? { pts: transformarPoligono(opts.contornoReferencia, enc.offX, enc.offY, enc.scale) }
          : {}),
      }
    : avaliarContornoComAlinhamento(
        opts.contornoReferencia,
        expandirFundoAoPainel(
          analisarFundoEContorno(modBruto.data, modW, modH, 25),
          modW,
          modH,
          pw,
          ph,
          { ...encModCpu, drawW: modW, drawH: modH },
        ),
        enc,
        pw,
        ph,
        cameraExplicita,
      );
  const paineis = temRef ? (av.pts ? 3 : 2) : 1;
  const totalW = paineis * pw;
  const totalH = ph;
  const data = new Uint8Array(totalW * totalH * 4);
  for (let i = 0; i < totalW * totalH; i++) {
    data[i * 4] = 248; data[i * 4 + 1] = 249; data[i * 4 + 2] = 250; data[i * 4 + 3] = 255;
  }
  if (temRef) {
    if (refBuf) colarPainel(data, totalW, refBuf, 0, 0);
    colarPainel(data, totalW, modBuf, pw, 0);
    if (av.pts) {
      colarPainel(data, totalW, { width: pw, height: ph, data: desenharPoligonoContorno(modBuf.data, av.pts, pw, ph) }, pw * 2, 0);
    }
  } else {
    colarPainel(data, totalW, modBuf, 0, 0);
  }
  return { imagemBase64: await codificarPngNode({ width: totalW, height: totalH, data }), width: totalW, height: totalH, contorno: av.contorno };
}
