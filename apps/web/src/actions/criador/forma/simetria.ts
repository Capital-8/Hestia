/** Simetria e continuidade dos recortes: contorno espelhado sobre o corpo, trechos de friso e vãos quase encostados. */

import { alisar, reamostrar, comprimento } from './curva.ts';
import { menos, soma, vezes, type V2, type V3 } from './linear.ts';
import { cruzamentos, type Triangulos } from './malha3d.ts';
import { bordas, indiceProjetado, projecaoDoEixo, type Projecao } from './recorte.ts';

/** Ponto do corpo sob cada ponto do contorno (null onde o contorno sai dele). */
function assentados(base: Triangulos, linha: readonly V2[], pr: Projecao, saliencia: number): ({ p: V3; n: V3 } | null)[] {
  const sob = indiceProjetado(base, pr);
  return linha.map((q) => {
    const r = pr.raio(q);
    const hit = cruzamentos(sob(q), r.origem, r.direcao)[0];
    return hit ? { p: soma(hit.ponto, vezes(hit.normal, saliencia)), n: hit.normal } : null;
  });
}

/**
 * Trechos contínuos do contorno sobre o corpo. Onde ele sai (arco de roda, vão) o friso é interrompido, em vez de
 * atravessar o vazio numa corda solta.
 */
export function trechos(base: Triangulos, linha: readonly V2[], pr: Projecao, saliencia: number, fechado: boolean): { pontos: V3[]; inteiro: boolean }[] {
  const s = assentados(base, linha, pr, saliencia);
  const passo = comprimento(linha, fechado) / Math.max(1, linha.length) * pr.mmPorUnidade;
  const corta = (a: V3, b: V3): boolean => Math.hypot(...menos(a, b)) > Math.max(60, passo * 5);
  const saida: V3[][] = [];
  let atual: V3[] = [];
  for (const h of s) {
    if (atual.length && (!h || corta(atual[atual.length - 1]!, h.p))) {
      saida.push(atual);
      atual = [];
    }
    if (h) atual.push(h.p);
  }
  if (atual.length) saida.push(atual);
  const inteiro = fechado && saida.length === 1 && saida[0]!.length === linha.length;
  // Fechado que começa no meio de um trecho: as duas pontas se emendam.
  if (fechado && !inteiro && saida.length > 1 && s[0] && s[s.length - 1] && !corta(s[0].p, s[s.length - 1]!.p)) {
    saida[0] = [...saida.pop()!, ...saida[0]!];
  }
  // O friso assenta em faces planas e segue o ruído do traçado: alisado, vira uma linha contínua.
  return saida.filter((t) => t.length > 2).map((pontos) => ({ pontos: alisar(pontos, 4, new Set(), inteiro) as V3[], inteiro }));
}

/**
 * Contorno simétrico: fica a metade do lado que a referência vê melhor, levada ao corpo, e o outro lado é o espelho
 * dela. O recorte passa a valer numa vista reta (de cima ou de frente/trás), a que a superfície mais encara.
 */
export function espelharNoCorpo(base: Triangulos, contorno: readonly V2[], pr: Projecao, cx: number, centro: V3): { contorno: V2[]; pr: Projecao } | null {
  const denso = reamostrar(contorno, 240, true) as V2[];
  const s = assentados(base, denso, pr, 0).filter((h): h is { p: V3; n: V3 } => h !== null);
  if (s.length < 8) return null;
  const normal = [0, 1, 2].map((d) => s.reduce((t, h) => t + h.n[d]!, 0)) as V3;
  const eixo = Math.abs(normal[2]) >= Math.abs(normal[1]) ? 'z' : 'y';
  const lado = (eixo === 'z' ? normal[2] : normal[1]) >= 0 ? 1 : -1;
  const olho = pr.paraOlho(centro)[0];
  const deste = (olho === 0 ? 1 : Math.sign(olho)) as 1 | -1;
  const dentro = s.map((h) => deste * (h.p[0] - cx) > 0);
  if (!dentro.includes(true)) return null;
  // Maior sequência (em roda) do lado escolhido.
  const n = s.length;
  let [melhor, onde] = [0, 0];
  for (let i = 0; i < n; i++) {
    if (!dentro[i] || (dentro[(i - 1 + n) % n] && i !== 0)) continue;
    let k = 0;
    while (k < n && dentro[(i + k) % n]) k++;
    if (k > melhor) [melhor, onde] = [k, i];
  }
  const v = (p: V3): number => (eixo === 'z' ? p[1] : p[2]);
  const meia: V2[] = Array.from({ length: melhor }, (_, k) => {
    const p = s[(onde + k) % n]!.p;
    return [p[0], v(p)];
  });
  const ponta = (a: V2): V2 => [cx, a[1]];
  const volta = [...meia].reverse().map((q): V2 => [2 * cx - q[0], q[1]]);
  return { contorno: [ponta(meia[0]!), ...meia, ponta(meia[meia.length - 1]!), ...volta], pr: projecaoDoEixo(eixo, lado) };
}

