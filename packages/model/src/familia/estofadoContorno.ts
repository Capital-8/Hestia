/*
 * Geometria do contorno da planta do estofado (retângulo de cantos arredondados ou círculo/elipse), em metros e
 * centrada na origem, a partir de coordenadas normalizadas (u, v) em [-1, 1]².
 */

export type ContornoEstofado = 'retangulo' | 'circulo';

/** Raio (distância do centro) até o contorno na direção unitária (c, s), com c, s ≥ 0. */
function raioDoContorno(c: number, s: number, a: number, b: number, contorno: ContornoEstofado, rc: number): number {
  if (contorno === 'circulo') return 1 / Math.hypot(c / a, s / b);
  if (s <= 0) return a / Math.max(c, 1e-300);
  if (c <= 0) return b / Math.max(s, 1e-300);
  // Retângulo de cantos arredondados: aresta reta direita, aresta reta de cima ou arco de canto.
  if (a * s <= (b - rc) * c) return a / c;
  if (b * c <= (a - rc) * s) return b / s;
  const cx = a - rc;
  const cy = b - rc;
  const proj = c * cx + s * cy;
  const disc = proj * proj - (cx * cx + cy * cy - rc * rc);
  return proj + Math.sqrt(Math.max(0, disc));
}

/** Ponto do círculo/elipse (radial a partir do centro), em metros e centrado na origem. */
function pontoCirculo(u: number, v: number, a: number, b: number): [number, number] {
  const m = Math.max(Math.abs(u), Math.abs(v));
  if (m <= 0) return [0, 0];
  const du = u / m;
  const dv = v / m;
  const r = Math.hypot(du, dv);
  if (r <= 0) return [0, 0];
  const c = Math.abs(du) / r;
  const s = Math.abs(dv) / r;
  const t = raioDoContorno(c, s, a, b, 'circulo', 0);
  const escala = (m * t) / r;
  return [du * escala, dv * escala];
}

const arco = (cx: number, cy: number, r: number, graus: number): [number, number] => {
  const rad = (graus * Math.PI) / 180;
  return [cx + r * Math.cos(rad), cy + r * Math.sin(rad)];
};

type LadoContorno = 'baixo' | 'direita' | 'topo' | 'esquerda';

/**
 * Curva de um lado do retângulo de cantos arredondados, de 0 a 1: no sentido anti-horário nos lados de baixo/direita e
 * de esquerda para a direita no topo (é o que a interpolação das quatro bordas espera). Para raio 0 vira a aresta reta.
 */
function curvaDoLado(t: number, lado: LadoContorno, a: number, b: number, rc: number): [number, number] {
  const horizontal = lado === 'baixo' || lado === 'topo';
  const semi = rc * (Math.PI / 4);
  const reta = Math.max(0, 2 * ((horizontal ? a : b) - rc));
  if (rc <= 0) {
    if (lado === 'baixo') return [-a + 2 * a * t, -b];
    if (lado === 'direita') return [a, -b + 2 * b * t];
    if (lado === 'topo') return [-a + 2 * a * t, b];
    return [-a, -b + 2 * b * t];
  }
  const total = 2 * semi + reta;
  let x = t * total;
  const frac = (v: number): number => (semi > 0 ? v / semi : 0);
  if (lado === 'baixo') {
    if (x <= semi) return arco(-(a - rc), -(b - rc), rc, 225 + 45 * frac(x));
    x -= semi;
    if (x <= reta) return [-(a - rc) + x, -b];
    x -= reta;
    return arco(a - rc, -(b - rc), rc, 270 + 45 * frac(x));
  }
  if (lado === 'direita') {
    if (x <= semi) return arco(a - rc, -(b - rc), rc, 315 + 45 * frac(x));
    x -= semi;
    if (x <= reta) return [a, -(b - rc) + x];
    x -= reta;
    return arco(a - rc, b - rc, rc, 45 * frac(x));
  }
  if (lado === 'topo') {
    if (x <= semi) return arco(-(a - rc), b - rc, rc, 135 - 45 * frac(x));
    x -= semi;
    if (x <= reta) return [-(a - rc) + x, b];
    x -= reta;
    return arco(a - rc, b - rc, rc, 90 - 45 * frac(x));
  }
  if (x <= semi) return arco(-(a - rc), -(b - rc), rc, 225 - 45 * frac(x));
  x -= semi;
  if (x <= reta) return [-a, -(b - rc) + x];
  x -= reta;
  return arco(-(a - rc), b - rc, rc, 180 - 45 * frac(x));
}

/** Ponto do retângulo de cantos arredondados: interpolação transfinita das quatro curvas de contorno. */
function pontoRetangulo(u: number, v: number, a: number, b: number, rc: number): [number, number] {
  if (rc <= 0) return [a * u, b * v];
  const su = (u + 1) / 2;
  const sv = (v + 1) / 2;
  const baixo = curvaDoLado(su, 'baixo', a, b, rc);
  const cima = curvaDoLado(su, 'topo', a, b, rc);
  const esq = curvaDoLado(sv, 'esquerda', a, b, rc);
  const dir = curvaDoLado(sv, 'direita', a, b, rc);
  const c00 = curvaDoLado(0, 'baixo', a, b, rc);
  const c10 = curvaDoLado(1, 'baixo', a, b, rc);
  const c01 = curvaDoLado(0, 'topo', a, b, rc);
  const c11 = curvaDoLado(1, 'topo', a, b, rc);
  const wb = (1 - v) / 2;
  const wt = (1 + v) / 2;
  const wl = (1 - u) / 2;
  const wr = (1 + u) / 2;
  const bil = (
    ((1 - u) * (1 - v) * c00[0] + (1 + u) * (1 - v) * c10[0] + (1 - u) * (1 + v) * c01[0] + (1 + u) * (1 + v) * c11[0]) / 4
  );
  const bilY = (
    ((1 - u) * (1 - v) * c00[1] + (1 + u) * (1 - v) * c10[1] + (1 - u) * (1 + v) * c01[1] + (1 + u) * (1 + v) * c11[1]) / 4
  );
  return [
    wb * baixo[0] + wt * cima[0] + wl * esq[0] + wr * dir[0] - bil,
    wb * baixo[1] + wt * cima[1] + wl * esq[1] + wr * dir[1] - bilY,
  ];
}

/** Ponto do contorno (em metros, centrado na origem) para um ponto normalizado da grade (u, v) em [-1, 1]². */
export function pontoDoContorno(
  u: number,
  v: number,
  a: number,
  b: number,
  contorno: ContornoEstofado,
  rc: number,
): [number, number] {
  return contorno === 'circulo' ? pontoCirculo(u, v, a, b) : pontoRetangulo(u, v, a, b, rc);
}
