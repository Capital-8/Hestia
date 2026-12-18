import {
  APELIDOS_MATERIAL_CORPO,
  MAPA_ACABAMENTOS,
  materialDoAcabamento,
  materialDoCatalogoUnico,
  triangulosDaMalha,
  type MalhaControle,
} from '@hestia/model';
import { useEffect, useMemo, useRef, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';
import { COR_ESTOFADO_RESERVA } from './estofadoPreviaCores.ts';

/*
 * Prévia 3D da almofada inflada: rasteriza a malha gerada com normais suaves e z-buffer num canvas pequeno, com o
 * material do corpo e luz de três pontos. Sem arestas de triângulo desenhadas: vincos vêm das normais separadas.
 */

export interface FamiliaEstofadoPreviaProps {
  malha: MalhaControle;
  /** Largura, profundidade e altura em metros (escala real da malha normalizada). */
  dimensoes: [number, number, number];
  /** Material escolhido para o corpo (id do catálogo ou apelido); ausente = estofado neutro. */
  material?: string | undefined;
}

const LARGURA = 320;
const ALTURA = 240;
const SUPERSAMOSTRA = 2;
const MARGEM = 14;

type Rgb = [number, number, number];

/** Cor do material escolhido (hex do catálogo), com reserva de estofado neutro. */
export function corDoMaterialEstofado(material: string | undefined): string {
  const id = material?.trim() ?? '';
  const canonico = id === '' ? 'mat_estofado' : (APELIDOS_MATERIAL_CORPO[id] ?? id);
  const m = materialDoCatalogoUnico(canonico)
    ?? (MAPA_ACABAMENTOS[canonico] !== undefined ? materialDoAcabamento(MAPA_ACABAMENTOS[canonico]!) : undefined);
  return m?.color ?? COR_ESTOFADO_RESERVA;
}

function hexParaRgb(hex: string, reserva: Rgb): Rgb {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (m === null) return reserva;
  const n = Number.parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export interface ImagemPrevia {
  largura: number;
  altura: number;
  /** RGBA reto, linha a linha; fora da malha fica transparente. */
  pixels: Uint8ClampedArray;
  /** Quantos pixels da imagem foram cobertos pela superfície. */
  cobertura: number;
}

/**
 * Rasteriza a malha com z-buffer e normais interpoladas por pixel (Gouraud): a superfície fica lisa, sem facetas nem
 * linhas de triângulo, e cada vinco separa as normais. Função pura para os testes e para o canvas da prévia.
 */
export function rasterizarEstofado(
  malha: MalhaControle,
  dimensoes: [number, number, number],
  corHex: string,
  largura = LARGURA * SUPERSAMOSTRA,
  altura = ALTURA * SUPERSAMOSTRA,
): ImagemPrevia {
  const pixels = new Uint8ClampedArray(largura * altura * 4);
  const tri = triangulosDaMalha(malha, dimensoes);
  const n = tri.positions.length / 3;
  if (n === 0 || tri.indices.length === 0) return { largura, altura, pixels, cobertura: 0 };

  const base = hexParaRgb(corHex, [191, 183, 171]);
  const az = (35 * Math.PI) / 180;
  const el = (32 * Math.PI) / 180;
  const ca = Math.cos(az), sa = Math.sin(az);
  const ce = Math.cos(el), se = Math.sin(el);
  const cx = dimensoes[0] / 2, cy = dimensoes[1] / 2, cz = dimensoes[2] / 2;

  const px = new Float32Array(n);
  const py = new Float32Array(n);
  const pd = new Float32Array(n);
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) {
    const x = tri.positions[i * 3]! - cx;
    const y = tri.positions[i * 3 + 1]! - cy;
    const z = tri.positions[i * 3 + 2]! - cz;
    const x1 = x * ca - y * sa;
    const y1 = x * sa + y * ca;
    const sx = x1;
    const sy = -(z * ce + y1 * se);
    px[i] = sx;
    py[i] = sy;
    pd[i] = y1 * ce - z * se;
    if (sx < minX) minX = sx;
    if (sx > maxX) maxX = sx;
    if (sy < minY) minY = sy;
    if (sy > maxY) maxY = sy;
  }
  const larguraProj = Math.max(maxX - minX, 1e-9);
  const alturaProj = Math.max(maxY - minY, 1e-9);
  const margem = Math.min(MARGEM * SUPERSAMOSTRA, largura * 0.08, altura * 0.08);
  const escala = Math.min((largura - 2 * margem) / larguraProj, (altura - 2 * margem) / alturaProj);
  const ox = (largura - larguraProj * escala) / 2 - minX * escala;
  const oy = (altura - alturaProj * escala) / 2 - minY * escala;
  const sx = new Float32Array(n);
  const sy = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    sx[i] = ox + px[i]! * escala;
    sy[i] = oy + py[i]! * escala;
  }

  const normalizar = (x: number, y: number, z: number): Rgb => {
    const comp = Math.hypot(x, y, z) || 1;
    return [x / comp, y / comp, z / comp];
  };
  const luzChave = normalizar(-0.42, -0.52, 0.82);
  const luzPreenchimento = normalizar(0.62, 0.22, 0.34);
  // Vetor do ponto para a câmera, nas mesmas coordenadas do mundo da malha (x, y, z).
  const olho = normalizar(-ce * sa, -ce * ca, se);
  const meio = normalizar(luzChave[0] + olho[0], luzChave[1] + olho[1], luzChave[2] + olho[2]);

  const zbuf = new Float32Array(largura * altura);
  zbuf.fill(Infinity);
  const normais = tri.normals;
  let cobertura = 0;

  for (let k = 0; k < tri.indices.length; k += 3) {
    const a = tri.indices[k]!, b = tri.indices[k + 1]!, c = tri.indices[k + 2]!;
    const ax = sx[a]!, ay = sy[a]!;
    const bx = sx[b]!, by = sy[b]!;
    const cx2 = sx[c]!, cy2 = sy[c]!;
    const area = (bx - ax) * (cy2 - ay) - (cx2 - ax) * (by - ay);
    if (Math.abs(area) < 1e-9) continue;
    const minXi = Math.max(0, Math.floor(Math.min(ax, bx, cx2)));
    const maxXi = Math.min(largura - 1, Math.ceil(Math.max(ax, bx, cx2)));
    const minYi = Math.max(0, Math.floor(Math.min(ay, by, cy2)));
    const maxYi = Math.min(altura - 1, Math.ceil(Math.max(ay, by, cy2)));
    const invArea = 1 / area;
    const nax = normais[a * 3]!, nay = normais[a * 3 + 1]!, naz = normais[a * 3 + 2]!;
    const nbx = normais[b * 3]!, nby = normais[b * 3 + 1]!, nbz = normais[b * 3 + 2]!;
    const ncx = normais[c * 3]!, ncy = normais[c * 3 + 1]!, ncz = normais[c * 3 + 2]!;
    for (let y = minYi; y <= maxYi; y++) {
      const pyv = y + 0.5;
      for (let x = minXi; x <= maxXi; x++) {
        const pxv = x + 0.5;
        const w0 = ((bx - pxv) * (cy2 - pyv) - (cx2 - pxv) * (by - pyv)) * invArea;
        if (w0 < -1e-6) continue;
        const w1 = ((cx2 - pxv) * (ay - pyv) - (ax - pxv) * (cy2 - pyv)) * invArea;
        if (w1 < -1e-6) continue;
        const w2 = 1 - w0 - w1;
        if (w2 < -1e-6) continue;
        const prof = w0 * pd[a]! + w1 * pd[b]! + w2 * pd[c]!;
        const idx = y * largura + x;
        if (prof >= zbuf[idx]!) continue;
        zbuf[idx] = prof;
        let nx = w0 * nax + w1 * nbx + w2 * ncx;
        let ny = w0 * nay + w1 * nby + w2 * ncy;
        let nz = w0 * naz + w1 * nbz + w2 * ncz;
        const comp = Math.hypot(nx, ny, nz);
        if (comp > 1e-12) { nx /= comp; ny /= comp; nz /= comp; }
        const difChave = Math.max(0, nx * luzChave[0] + ny * luzChave[1] + nz * luzChave[2]);
        const difPreench = Math.max(0, nx * luzPreenchimento[0] + ny * luzPreenchimento[1] + nz * luzPreenchimento[2]);
        const especular = Math.pow(Math.max(0, nx * meio[0] + ny * meio[1] + nz * meio[2]), 28);
        const intensidade = 0.24 + 0.72 * difChave + 0.18 * difPreench;
        const o = idx * 4;
        pixels[o] = Math.min(255, base[0] * intensidade + 255 * 0.22 * especular);
        pixels[o + 1] = Math.min(255, base[1] * intensidade + 255 * 0.22 * especular);
        pixels[o + 2] = Math.min(255, base[2] * intensidade + 255 * 0.22 * especular);
        pixels[o + 3] = 255;
        cobertura++;
      }
    }
  }
  return { largura, altura, pixels, cobertura };
}