/**
 * Caminho de um vivo junto à ponta do corpo: a seção onde o arredondamento já abriu até `recuo` mm da borda de fora
 * (por padrão 40% do raio). `aberto` tira o trecho de baixo, deixando um U invertido que desce até o pé.
 */
export function bordaDaFace(
  c: { arredondarFrente: number; arredondarFundo: number; pontosSecao: number },
  base: Triangulos & { estacoes?: number[] },
  face: 'frente' | 'tras',
  recuo: number | undefined,
  aberto: boolean,
): { pontos: V3[]; fechada: boolean } {
  const volta = 2 * Math.max(8, Math.min(48, Math.round(c.pontosSecao)));
  const ys = base.estacoes!;
  const raio = face === 'frente' ? c.arredondarFrente : c.arredondarFundo;
  const falta = Math.max(0, Math.min(raio, recuo ?? raio * 0.4));
  const fundo = raio > 0 ? raio - Math.sqrt(raio * raio - (raio - falta) ** 2) : 0;
  const alvo = face === 'frente' ? ys[0]! + fundo : ys[ys.length - 1]! - fundo;
  const j = ys.reduce((m, y, i) => (Math.abs(y - alvo) < Math.abs(ys[m]! - alvo) ? i : m), 0);
  // O anel começa no meio de baixo, sobe por um lado e desce pelo outro: sem as pontas rentes ao chão, vira o U.
  const anel = base.p.slice(j * volta, (j + 1) * volta);
  if (!aberto) return { pontos: anel, fechada: true };
  const zs = anel.map((p) => p[2]);
  const corte = Math.min(...zs) + (Math.max(...zs) - Math.min(...zs)) * 0.06;
  return { pontos: anel.filter((p) => p[2] > corte), fechada: false };
}

/** A maior volta da borda de um conjunto de faces, alisada: a moldura segue o corte de verdade, já aparado. */
export function voltaDe(m: Triangulos, faces: ReadonlySet<number>): V3[] {
  const proximo = new Map<number, number>(bordas(m, faces));
  const voltas: V3[][] = [];
  while (proximo.size) {
    let v = proximo.keys().next().value!;
    const volta: V3[] = [];
    while (proximo.has(v)) {
      volta.push(m.p[v]!);
      const seguinte = proximo.get(v)!;
      proximo.delete(v);
      v = seguinte;
    }
    voltas.push(volta);
  }
  const maior = voltas.sort((a, b) => comprimento(b, true) - comprimento(a, true))[0];
  if (!maior || maior.length < 3) return [];
  // Passo constante antes de alisar: a borda tem trechos curtíssimos e longos misturados.
  const denso = reamostrar(maior, Math.max(32, Math.min(400, Math.round(comprimento(maior, true) / 10))), true);
  return alisar(denso, 3, new Set(), true) as V3[];
}

/** Menor distância (mm) entre os vértices de dois conjuntos de faces. */
export function distanciaEntre(m: Triangulos, a: ReadonlySet<number>, b: ReadonlySet<number>): number {
  const vertices = (s: ReadonlySet<number>): V3[] => [...new Set([...s].flatMap((i) => m.t[i]!))].map((v) => m.p[v]!);
  const vb = vertices(b);
  let menor = Infinity;
  for (const p of vertices(a)) for (const q of vb) menor = Math.min(menor, (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2);
  return Math.sqrt(menor);
}
