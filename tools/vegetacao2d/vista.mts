import type { Planta3d, V3 } from './malha.mts';

/** Projeção sem perspectiva: `x` na horizontal do desenho, `y` para cima, `d` cresce para longe de quem olha. */
export interface Vista {
  topo: boolean;
  projetar: (q: V3) => { x: number; y: number; d: number };
}

export const TOPO: Vista = { topo: true, projetar: (q) => ({ x: q[0], y: q[1], d: -q[2] }) };

/** Vista lateral olhando na direção `az` (radianos, no plano). A mesma convenção do corte: a direita é (sen, −cos). */
export function lateral(az: number): Vista {
  const c = Math.cos(az);
  const s = Math.sin(az);
  return { topo: false, projetar: (q) => ({ x: q[0] * s - q[1] * c, y: q[2], d: q[0] * c + q[1] * s }) };
}

export interface Grade {
  w: number;
  h: number;
  x0: number;
  y0: number;
  /** pixels por metro */
  k: number;
  dado: Uint8Array;
}

export function gradeVazia(x0: number, y0: number, x1: number, y1: number, k: number): Grade {
  const w = Math.ceil((x1 - x0) * k) + 1;
  const h = Math.ceil((y1 - y0) * k) + 1;
  return { w, h, x0, y0, k, dado: new Uint8Array(w * h) };
}

interface Ponto {
  x: number;
  y: number;
  u: number;
  v: number;
}

/** Rasteriza os triângulos dados na grade, descartando o que a textura deixa transparente. */
export function rasterizar(p: Planta3d, v: Vista, g: Grade, tris: readonly number[], textura?: Planta3d['texturas']['folha']): void {
  const uv = p.g.uvs;
  const corte = p.sp.alphaCutoff * 255;
  for (let i = 0; i < tris.length; i += 3) {
    const [a, b, c] = [tris[i]!, tris[i + 1]!, tris[i + 2]!].map((j) => {
      const q = v.projetar(p.ponto(j));
      return { x: (q.x - g.x0) * g.k, y: (q.y - g.y0) * g.k, u: uv[j * 2]!, v: uv[j * 2 + 1]! };
    }) as [Ponto, Ponto, Ponto];
    const den = (b.y - c.y) * (a.x - c.x) + (c.x - b.x) * (a.y - c.y);
    if (Math.abs(den) < 1e-9) continue;
    const xa = Math.max(0, Math.floor(Math.min(a.x, b.x, c.x)));
    const xb = Math.min(g.w - 1, Math.ceil(Math.max(a.x, b.x, c.x)));
    const ya = Math.max(0, Math.floor(Math.min(a.y, b.y, c.y)));
    const yb = Math.min(g.h - 1, Math.ceil(Math.max(a.y, b.y, c.y)));
    for (let y = ya; y <= yb; y++) {
      for (let x = xa; x <= xb; x++) {
        const l1 = ((b.y - c.y) * (x + 0.5 - c.x) + (c.x - b.x) * (y + 0.5 - c.y)) / den;
        const l2 = ((c.y - a.y) * (x + 0.5 - c.x) + (a.x - c.x) * (y + 0.5 - c.y)) / den;
        const l3 = 1 - l1 - l2;
        if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
        if (textura) {
          const u = l1 * a.u + l2 * b.u + l3 * c.u;
          const w = l1 * a.v + l2 * b.v + l3 * c.v;
          const tx = Math.min(textura.w - 1, Math.floor((u - Math.floor(u)) * textura.w));
          const ty = Math.min(textura.h - 1, Math.floor((1 - (w - Math.floor(w))) * textura.h));
          if (textura.rgba[(ty * textura.w + tx) * 4 + 3]! < corte) continue;
        }
        g.dado[y * g.w + x] = 1;
      }
    }
  }
}

/** Dilatação (ou erosão, com `valor` 0) por um disco de raio `r` pixels. */
export function morfologia(g: Grade, r: number, valor: 0 | 1): Grade {
  const out = { ...g, dado: new Uint8Array(g.dado) };
  const meia: number[] = [];
  for (let dy = -r; dy <= r; dy++) meia.push(Math.floor(Math.sqrt(r * r - dy * dy)));
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      if (g.dado[y * g.w + x] !== valor) continue;
      // só a borda precisa espalhar
      const borda = x === 0 || y === 0 || x === g.w - 1 || y === g.h - 1 || g.dado[y * g.w + x - 1] !== valor || g.dado[y * g.w + x + 1] !== valor || g.dado[(y - 1) * g.w + x] !== valor || g.dado[(y + 1) * g.w + x] !== valor;
      if (!borda) continue;
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= g.h) continue;
        const m = meia[dy + r]!;
        out.dado.fill(valor, yy * g.w + Math.max(0, x - m), yy * g.w + Math.min(g.w - 1, x + m) + 1);
      }
    }
  }
  return out;
}

export const fechamento = (g: Grade, r: number): Grade => morfologia(morfologia(g, r, 1), r, 0);
