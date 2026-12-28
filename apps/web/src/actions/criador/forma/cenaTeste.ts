/** Só para testes: imagens desenhadas com forma conhecida, ruído e fundo poluído (determinísticos). */
import type { Raster } from './imagem.ts';
import type { V2 } from './linear.ts';

export function sorteio(semente = 7): () => number {
  let s = semente;
  return () => ((s = (s * 48271) % 2147483647) / 2147483647);
}

/** Linha de teto/capô: sobe, faz um patamar e desce; 800×600 px. */
export function curvaDeTeste(): V2[] {
  return Array.from({ length: 601 }, (_, i) => {
    const x = 100 + i;
    const t = i / 600;
    return [x, 380 - 170 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.6 - 20 * Math.sin(t * 9)];
  });
}

/** Objeto claro abaixo da curva; o fundo poluído tem retângulos de vários tons. */
export function cena(curva: readonly V2[], opcoes: { ruido: number; poluido: boolean }): Raster {
  const [w, h] = [800, 600];
  const rgb = new Uint8ClampedArray(w * h * 3);
  const r = sorteio();
  rgb.fill(70);
  if (opcoes.poluido) {
    for (let n = 0; n < 90; n++) {
      const [x, y, lx, ly] = [r() * w, r() * h, 10 + r() * 90, 10 + r() * 90];
      const cor = [40 + r() * 110, 40 + r() * 110, 40 + r() * 110];
      for (let j = Math.floor(y); j < Math.min(h, y + ly); j++) for (let i = Math.floor(x); i < Math.min(w, x + lx); i++) rgb.set(cor, (j * w + i) * 3);
    }
  }
  const x0 = curva[0]![0];
  for (let x = x0; x <= curva[curva.length - 1]![0]; x++) {
    const topo = curva[Math.round(x - x0)]![1];
    for (let y = Math.floor(topo); y < 450; y++) {
      // Borda suavizada: o pixel da fronteira mistura fundo e objeto na proporção coberta.
      const a = y === Math.floor(topo) ? 1 - (topo - y) : 1;
      for (let c = 0; c < 3; c++) rgb[(y * w + x) * 3 + c] = rgb[(y * w + x) * 3 + c]! * (1 - a) + [215, 220, 225][c]! * a;
    }
  }
  if (opcoes.ruido) for (let i = 0; i < rgb.length; i++) rgb[i] = rgb[i]! + (r() - 0.5) * 2 * opcoes.ruido;
  return { largura: w, altura: h, rgb };
}

/** Distância média de cada ponto traçado à curva real. */
export function desvioMedio(tracado: readonly V2[], real: readonly V2[]): number {
  return tracado.reduce((s, p) => s + Math.min(...real.map((q) => Math.hypot(p[0] - q[0], p[1] - q[1]))), 0) / tracado.length;
}
