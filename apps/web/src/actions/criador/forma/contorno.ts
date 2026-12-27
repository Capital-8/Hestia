/**
 * Traçado preso à borda: entre os pontos grosseiros que a IA marca, acha o caminho de menor custo sobre o gradiente,
 * dentro de uma faixa em volta deles. Não depende de separar o fundo.
 */

import type { Gradiente } from './imagem.ts';
import type { V2 } from './linear.ts';

export interface Tracado {
  pontos: V2[];
  /** Índice, em `pontos`, de cada ponto marcado. */
  marcas: number[];
  /** Fração do caminho que caiu sobre borda de verdade (0 a 1). */
  apoio: number;
}

export interface OpcoesTracado {
  /** Meia largura da faixa, em px. */
  faixa: number;
  fechado?: boolean;
  /** Liga os pontos sem procurar borda (linha que não se vê na foto). */
  livre?: boolean;
}

const BORDA_FRACA = 6;

/** Quanto o pixel parece borda atravessada por um caminho de direção (dx,dy). */
function forca(g: Gradiente, i: number, dx: number, dy: number): number {
  return Math.abs(g.gy[i]! * dx - g.gx[i]! * dy) / (Math.hypot(dx, dy) || 1);
}

function amostra(g: Gradiente, x: number, y: number, dx: number, dy: number): number {
  const xi = Math.round(x);
  const yi = Math.round(y);
  return xi < 0 || yi < 0 || xi >= g.largura || yi >= g.altura ? 0 : forca(g, yi * g.largura + xi, dx, dy);
}

/** Puxa o ponto marcado para a borda mais forte na direção normal à linha. */
function assentar(g: Gradiente, p: V2, dir: V2, alcance: number): V2 {
  const m = Math.hypot(...dir) || 1;
  const n: V2 = [-dir[1] / m, dir[0] / m];
  let melhor = BORDA_FRACA;
  let onde = p;
  for (let t = -alcance; t <= alcance; t++) {
    const x = p[0] + n[0] * t;
    const y = p[1] + n[1] * t;
    const v = amostra(g, x, y, dir[0], dir[1]) * (1 - 0.5 * (t / alcance) ** 2);
    if (v > melhor) {
      melhor = v;
      onde = [Math.round(x), Math.round(y)];
    }
  }
  return onde;
}

class Fila {
  private readonly itens: [number, number][] = [];
  push(custo: number, id: number): void {
    const a = this.itens;
    a.push([custo, id]);
    for (let i = a.length - 1; i > 0; ) {
      const p = (i - 1) >> 1;
      if (a[p]![0] <= a[i]![0]) break;
      [a[p], a[i]] = [a[i]!, a[p]!];
      i = p;
    }
  }
  pop(): [number, number] | undefined {
    const a = this.itens;
    const topo = a[0];
    const ultimo = a.pop();
    if (a.length && ultimo) {
      a[0] = ultimo;
      for (let i = 0; ; ) {
        let m = i;
        for (const f of [2 * i + 1, 2 * i + 2]) if (f < a.length && a[f]![0] < a[m]![0]) m = f;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return topo;
  }
}

function reta(a: V2, b: V2): V2[] {
  const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1])));
  return Array.from({ length: n + 1 }, (_, i) => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
}

function distancia(p: V2, a: V2, b: V2): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}

