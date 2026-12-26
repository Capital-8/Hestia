import type { Ponto2, RetanguloCurva } from './quadroFiacaoCurvas.ts';

/*
 * Feixes do traçado (`quadroFiacaoCurvas.ts`): fileiras de módulos, trechos de cada vão e a ordem que menos cruza.
 */

/** Vão entre dois condutores vizinhos do mesmo feixe. */
const VAO_LADO_A_LADO_MM = 0.8;

/** Uma fileira de módulos: nenhum condutor passa dentro do seu envelope, a não ser para chegar ao próprio borne. */
export function fileirasDe(modulos: readonly RetanguloCurva[]): RetanguloCurva[] {
  const ordem = [...modulos].sort((a, b) => b.z1 - a.z1 || a.x0 - b.x0);
  const out: RetanguloCurva[] = [];
  for (const r of ordem) {
    const u = out.find((q) => Math.min(q.z1, r.z1) - Math.max(q.z0, r.z0) > 10);
    if (u) {
      u.x0 = Math.min(u.x0, r.x0);
      u.x1 = Math.max(u.x1, r.x1);
      u.z0 = Math.min(u.z0, r.z0);
      u.z1 = Math.max(u.z1, r.z1);
    } else out.push({ ...r });
  }
  return out.sort((a, b) => b.z1 - a.z1);
}

/** Onde uma ponta entra na fiação: num vão horizontal (saindo em pé) ou numa lateral (saindo deitado). */
export interface Entrada {
  p: Ponto2;
  /** Vão horizontal (0 = acima da primeira fileira) ou −1 para lateral. */
  vao: number;
  lado: 0 | 1;
}

/** Trecho de um fio num feixe: intervalo ao longo do vão e para que banda saem as duas pontas. */
export interface Trecho {
  fio: number;
  /** Fios do mesmo pente dividem o lugar. */
  grupo: string;
  a: number;
  b: number;
  /** Posição (ao longo) e sentido (+1 para o lado de coordenada maior) de cada saída. */
  saidas: Array<[number, number]>;
  d: number;
  /** Jumper de borne a borne de módulo na lateral: anda rente aos módulos, por dentro dos demais. */
  junto?: boolean;
}

interface Item {
  grupo: string;
  trechos: Trecho[];
  a: number;
  b: number;
  d: number;
  saidas: Array<[number, number]>;
  junto: boolean;
}

/** Peso de um jumper ficar por fora de um condutor comprido: maior que os cruzamentos que isso evitaria. */
const PESO_FORA_DO_LUGAR = 1000;

/** Cruzamentos quando `baixo` fica em coordenada menor que `alto` no mesmo vão. */
function custoDaOrdem(baixo: Item, alto: Item, modulos?: 'alto' | 'baixo'): number {
  let n = 0;
  if (modulos === 'alto' && baixo.junto && !alto.junto) n += PESO_FORA_DO_LUGAR;
  if (modulos === 'baixo' && alto.junto && !baixo.junto) n += PESO_FORA_DO_LUGAR;
  for (const [u, s] of baixo.saidas) if (s > 0 && u > alto.a + 0.2 && u < alto.b - 0.2) n += 1;
  for (const [u, s] of alto.saidas) if (s < 0 && u > baixo.a + 0.2 && u < baixo.b - 0.2) n += 1;
  return n;
}

/**
 * Ordena os trechos de um vão para cruzar o mínimo e devolve o lugar de cada um (mm a partir da primeira linha) e a
 * largura total do feixe.
 */
export function ordenarFeixe(trechos: readonly Trecho[], foraNoFim: boolean, modulos?: 'alto' | 'baixo'): { lugar: Map<Trecho, number>; largura: number } {
  const porGrupo = new Map<string, Item>();
  for (const t of trechos) {
    let item = porGrupo.get(t.grupo);
    if (!item) { item = { grupo: t.grupo, trechos: [], a: t.a, b: t.b, d: t.d, saidas: [], junto: false }; porGrupo.set(t.grupo, item); }
    item.trechos.push(t);
    item.a = Math.min(item.a, t.a);
    item.b = Math.max(item.b, t.b);
    item.d = Math.max(item.d, t.d);
    item.junto ||= t.junto === true;
    for (const s of t.saidas) if (!item.saidas.some((q) => Math.abs(q[0] - s[0]) < 0.5 && q[1] === s[1])) item.saidas.push(s);
  }
  const itens = [...porGrupo.values()].sort((x, y) => x.b - x.a - (y.b - y.a) || x.a - y.a || x.grupo.localeCompare(y.grupo));
  const ordem: Item[] = [];
  const melhorLugar = (item: Item): number => {
    // custo(k) = os que ficam abaixo (0..k−1) mais os que ficam acima (k..).
    let custo = ordem.reduce((s, q) => s + custoDaOrdem(item, q, modulos), 0);
    let menor = custo;
    let lugar = 0;
    for (let k = 1; k <= ordem.length; k++) {
      custo += custoDaOrdem(ordem[k - 1]!, item, modulos) - custoDaOrdem(item, ordem[k - 1]!, modulos);
      // No empate o mais comprido fica por fora do encosto: os curtos fazem curvas baixas, junto da fileira.
      if (custo < menor || (foraNoFim && custo === menor)) { menor = custo; lugar = k; }
    }
    return lugar;
  };
  for (const item of itens) ordem.splice(melhorLugar(item), 0, item);
  for (let volta = 0; volta < 3; volta++) {
    for (const item of itens) {
      ordem.splice(ordem.indexOf(item), 1);
      ordem.splice(melhorLugar(item), 0, item);
    }
  }
  const lugar = new Map<Trecho, number>();
  const postos: Array<{ item: Item; u: number }> = [];
  let largura = 0;
  for (const item of ordem) {
    let u = 0;
    for (const q of postos) {
      if (q.item.a < item.b + item.d && item.a < q.item.b + item.d) u = Math.max(u, q.u + (q.item.d + item.d) / 2 + VAO_LADO_A_LADO_MM);
    }
    postos.push({ item, u });
    largura = Math.max(largura, u);
    for (const t of item.trechos) lugar.set(t, u);
  }
  return { lugar, largura };
}
