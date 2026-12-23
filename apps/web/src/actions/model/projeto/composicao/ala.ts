/**
 * Ala íntima: duas fileiras de peças com o corredor no meio. O corredor vai só até a última porta; o que sobra dele
 * passa para a peça da ponta (na suíte vira closet). Serve deitada (casa larga) e em pé (casa estreita).
 */

import type { Montagem } from '../montagem.ts';
import { r4, ret, type Ret } from '../tipos.ts';
import { construir, frenteParaPorta, medidaDe, PASSO_DA_PORTA, repartir, type Item, type Mapa, type Posto } from './itens.ts';

export interface Fileira {
  readonly itens: readonly Item[];
  readonly c: number;
  /** Onde a fileira começa ao longo do corredor. */
  readonly inicio?: number;
}

export interface Ala {
  readonly a: Fileira;
  readonly b: Fileira;
  readonly h: number;
  /** Comprimento máximo; sem `exato`, cada fileira fica na medida ideal. */
  readonly comprimento: number;
  readonly exato?: boolean;
  /** Fileira que fica com o fim do corredor. */
  readonly dono: 'a' | 'b';
  /** Leva `u` (ao longo) e `w` (atravessado: `a` em [0, a.c], corredor, `b`) para a planta. */
  readonly planta: (u0: number, u1: number, w0: number, w1: number) => Ret;
  readonly circulacao?: string;
  readonly nomeCirculacao?: string;
}

export interface AlaPronta {
  readonly comprimento: number;
  readonly fimCorredor: number;
}

/** Posições das peças numa fileira que começa em `u0` e tem `total` de comprimento. */
export function enfileirar(itens: readonly Item[], c: number, u0: number, total: number, exato: boolean, faixas?: (k: number) => 'inicio' | 'fim'): Posto[] | null {
  const medidas = itens.map((i) => medidaDe(i, c));
  if (medidas.some((m) => m === null)) return null;
  const ms = medidas as NonNullable<(typeof medidas)[number]>[];
  const ideal = ms.reduce((s, m) => s + m.ideal, 0);
  const r = repartir(ms, exato ? total : Math.min(total, ideal));
  if (!r) return null;
  let u = u0;
  return itens.map((item, k) => {
    const p: Posto = { item, u0: r4(u), u1: r4(u + r.larguras[k]!), faixa: faixas ? faixas(k) : k === itens.length - 1 ? 'fim' : 'inicio' };
    u += r.larguras[k]!;
    return p;
  });
}

/** Estica o corredor até cada porta caber nele. */
export function alcancar(corredor: [number, number], postos: readonly Posto[], c: number): [number, number] {
  let [a, b] = corredor;
  for (const p of postos) {
    const [qa, qb] = frenteParaPorta(p, c);
    const passo = Math.min(PASSO_DA_PORTA, qb - qa);
    if (Math.min(qb, b) - Math.max(qa, a) >= passo - 1e-6) continue;
    if (qa + passo > b) b = r4(qa + passo);
    if (qb - passo < a) a = r4(qb - passo);
  }
  return [a, b];
}

