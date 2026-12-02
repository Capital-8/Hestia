// Primitivas geométricas puras (retângulos alinhados aos eixos e polígonos convexos).
import { TOL, PASSOS_ARCO } from './util.js';

export const retDoComodo = (c) => ({ x0: c.x, y0: c.y, x1: c.x + c.largura, y1: c.y + c.profundidade });

/** Comprimento da interseção de [a0,a1] com [b0,b1] (negativo se há folga). */
export const sobreposicaoIntervalo = (a0, a1, b0, b1) => Math.min(a1, b1) - Math.max(a0, b0);

/** Interseção com área positiva (acima da tolerância nos dois eixos). */
export function retSobrepoe(a, b, tol = TOL) {
  return sobreposicaoIntervalo(a.x0, a.x1, b.x0, b.x1) > tol && sobreposicaoIntervalo(a.y0, a.y1, b.y0, b.y1) > tol;
}

export function areaSobreposta(a, b) {
  const dx = sobreposicaoIntervalo(a.x0, a.x1, b.x0, b.x1);
  const dy = sobreposicaoIntervalo(a.y0, a.y1, b.y0, b.y1);
  return dx > 0 && dy > 0 ? dx * dy : 0;
}

export function distPontoRet(x, y, r) {
  const dx = Math.max(r.x0 - x, 0, x - r.x1);
  const dy = Math.max(r.y0 - y, 0, y - r.y1);
  return Math.hypot(dx, dy);
}

export const retContem = (externo, interno, tol = TOL) =>
  interno.x0 >= externo.x0 - tol && interno.x1 <= externo.x1 + tol &&
  interno.y0 >= externo.y0 - tol && interno.y1 <= externo.y1 + tol;

/** Dois retângulos se tocam por um trecho de parede (folga até `folgaMax`, trecho comum > 0). */
export function retContato(a, b, folgaMax, tol = TOL) {
  const gx = Math.max(a.x0, b.x0) - Math.min(a.x1, b.x1);
  const gy = Math.max(a.y0, b.y0) - Math.min(a.y1, b.y1);
  const ox = -gx;
  const oy = -gy;
  if (gx >= -tol && gx <= folgaMax + tol && oy > tol) return true;
  if (gy >= -tol && gy <= folgaMax + tol && ox > tol) return true;
  return false;
}

export const poligonoRet = (r) => [[r.x0, r.y0], [r.x1, r.y0], [r.x1, r.y1], [r.x0, r.y1]];

/** Quarto de disco: vértice `base`, de direção `d` até direção `n` (perpendiculares unitárias). */
export function setorCircular(base, d, n, raio, passos = PASSOS_ARCO) {
  const pts = [base];
  for (let i = 0; i <= passos; i += 1) {
    const ang = (Math.PI / 2) * (i / passos);
    const c = Math.cos(ang);
    const s = Math.sin(ang);
    pts.push([base[0] + raio * (c * d[0] + s * n[0]), base[1] + raio * (c * d[1] + s * n[1])]);
  }
  return pts;
}

function projetar(poly, ax, ay) {
  let mn = Infinity;
  let mx = -Infinity;
  for (const [x, y] of poly) {
    const p = x * ax + y * ay;
    if (p < mn) mn = p;
    if (p > mx) mx = p;
  }
  return [mn, mx];
}

/** Polígonos convexos se sobrepõem com área positiva (SAT; penetração > tol em todos os eixos). */
export function poligonosSobrepoem(P, Q, tol = TOL) {
  for (const poly of [P, Q]) {
    for (let i = 0; i < poly.length; i += 1) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      const ex = x2 - x1;
      const ey = y2 - y1;
      const len = Math.hypot(ex, ey);
      if (len < TOL) continue;
      const ax = -ey / len;
      const ay = ex / len;
      const [a0, a1] = projetar(P, ax, ay);
      const [b0, b1] = projetar(Q, ax, ay);
      if (Math.min(a1, b1) - Math.max(a0, b0) <= tol) return false;
    }
  }
  return true;
}