/** Caminho de menor custo de `a` até `b` dentro da faixa em torno da reta. */
function caminho(g: Gradiente, a: V2, b: V2, faixa: number): V2[] {
  const x0 = Math.max(0, Math.floor(Math.min(a[0], b[0]) - faixa));
  const y0 = Math.max(0, Math.floor(Math.min(a[1], b[1]) - faixa));
  const x1 = Math.min(g.largura - 1, Math.ceil(Math.max(a[0], b[0]) + faixa));
  const y1 = Math.min(g.altura - 1, Math.ceil(Math.max(a[1], b[1]) + faixa));
  const w = x1 - x0 + 1;
  const h = y1 - y0 + 1;
  const desvio = new Float32Array(w * h).fill(-1);
  const forcas: number[] = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = distancia([x + x0, y + y0], a, b);
      if (d > faixa) continue;
      desvio[y * w + x] = d / faixa;
      forcas.push(Math.hypot(g.gx[(y + y0) * g.largura + x + x0]!, g.gy[(y + y0) * g.largura + x + x0]!));
    }
  }
  // A régua do contraste é local: borda fraca numa região lisa também vale.
  forcas.sort((p, q) => p - q);
  const teto = Math.max(BORDA_FRACA * 3, forcas[Math.floor(forcas.length * 0.95)] ?? 0);
  const id = (p: V2): number => (Math.max(y0, Math.min(y1, Math.round(p[1]))) - y0) * w + Math.max(x0, Math.min(x1, Math.round(p[0]))) - x0;
  const inicio = id(a);
  const fim = id(b);
  const custo = new Float64Array(w * h).fill(Infinity);
  const veio = new Int32Array(w * h).fill(-1);
  const fila = new Fila();
  custo[inicio] = 0;
  fila.push(0, inicio);
  for (let item = fila.pop(); item; item = fila.pop()) {
    const [c, i] = item;
    if (i === fim) break;
    if (c > custo[i]!) continue;
    const x = i % w;
    const y = (i - x) / w;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx === 0 && dy === 0) || x + dx < 0 || y + dy < 0 || x + dx >= w || y + dy >= h) continue;
        const j = (y + dy) * w + x + dx;
        if (desvio[j]! < 0 && j !== fim) continue;
        const borda = Math.min(1, forca(g, (y + dy + y0) * g.largura + x + dx + x0, dx, dy) / teto);
        const novo = c + Math.hypot(dx, dy) * (0.04 + (1 - borda) ** 2 + 0.12 * Math.max(0, desvio[j]!) ** 2);
        if (novo < custo[j]!) {
          custo[j] = novo;
          veio[j] = i;
          fila.push(novo, j);
        }
      }
    }
  }
  const saida: V2[] = [];
  for (let i = fim; i >= 0; i = veio[i]!) saida.push([(i % w) + x0, Math.floor(i / w) + y0]);
  return saida.length > 1 ? saida.reverse() : reta(a, b);
}

/** Ajuste de fração de pixel: parábola do contraste na direção normal ao caminho. */
function refinar(g: Gradiente, pontos: V2[]): V2[] {
  return pontos.map((p, i) => {
    const a = pontos[Math.max(0, i - 3)]!;
    const b = pontos[Math.min(pontos.length - 1, i + 3)]!;
    const m = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const n: V2 = [-(b[1] - a[1]) / m, (b[0] - a[0]) / m];
    const em = (t: number): number => amostra(g, p[0] + n[0] * t, p[1] + n[1] * t, b[0] - a[0], b[1] - a[1]);
    const [m1, c, p1] = [em(-1), em(0), em(1)];
    const den = m1 - 2 * c + p1;
    const t = den < 0 ? Math.max(-1, Math.min(1, (m1 - p1) / (2 * den))) : 0;
    return [p[0] + n[0] * t, p[1] + n[1] * t];
  });
}

export function tracar(g: Gradiente, marcados: readonly V2[], opcoes: OpcoesTracado): Tracado {
  const n = marcados.length;
  const viz = (i: number): V2 => marcados[opcoes.fechado ? (i + n) % n : Math.max(0, Math.min(n - 1, i))]!;
  const base = marcados.map((p, i): V2 => {
    if (opcoes.livre) return p;
    const dir: V2 = [viz(i + 1)[0] - viz(i - 1)[0], viz(i + 1)[1] - viz(i - 1)[1]];
    return assentar(g, p, dir, opcoes.faixa * 0.75);
  });
  const pontos: V2[] = [];
  const marcas: number[] = [];
  const trechos = opcoes.fechado ? n : n - 1;
  for (let i = 0; i < trechos; i++) {
    const a = base[i]!;
    const b = base[(i + 1) % n]!;
    const trecho = opcoes.livre ? reta(a, b) : caminho(g, a, b, opcoes.faixa);
    marcas.push(pontos.length);
    pontos.push(...(i + 1 < trechos || opcoes.fechado ? trecho.slice(0, -1) : trecho));
  }
  if (!opcoes.fechado) marcas.push(pontos.length - 1);
  const finos = opcoes.livre ? pontos : refinar(g, pontos);
  const sobre = pontos.filter((p) => Math.hypot(g.gx[Math.round(p[1]) * g.largura + Math.round(p[0])] ?? 0, g.gy[Math.round(p[1]) * g.largura + Math.round(p[0])] ?? 0) > BORDA_FRACA * 1.5);
  return { pontos: finos, marcas, apoio: opcoes.livre ? 0 : sobre.length / Math.max(1, pontos.length) };
}