function desenhar(canvas: HTMLCanvasElement, malha: MalhaControle, dimensoes: [number, number, number], material: string | undefined): void {
  const ctx = canvas.getContext('2d');
  if (ctx === null) return;
  const largura = LARGURA * SUPERSAMOSTRA;
  const altura = ALTURA * SUPERSAMOSTRA;
  canvas.width = largura;
  canvas.height = altura;
  const img = rasterizarEstofado(malha, dimensoes, corDoMaterialEstofado(material), largura, altura);
  const saida = ctx.createImageData(img.largura, img.altura);
  saida.data.set(img.pixels);
  ctx.putImageData(saida, 0, 0);
}

export function FamiliaEstofadoPrevia({ malha, dimensoes, material }: FamiliaEstofadoPreviaProps): ReactElement {
  const { t } = useT();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const w = dimensoes[0], d = dimensoes[1], h = dimensoes[2];
  const medidas = useMemo(
    () => `${Math.round(w * 1000)} × ${Math.round(d * 1000)} × ${Math.round(h * 1000)} mm`,
    [w, d, h],
  );
  useEffect(() => {
    const canvas = ref.current;
    if (canvas !== null) desenhar(canvas, malha, [w, d, h], material);
  }, [malha, w, d, h, material]);
  return (
    <div className="fam-estofado-previa-wrap">
      <canvas ref={ref} className="fam-estofado-previa" width={LARGURA * SUPERSAMOSTRA} height={ALTURA * SUPERSAMOSTRA} role="img" aria-label={t('fam_est_previa')} />
      <div className="fam-estofado-dims">{medidas}</div>
    </div>
  );
}
