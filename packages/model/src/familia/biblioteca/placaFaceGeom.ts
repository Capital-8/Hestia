/*
 * Geometria plana das placas: primitivas de polígono, traço por quads (sem curvas),
 * caixa envolvente e ajuste uniforme numa região. Origem no canto inferior esquerdo.
 */
import type { FormaFace, PontoFace } from './placaFaceTipos.ts';

export interface CaixaFace {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export function poligono(pontos: PontoFace[], cor: string, furos?: PontoFace[][]): FormaFace {
  return furos && furos.length > 0 ? { pontos, furos, cor } : { pontos, cor };
}

export function retanguloPontos(x0: number, y0: number, x1: number, y1: number): PontoFace[] {
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

export function retangulo(x0: number, y0: number, x1: number, y1: number, cor: string): FormaFace {
  return poligono(retanguloPontos(x0, y0, x1, y1), cor);
}

export function circuloPontos(cx: number, cy: number, r: number, n = 24): PontoFace[] {
  const pts: PontoFace[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]);
  }
  return pts;
}

export function circulo(cx: number, cy: number, r: number, cor: string, n = 24): FormaFace {
  return poligono(circuloPontos(cx, cy, r, n), cor);
}

export function anel(cx: number, cy: number, rExterno: number, rInterno: number, cor: string, n = 36): FormaFace {
  return poligono(circuloPontos(cx, cy, rExterno, n), cor, [circuloPontos(cx, cy, rInterno, n)]);
}

export function arcoPontos(
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  grausInicio: number,
  grausFim: number,
  passos: number,
): PontoFace[] {
  const pts: PontoFace[] = [];
  for (let i = 0; i <= passos; i++) {
    const a = ((grausInicio + ((grausFim - grausInicio) * i) / passos) * Math.PI) / 180;
    pts.push([cx + rx * Math.cos(a), cy + ry * Math.sin(a)]);
  }
  return pts;
}

/** Traço de polilinha em quads de largura constante, com juntas octogonais (tudo em polígonos). */
export function traco(pontos: PontoFace[], largura: number, cor: string, juntas = true): FormaFace[] {
  const h = largura / 2;
  const formas: FormaFace[] = [];
  const fechado = pontos.length > 2 && pontos[0]?.[0] === pontos[pontos.length - 1]?.[0] && pontos[0]?.[1] === pontos[pontos.length - 1]?.[1];
  for (let i = 0; i + 1 < pontos.length; i++) {
    const a = pontos[i];
    const b = pontos[i + 1];
    if (!a || !b) continue;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy);
    if (len < 1e-9) continue;
    const nx = (-dy / len) * h;
    const ny = (dx / len) * h;
    formas.push(
      poligono(
        [
          [a[0] + nx, a[1] + ny],
          [b[0] + nx, b[1] + ny],
          [b[0] - nx, b[1] - ny],
          [a[0] - nx, a[1] - ny],
        ],
        cor,
      ),
    );
  }
  if (juntas) {
    for (let i = 0; i < pontos.length; i++) {
      const interno = i > 0 && i < pontos.length - 1;
      const primeiraDoFechado = fechado && i === 0;
      if (!interno && !primeiraDoFechado) continue;
      const p = pontos[i];
      if (!p) continue;
      formas.push(circulo(p[0], p[1], h, cor, 8));
    }
  }
  return formas;
}

export function retanguloOrientado(
  cx: number,
  cy: number,
  comprimento: number,
  largura: number,
  graus: number,
  cor: string,
): FormaFace {
  const a = (graus * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const hx = comprimento / 2;
  const hy = largura / 2;
  const base: PontoFace[] = [
    [-hx, -hy],
    [hx, -hy],
    [hx, hy],
    [-hx, hy],
  ];
  return poligono(
    base.map(([x, y]) => [cx + x * c - y * s, cy + x * s + y * c] as PontoFace),
    cor,
  );
}

export function mapearFormas(formas: FormaFace[], fn: (p: PontoFace) => PontoFace): FormaFace[] {
  return formas.map((f) => {
    const pontos = f.pontos.map((p) => fn([p[0], p[1]]));
    if (f.furos && f.furos.length > 0) {
      return { pontos, furos: f.furos.map((h) => h.map((p) => fn([p[0], p[1]]))), cor: f.cor };
    }
    return { pontos, cor: f.cor };
  });
}

export function caixaDasFormas(formas: FormaFace[]): CaixaFace | undefined {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const ver = (p: PontoFace): void => {
    if (p[0] < x0) x0 = p[0];
    if (p[0] > x1) x1 = p[0];
    if (p[1] < y0) y0 = p[1];
    if (p[1] > y1) y1 = p[1];
  };
  for (const f of formas) {
    for (const p of f.pontos) ver(p);
    if (f.furos) for (const h of f.furos) for (const p of h) ver(p);
  }
  if (!Number.isFinite(x0) || !Number.isFinite(y0) || !Number.isFinite(x1) || !Number.isFinite(y1)) return undefined;
  return { x0, y0, x1, y1 };
}

/** Ajusta as formas uniformemente dentro de `destino`, centralizadas, sem distorcer. */
export function ajustarFormas(formas: FormaFace[], destino: CaixaFace): FormaFace[] {
  const origem = caixaDasFormas(formas);
  if (!origem) return [];
  const origemW = origem.x1 - origem.x0;
  const origemH = origem.y1 - origem.y0;
  const destinoW = destino.x1 - destino.x0;
  const destinoH = destino.y1 - destino.y0;
  if (origemW <= 0 || origemH <= 0 || destinoW <= 0 || destinoH <= 0) return [];
  const escala = Math.min(destinoW / origemW, destinoH / origemH);
  const usadoW = origemW * escala;
  const usadoH = origemH * escala;
  const dx = destino.x0 + (destinoW - usadoW) / 2 - origem.x0 * escala;
  const dy = destino.y0 + (destinoH - usadoH) / 2 - origem.y0 * escala;
  return mapearFormas(formas, ([x, y]) => [x * escala + dx, y * escala + dy]);
}
