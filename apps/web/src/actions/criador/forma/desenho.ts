/** Desenha o traçado, os pontos marcados e linhas do modelo por cima da foto, para a IA conferir com os olhos. */

import type { Raster } from './imagem.ts';
import type { V2 } from './linear.ts';

export type Cor = [number, number, number];

export const CORES: readonly { nome: string; rgb: Cor }[] = [
  { nome: 'vermelho', rgb: [255, 30, 30] },
  { nome: 'verde', rgb: [0, 220, 60] },
  { nome: 'azul', rgb: [30, 110, 255] },
  { nome: 'magenta', rgb: [255, 0, 220] },
  { nome: 'ciano', rgb: [0, 225, 235] },
  { nome: 'amarelo', rgb: [255, 225, 0] },
  { nome: 'laranja', rgb: [255, 140, 0] },
  { nome: 'branco', rgb: [255, 255, 255] },
];

export interface Rotulo {
  texto: string;
  em: V2;
  cor: Cor;
}

export function copiar(r: Raster): Raster {
  return { largura: r.largura, altura: r.altura, rgb: new Uint8ClampedArray(r.rgb) };
}

function ponto(r: Raster, x: number, y: number, cor: Cor, raio: number): void {
  for (let dy = -Math.ceil(raio); dy <= raio; dy++) {
    for (let dx = -Math.ceil(raio); dx <= raio; dx++) {
      const px = Math.round(x) + dx;
      const py = Math.round(y) + dy;
      if (dx * dx + dy * dy > raio * raio || px < 0 || py < 0 || px >= r.largura || py >= r.altura) continue;
      r.rgb.set(cor, (py * r.largura + px) * 3);
    }
  }
}

export function linha(r: Raster, pontos: readonly (V2 | null)[], cor: Cor, espessura = 2, fechada = false): void {
  const p = fechada && pontos.length > 1 ? [...pontos, pontos[0]!] : pontos;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1];
    const b = p[i];
    if (!a || !b) continue;
    const n = Math.min(4000, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) * 2) || 1);
    for (let k = 0; k <= n; k++) ponto(r, a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, cor, espessura / 2);
  }
}

/** Anel: ponto marcado pela IA. */
export function anel(r: Raster, em: V2, cor: Cor, raio = 6): void {
  linha(r, Array.from({ length: 25 }, (_, i): V2 => [em[0] + raio * Math.cos((i * Math.PI) / 12), em[1] + raio * Math.sin((i * Math.PI) / 12)]), cor, 2);
}

export function cruz(r: Raster, em: V2, cor: Cor, raio = 6): void {
  linha(r, [[em[0] - raio, em[1] - raio], [em[0] + raio, em[1] + raio]], cor, 2);
  linha(r, [[em[0] - raio, em[1] + raio], [em[0] + raio, em[1] - raio]], cor, 2);
}

/** Grade de coordenadas, nos pixels da própria imagem, para quem marca saber onde está cada ponto. */
export function grade(r: Raster, rotulos: Rotulo[]): void {
  const bruto = r.largura / 10;
  const base = 10 ** Math.floor(Math.log10(bruto));
  const passo = [1, 2, 5, 10].map((k) => k * base).find((v) => v >= bruto)!;
  for (let x = passo; x < r.largura; x += passo) {
    linha(r, [[x, 0], [x, r.altura - 1]], [150, 150, 150], 1);
    rotulos.push({ texto: String(x), em: [x - 8, 20], cor: [255, 255, 255] });
  }
  for (let y = passo; y < r.altura; y += passo) {
    linha(r, [[0, y], [r.largura - 1, y]], [150, 150, 150], 1);
    rotulos.push({ texto: String(y), em: [0, y + 4], cor: [255, 255, 255] });
  }
}
