import type { Vec2 } from '@hestia/geom';

/*
 * Eletrodutos paralelos quase encostados viram uma mancha na folha. Só no desenho, cada um ganha a sua faixa, com folga
 * constante em mm de papel; o modelo não muda.
 */

/** Distância (mm de papel) entre os eixos de dois eletrodutos paralelos: o traço e mais um respiro. */
export const PASSO_PARALELOS_MM = 1.2;
/** Abaixo disto (m) dois trechos são a mesma linha em planta (um sobre o outro). */
const MESMA_LINHA_M = 0.004;
const TOQUE_M = 0.02;

type Eixo = 'x' | 'y';
/** Trecho reto: `v` é a coordenada constante (eixo `eixo`), de `u0` a `u1` no outro. */
interface Reta { eixo: Eixo; v: number; u0: number; u1: number; novo: number; linha: number; trecho: number }

function retasDe(linhas: readonly (readonly Vec2[])[]): Reta[] {
  const out: Reta[] = [];
  for (const [linha, pts] of linhas.entries()) {
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i]!, pts[i + 1]!];
      const [dx, dy] = [Math.abs(b.x - a.x), Math.abs(b.y - a.y)];
      if (Math.min(dx, dy) > MESMA_LINHA_M || Math.max(dx, dy) < TOQUE_M) continue;
      const eixo: Eixo = dx >= dy ? 'y' : 'x';
      const u = eixo === 'y' ? 'x' : 'y';
      const v = (a[eixo] + b[eixo]) / 2;
      out.push({ eixo, v, novo: v, u0: Math.min(a[u], b[u]), u1: Math.max(a[u], b[u]), linha, trecho: i });
    }
  }
  return out;
}

const juntas = (a: Reta, b: Reta, passo: number): boolean => {
  if (a.eixo !== b.eixo) return false;
  const dv = Math.abs(a.v - b.v);
  const comum = Math.min(a.u1, b.u1) - Math.max(a.u0, b.u0);
  return dv < MESMA_LINHA_M ? comum > -TOQUE_M : dv < passo - 1e-6 && comum > TOQUE_M;
};

/** Reparte as faixas de um grupo: mantém a ordem e o centro, e nunca aproxima quem já está afastado. */
function repartir(grupo: Reta[], passo: number): void {
  const niveis: number[] = [];
  for (const v of grupo.map((r) => r.v).sort((a, b) => a - b)) if (niveis.length === 0 || v - niveis[niveis.length - 1]! >= MESMA_LINHA_M) niveis.push(v);
  if (niveis.length < 2) return;
  const novos: number[] = [];
  for (const v of niveis) novos.push(novos.length === 0 ? v : Math.max(v, novos[novos.length - 1]! + passo));
  const volta = novos.reduce((s, v, i) => s + v - niveis[i]!, 0) / niveis.length;
  for (const r of grupo) {
    let i = niveis.length - 1;
    while (i > 0 && niveis[i]! > r.v + 1e-9) i--;
    r.novo = novos[i]! - volta;
  }
}

/**
 * Calcula as faixas. Devolve as linhas já nelas e como mover um ponto de fora (âncora de chamada) junto. Cada ponta segue o
 * trecho reto da própria linha; a derivação, que não tem trecho naquela direção, segue o tronco em que encosta.
 */
export function faixasDosParalelos(linhas: readonly (readonly Vec2[])[], passo: number): { linhas: Vec2[][]; mover: (p: Vec2) => Vec2 } {
  const retas = retasDe(linhas);
  const pai = retas.map((_, i) => i);
  const raiz = (i: number): number => (pai[i] === i ? i : (pai[i] = raiz(pai[i]!)));
  const ordem = retas.map((_, i) => i).sort((i, j) => retas[i]!.v - retas[j]!.v);
  for (let i = 0; i < ordem.length; i++) {
    const a = retas[ordem[i]!]!;
    for (let j = i + 1; j < ordem.length && retas[ordem[j]!]!.v - a.v < passo; j++) {
      if (juntas(a, retas[ordem[j]!]!, passo)) pai[raiz(ordem[i]!)] = raiz(ordem[j]!);
    }
  }
  const grupos = new Map<number, Reta[]>();
  retas.forEach((r, i) => grupos.set(raiz(i), [...(grupos.get(raiz(i)) ?? []), r]));
  for (const g of grupos.values()) repartir(g, passo);
  const movidas = retas.filter((r) => Math.abs(r.novo - r.v) > 1e-6).sort((a, b) => b.u1 - b.u0 - (a.u1 - a.u0));
  const proprias = new Map(retas.map((r) => [`${r.linha}|${r.trecho}|${r.eixo}`, r]));
  const doTronco = (p: Vec2, eixo: Eixo): number | undefined => {
    const u = eixo === 'y' ? 'x' : 'y';
    return movidas.find((m) => m.eixo === eixo && Math.abs(p[eixo] - m.v) < MESMA_LINHA_M && p[u] >= m.u0 - TOQUE_M && p[u] <= m.u1 + TOQUE_M)?.novo;
  };
  const mover = (p: Vec2): Vec2 => ({ x: doTronco(p, 'x') ?? p.x, y: doTronco(p, 'y') ?? p.y });
  const novas = linhas.map((pts, linha) => {
    const movidos = pts.map((p, i) => {
      const q = { x: p.x, y: p.y };
      for (const eixo of ['x', 'y'] as const) q[eixo] = (proprias.get(`${linha}|${i}|${eixo}`) ?? proprias.get(`${linha}|${i - 1}|${eixo}`))?.novo ?? doTronco(p, eixo) ?? p[eixo];
      return q;
    });
    return semDegrau(pts, movidos);
  });
  return { linhas: novas, mover };
}

/** Os pontos do meio de uma curva, que não são de trecho reto, acompanham as duas pontas, sem degrau. */
function semDegrau(pts: readonly Vec2[], movidos: Vec2[]): Vec2[] {
  if (pts.length <= 2) return movidos;
  const n = pts.length - 1;
  const d0 = { x: movidos[0]!.x - pts[0]!.x, y: movidos[0]!.y - pts[0]!.y };
  const d1 = { x: movidos[n]!.x - pts[n]!.x, y: movidos[n]!.y - pts[n]!.y };
  return movidos.map((m, i) => (m.x !== pts[i]!.x || m.y !== pts[i]!.y ? m : { x: pts[i]!.x + d0.x + ((d1.x - d0.x) * i) / n, y: pts[i]!.y + d0.y + ((d1.y - d0.y) * i) / n }));
}