export function montarAla(m: Montagem, o: Ala): AlaPronta | null {
  const { a, b, h } = o;
  const ia = a.inicio ?? 0;
  const ib = b.inicio ?? 0;
  const pa = enfileirar(a.itens, a.c, ia, o.comprimento - ia, o.exato === true);
  const pb = enfileirar(b.itens, b.c, ib, o.comprimento - ib, o.exato === true);
  if (!pa || !pb) return null;
  const fimA = pa.length ? pa[pa.length - 1]!.u1 : 0;
  const fimB = pb.length ? pb[pb.length - 1]!.u1 : 0;
  // Fileiras quase do mesmo tamanho terminam juntas: um dente de poucos centímetros não é volume.
  if (Math.abs(fimA - fimB) < 0.7 && pa.length && pb.length) {
    const fim = Math.max(fimA, fimB);
    pa[pa.length - 1]!.u1 = fim;
    pb[pb.length - 1]!.u1 = fim;
  }
  const comp = Math.max(pa.length ? pa[pa.length - 1]!.u1 : 0, pb.length ? pb[pb.length - 1]!.u1 : 0);
  let [, fim] = alcancar(alcancar([0, 0.9], pa, a.c), pb, b.c);
  const mapaA: Mapa = (u0, u1, v0, v1) => o.planta(u0, u1, a.c - v1, a.c - v0);
  const mapaB: Mapa = (u0, u1, v0, v1) => o.planta(u0, u1, a.c + h + v0, a.c + h + v1);
  const chave = o.circulacao ?? 'circulacao';
  const donos = o.dono === 'a' ? pa : pb;
  const ultimo = donos[donos.length - 1];
  let ext: { de: number; ate: number; h: number } | undefined;
  if (comp - fim > 0.35) {
    // Quem herda o fim do corredor precisa cobri-lo inteiro e ir até a ponta da ala.
    if (!ultimo || ultimo.u0 > fim + 0.01 || ultimo.u1 < comp - 0.01 || ultimo.item.tipo === 'banho') return null;
    ext = { de: fim, ate: comp, h };
  } else fim = comp;
  m.add(chave, o.nomeCirculacao ?? 'Circulação', 'circulacao', o.planta(0, fim, a.c, a.c + h));
  for (const [postos, c, mapa, dono, frente] of [
    [pa, a.c, mapaA, 'a', true],
    [pb, b.c, mapaB, 'b', false],
  ] as const) {
    for (const p of postos) {
      const herda = dono === o.dono && p === ultimo ? ext : undefined;
      if (!construir(m, p, c, mapa, chave, herda, frente)) return null;
    }
  }
  return { comprimento: comp, fimCorredor: fim };
}

export const deitada =
  (x0: number, y0: number): Ala['planta'] =>
  (u0, u1, w0, w1) =>
    ret(x0 + u0, y0 + w0, x0 + u1, y0 + w1);
export const emPe =
  (x0: number, y0: number): Ala['planta'] =>
  (u0, u1, w0, w1) =>
    ret(x0 + w0, y0 + u0, x0 + w1, y0 + u1);

/** Divisões das peças nas duas fileiras: banho social junto da entrada da ala, suíte principal no fim. */
export function divisoes(itens: readonly Item[]): { a: Item[]; b: Item[] }[] {
  const out: { a: Item[]; b: Item[] }[] = [];
  const vistos = new Set<string>();
  const peso = (i: Item): number => (i.tipo === 'escritorio' ? 0 : i.tipo === 'banho' ? 1 : i.tipo === 'quarto' ? 2 : i.mestre ? 4 : 3);
  const ordens: ((l: Item[]) => Item[])[] = [
    (l) => [...l].sort((x, y) => peso(x) - peso(y)),
    // Banho entre dois quartos: a fileira fica com molhada no meio.
    (l) => {
      const s = [...l].sort((x, y) => peso(x) - peso(y));
      const banho = s.find((i) => i.tipo === 'banho');
      const resto = s.filter((i) => i !== banho);
      return banho && resto.length >= 2 ? [resto[0]!, banho, ...resto.slice(1)] : s;
    },
  ];
  for (let mascara = 0; mascara < 1 << itens.length; mascara++) {
    const la = itens.filter((_, i) => mascara & (1 << i));
    const lb = itens.filter((_, i) => !(mascara & (1 << i)));
    for (const oa of ordens) {
      for (const ob of ordens) {
        const a = oa(la);
        const b = ob(lb);
        const id = `${a.map((i) => i.chave).join()}|${b.map((i) => i.chave).join()}`;
        if (vistos.has(id)) continue;
        vistos.add(id);
        out.push({ a, b });
      }
    }
  }
  return out;
}
