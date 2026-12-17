import { triangulosDaMalha, type MalhaControle } from '@hestia/model';
import { useEffect, useRef, type ReactElement } from 'react';
import { useT } from '../../editor/i18n.ts';

/*
 * Prévia 3D da almofada inflada: desenha os triângulos da malha gerada num canvas pequeno, com projeção isométrica e
 * ordenação por profundidade. É só uma vista auxiliar do gerador; os controles continuam sendo os do kit.
 */

export interface FamiliaEstofadoPreviaProps {
  malha: MalhaControle;
  /** Largura, profundidade e altura em metros (escala real da malha normalizada). */
  dimensoes: [number, number, number];
}

const LARGURA = 320;
const ALTURA = 220;
const MARGEM = 16;

/** Cor do tema para o canvas (que não aceita `var(--...)`): lê o valor calculado do token, com reserva segura. */
function corDoToken(canvas: HTMLCanvasElement, nome: string, reserva: string): string {
  if (typeof window === 'undefined') return reserva;
  const v = getComputedStyle(canvas).getPropertyValue(nome).trim();
  return v || reserva;
}

function desenhar(canvas: HTMLCanvasElement, malha: MalhaControle, dimensoes: [number, number, number]): void {
  const ctx = canvas.getContext('2d');
  if (ctx === null) return;
  const dpr = typeof window === 'undefined' ? 1 : Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = LARGURA * dpr;
  canvas.height = ALTURA * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, LARGURA, ALTURA);

  const tri = triangulosDaMalha(malha, dimensoes);
  const n = tri.positions.length / 3;
  if (n === 0 || tri.indices.length === 0) return;

  // Projeção isométrica: gira em Z e inclina a câmera para ver o topo e as laterais.
  const az = (35 * Math.PI) / 180;
  const el = (28 * Math.PI) / 180;
  const ca = Math.cos(az), sa = Math.sin(az);
  const ce = Math.cos(el), se = Math.sin(el);
  const cx = dimensoes[0] / 2, cy = dimensoes[1] / 2, cz = dimensoes[2] / 2;
  const px = new Float64Array(n);
  const py = new Float64Array(n);
  const pd = new Float64Array(n);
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
  const largura = Math.max(maxX - minX, 1e-9);
  const altura = Math.max(maxY - minY, 1e-9);
  const escala = Math.min((LARGURA - 2 * MARGEM) / largura, (ALTURA - 2 * MARGEM) / altura);
  const ox = (LARGURA - largura * escala) / 2 - minX * escala;
  const oy = (ALTURA - altura * escala) / 2 - minY * escala;

  const luz = [0.35, 0.45, 0.82] as const;
  const corFace = corDoToken(canvas, '--accent', 'steelblue');
  const corLinha = corDoToken(canvas, '--line-strong', 'gray');
  const faces: Array<{ a: number; b: number; c: number; prof: number; brilho: number }> = [];
  for (let k = 0; k < tri.indices.length; k += 3) {
    const a = tri.indices[k]!, b = tri.indices[k + 1]!, c = tri.indices[k + 2]!;
    const nx = tri.normals[a * 3]! + tri.normals[b * 3]! + tri.normals[c * 3]!;
    const ny = tri.normals[a * 3 + 1]! + tri.normals[b * 3 + 1]! + tri.normals[c * 3 + 1]!;
    const nz = tri.normals[a * 3 + 2]! + tri.normals[b * 3 + 2]! + tri.normals[c * 3 + 2]!;
    const comp = Math.hypot(nx, ny, nz) || 1;
    const brilho = Math.max(0, (nx * luz[0] + ny * luz[1] + nz * luz[2]) / comp);
    faces.push({ a, b, c, prof: (pd[a]! + pd[b]! + pd[c]!) / 3, brilho });
  }
  faces.sort((f, g) => f.prof - g.prof);

  ctx.lineJoin = 'round';
  for (const f of faces) {
    ctx.globalAlpha = 0.28 + 0.62 * f.brilho;
    ctx.fillStyle = corFace;
    ctx.beginPath();
    ctx.moveTo(ox + px[f.a]! * escala, oy + py[f.a]! * escala);
    ctx.lineTo(ox + px[f.b]! * escala, oy + py[f.b]! * escala);
    ctx.lineTo(ox + px[f.c]! * escala, oy + py[f.c]! * escala);
    ctx.closePath();
    ctx.fill();
    ctx.globalAlpha = 0.22;
    ctx.strokeStyle = corLinha;
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

export function FamiliaEstofadoPrevia({ malha, dimensoes }: FamiliaEstofadoPreviaProps): ReactElement {
  const { t } = useT();
  const ref = useRef<HTMLCanvasElement | null>(null);
  const w = dimensoes[0], d = dimensoes[1], h = dimensoes[2];
  useEffect(() => {
    const canvas = ref.current;
    if (canvas !== null) desenhar(canvas, malha, [w, d, h]);
  }, [malha, w, d, h]);
  return <canvas ref={ref} className="fam-estofado-previa" width={LARGURA} height={ALTURA} role="img" aria-label={t('fam_est_previa')} />;
}
