import type { Id } from '@hestia/model';
import type { Percurso } from './planFiacaoPercursos.ts';

/*
 * Um percurso dobrado pode se ler como dois trechos: a perna que sai da caixa é cortada por um símbolo, ou dobra onde passa
 * outro eletroduto. Sem chamada própria ela parece um eletroduto sem fios.
 */

type Segmento = Percurso['segmentos'][number];
type Caixa = { x0: number; y0: number; x1: number; y1: number };

/** Perna (m) a partir da qual o trecho reto pede os seus fios. */
const PERNA_M = 1.1;
const PERTO_DO_NO_M = 0.25;
const RETO_M = 0.03;
const CRUZA_M = 0.12;

const tamanho = (s: Segmento): number => Math.hypot(s[2] - s[0], s[3] - s[1]);

/** Segmentos agrupados em pernas retas. */
function pernas(segmentos: readonly Segmento[]): Segmento[][] {
  const out: Segmento[][] = [];
  for (const s of segmentos) {
    const eixo = Math.abs(s[2] - s[0]) >= Math.abs(s[3] - s[1]) ? 1 : 0;
    const igual = out.find((g) => {
      const t = g[0]!;
      const outro = Math.abs(t[2] - t[0]) >= Math.abs(t[3] - t[1]) ? 1 : 0;
      if (outro !== eixo || Math.abs(t[eixo]! - s[eixo]!) > RETO_M) return false;
      const u = 1 - eixo;
      const [a, b] = [Math.min(s[u]!, s[u + 2]!), Math.max(s[u]!, s[u + 2]!)];
      return g.some((q) => Math.min(q[u]!, q[u + 2]!) <= b + 0.2 && Math.max(q[u]!, q[u + 2]!) >= a - 0.2);
    });
    if (igual) igual.push(s);
    else out.push([s]);
  }
  return out;
}

function ateOSegmento(x: number, y: number, [ax, ay, bx, by]: Segmento): number {
  const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2)) : 0;
  return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
}

/** A perna parece separada do resto: atravessa um símbolo que não é ponta dela ou dobra em cima de outro eletroduto. */
function parecesolta(perna: Segmento[], no: readonly [number, number], outros: readonly Segmento[], simbolos: readonly Caixa[]): boolean {
  const pontas = perna.flatMap((s): [number, number][] => [[s[0], s[1]], [s[2], s[3]]]);
  const longe = pontas.reduce((m, q) => (Math.hypot(q[0] - no[0], q[1] - no[1]) > Math.hypot(m[0] - no[0], m[1] - no[1]) ? q : m), pontas[0]!);
  if (outros.some((o) => ateOSegmento(longe[0], longe[1], o) < CRUZA_M)) return true;
  const contem = (c: Caixa, q: readonly [number, number]): boolean => q[0] >= c.x0 - 0.15 && q[0] <= c.x1 + 0.15 && q[1] >= c.y0 - 0.15 && q[1] <= c.y1 + 0.15;
  return simbolos.some((c) => !contem(c, no) && !contem(c, longe) && perna.some((s) => ateOSegmento((c.x0 + c.x1) / 2, (c.y0 + c.y1) / 2, s) < Math.min(c.x1 - c.x0, c.y1 - c.y0) / 2));
}

/**
 * Dá item próprio à perna que sai de uma caixa e parece solta; o resto do percurso, se ainda for comprido, fica com o seu.
 * `simbolos` em metros.
 */
export function separarPernas<T extends { r: Percurso }>(itens: readonly T[], posicaoDoNo: (id: Id) => [number, number] | null, simbolos: readonly Caixa[]): T[] {
  return itens.flatMap((item): T[] => {
    const { r } = item;
    const nos = r.nos.map(posicaoDoNo).filter((q): q is [number, number] => q !== null);
    const todas = pernas(r.segmentos);
    if (todas.length < 2) return [item];
    const outros = itens.filter((i) => i !== item).flatMap((i) => i.r.segmentos);
    const soltas = todas.filter((g) => {
      if (g.reduce((s, q) => s + tamanho(q), 0) < PERNA_M) return false;
      const no = nos.find((n) => g.some((s) => Math.hypot(s[0] - n[0], s[1] - n[1]) < PERTO_DO_NO_M || Math.hypot(s[2] - n[0], s[3] - n[1]) < PERTO_DO_NO_M));
      return no !== undefined && parecesolta(g, no, outros, simbolos);
    });
    if (soltas.length === 0) return [item];
    const resto = todas.filter((g) => !soltas.includes(g)).flat();
    const partes = [...soltas, ...(resto.reduce((s, q) => s + tamanho(q), 0) >= PERNA_M ? [resto] : [])];
    return partes.map((segmentos) => ({ ...item, r: { ...r, segmentos } }));
  });
}
