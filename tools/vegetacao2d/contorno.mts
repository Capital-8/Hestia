import type { Vec2 } from '@hestia/geom';
import type { Grade } from './vista.mts';

const VIZINHOS = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

/** Contornos externos das manchas da grade (em metros), do maior para o menor; manchas menores que `minima` m² saem. */
export function contornos(g: Grade, minima: number): Vec2[][] {
  const visto = new Uint8Array(g.w * g.h);
  const em = (x: number, y: number): boolean => x >= 0 && y >= 0 && x < g.w && y < g.h && g.dado[y * g.w + x] === 1;
  const achados: { area: number; pts: Vec2[] }[] = [];
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (!em(x, y) || visto[y * g.w + x]) continue;
      let area = 0;
      const pilha = [y * g.w + x];
      visto[y * g.w + x] = 1;
      while (pilha.length) {
        const i = pilha.pop()!;
        area++;
        for (const [dx, dy] of VIZINHOS) {
          const xx = (i % g.w) + dx;
          const yy = Math.floor(i / g.w) + dy;
          if (em(xx, yy) && !visto[yy * g.w + xx]) {
            visto[yy * g.w + xx] = 1;
            pilha.push(yy * g.w + xx);
          }
        }
      }
      if (area / (g.k * g.k) < minima) continue;
      // segue a borda a partir do primeiro pixel (o mais baixo e à esquerda)
      const pts: Vec2[] = [];
      let cx = x;
      let cy = y;
      let dir = 6;
      for (let guarda = 0; guarda < g.w * g.h; guarda++) {
        pts.push({ x: g.x0 + (cx + 0.5) / g.k, y: g.y0 + (cy + 0.5) / g.k });
        let achou = -1;
        for (let k = 0; k < 8; k++) {
          const d = (dir + 6 + k) % 8;
          if (em(cx + VIZINHOS[d]![0], cy + VIZINHOS[d]![1])) {
            achou = d;
            break;
          }
        }
        if (achou < 0) break;
        cx += VIZINHOS[achou]![0];
        cy += VIZINHOS[achou]![1];
        dir = achou;
        if (cx === x && cy === y) break;
      }
      achados.push({ area, pts });
    }
  }
  return achados.sort((a, b) => b.area - a.area).map((a) => a.pts);
}

/** Simplificação de Douglas-Peucker de uma polilinha aberta. */
export function simplificar(pts: readonly Vec2[], eps: number): Vec2[] {
  if (pts.length < 3) return [...pts];
  const a = pts[0]!;
  const b = pts[pts.length - 1]!;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy);
  let pior = 0;
  let onde = 0;
  for (let i = 1; i < pts.length - 1; i++) {
    const q = pts[i]!;
    const d = l < 1e-9 ? Math.hypot(q.x - a.x, q.y - a.y) : Math.abs(dx * (q.y - a.y) - dy * (q.x - a.x)) / l;
    if (d > pior) {
      pior = d;
      onde = i;
    }
  }
  if (pior <= eps) return [a, b];
  return [...simplificar(pts.slice(0, onde + 1), eps).slice(0, -1), ...simplificar(pts.slice(onde), eps)];
}

export function comprimento(pts: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) {
    const q = pts[(i + 1) % pts.length]!;
    s += Math.hypot(q.x - pts[i]!.x, q.y - pts[i]!.y);
  }
  return s;
}

/** `n` pontos igualmente espaçados ao longo do contorno fechado. */
export function reamostrar(pts: readonly Vec2[], n: number): Vec2[] {
  const total = comprimento(pts);
  const out: Vec2[] = [];
  let andado = 0;
  let alvo = 0;
  for (let i = 0; i < pts.length && out.length < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    while (out.length < n && alvo <= andado + l) {
      const t = l > 0 ? (alvo - andado) / l : 0;
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
      alvo += total / n;
    }
    andado += l;
  }
  return out;
}

/** Número estável em [0, 1) para a posição `i`: rodar de novo dá o mesmo desenho. */
export const sorte = (i: number): number => {
  const v = Math.sin((i + 1) * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

/** Arco entre `a` e `b` estufado para a esquerda de a→b por `flecha` (negativa: para a direita). */
export function arco(a: Vec2, b: Vec2, flecha: number, partes: number): Vec2[] {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const l = Math.hypot(dx, dy) || 1;
  return Array.from({ length: partes + 1 }, (_, i) => {
    const t = i / partes;
    const h = 4 * t * (1 - t) * flecha;
    return { x: a.x + dx * t - (dy / l) * h, y: a.y + dy * t + (dx / l) * h };
  });
}

/** Área com sinal (positiva no sentido anti-horário). */
export function areaAnel(pts: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) s += pts[j]!.x * pts[i]!.y - pts[i]!.x * pts[j]!.y;
  return s / 2;
}

/**
 * Contorno festonado, o traço de desenho de copa: o contorno real é dividido em gomos de comprimento próximo de `gomo`
 * e cada um vira um arco para fora. Devolve o anel (sem repetir o primeiro ponto).
 */
export function festonar(anel: readonly Vec2[], gomo: number, flecha: number, partes: number, semente: number): Vec2[] {
  const liso = areaAnel(anel) < 0 ? [...anel].reverse() : [...anel];
  const n = Math.max(6, Math.round(comprimento(liso) / gomo));
  const base = reamostrar(liso, n * 6);
  const cortes: number[] = [];
  for (let i = 0; i < n; i++) cortes.push((i * 6 + Math.round((sorte(semente + i) - 0.5) * 4) + base.length) % base.length);
  const out: Vec2[] = [];
  for (let i = 0; i < n; i++) {
    const a = base[cortes[i]!]!;
    const b = base[cortes[(i + 1) % n]!]!;
    const corda = Math.hypot(b.x - a.x, b.y - a.y);
    out.push(...arco(a, b, -corda * flecha * (0.7 + 0.6 * sorte(semente + 97 + i)), partes).slice(0, -1));
  }
  return out;
}

/** Tira os laços de um anel que se cruza: em cada cruzamento, sai a volta menor. */
export function semLacos(anel: readonly Vec2[]): Vec2[] {
  let pts = [...anel];
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 2; j < pts.length; j++) {
      if (i === 0 && j === pts.length - 1) continue;
      const a = pts[i]!;
      const b = pts[i + 1]!;
      const c = pts[j]!;
      const d = pts[(j + 1) % pts.length]!;
      const den = (b.x - a.x) * (d.y - c.y) - (b.y - a.y) * (d.x - c.x);
      if (den === 0) continue;
      const t = ((c.x - a.x) * (d.y - c.y) - (c.y - a.y) * (d.x - c.x)) / den;
      const u = ((c.x - a.x) * (b.y - a.y) - (c.y - a.y) * (b.x - a.x)) / den;
      if (t <= 0 || t >= 1 || u <= 0 || u >= 1) continue;
      const x = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
      pts = j - i <= pts.length - (j - i) ? [...pts.slice(0, i + 1), x, ...pts.slice(j + 1)] : [x, ...pts.slice(i + 1, j + 1)];
      i = -1;
      break;
    }
  }
  return pts;
}
