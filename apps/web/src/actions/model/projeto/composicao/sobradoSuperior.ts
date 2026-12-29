/**
 * Adaptador do sobrado largo: fileira de frente partida pela escada, hall sobre ela e fileira dos fundos.
 * Extraído de `sobrado.ts` para manter o arquivo do gerador dentro do limite de linhas.
 */

import { LARGURA_VAO_ESCADA as VAO } from '../bloco.ts';
import { Montagem } from '../montagem.ts';
import { r4, ret, type Ret } from '../tipos.ts';
import { alcancar, enfileirar } from './ala.ts';
import { construir, frenteParaPorta, medidaDe, PASSO_DA_PORTA, type Item, type Mapa, type Posto } from './itens.ts';

/** Hall curto do sobrado, de eixo a eixo: 1,08 m livres. */
export const HALL = 1.2;
/** Terraço maior que isto é laje sem uso. */
const TERRACO = 3.2;

interface Superior {
  readonly m: Montagem;
  /** Posição da escada e fim das fileiras. */
  readonly xs: number;
  readonly W: number;
}

/** Peças de um lado da escada, encostadas nela: a primeira da lista é a mais próxima. */
function lado(itens: readonly Item[], c: number, total: number | null): { itens: readonly Item[]; w: number[] } | null {
  const ms = itens.map((i) => medidaDe(i, c));
  if (ms.some((x) => x === null)) return null;
  const min = ms.reduce((s, x) => s + x!.min, 0);
  const max = ms.reduce((s, x) => s + x!.max, 0);
  const alvo = total ?? ms.reduce((s, x) => s + x!.ideal, 0);
  if (alvo < min - 1e-6 || alvo > max + 1e-6) return null;
  const k = max - min > 1e-6 ? (alvo - min) / (max - min) : 0;
  return { itens, w: ms.map((x) => r4(x!.min + (x!.max - x!.min) * k)) };
}

/** Superior do sobrado largo: fileira da frente partida pela escada, hall e fileira dos fundos. */
export function superiorLargo(
  o: { esq: readonly Item[]; dir: readonly Item[]; fundos: readonly Item[]; ca: number; cb: number; L: number; WL: number; W: number | null; donoFundos: boolean; terraco: 'inicio' | 'fim'; estudo: boolean },
): Superior | null {
  const { ca, cb, L } = o;
  const e = lado(o.esq, ca, o.WL);
  const d = lado(o.dir, ca, o.W === null ? null : r4(o.W - o.WL - VAO));
  if (!e || !d) return null;
  const xs = o.WL;
  const xd = r4(xs + VAO);
  const W = r4(xd + d.w.reduce((s, v) => s + v, 0));
  const frente: Posto[] = [];
  let x = xs;
  e.itens.forEach((item, k) => {
    frente.unshift({ item, u0: r4(x - e.w[k]!), u1: r4(x), faixa: 'inicio' });
    x -= e.w[k]!;
  });
  x = xd;
  d.itens.forEach((item, k) => {
    frente.push({ item, u0: r4(x), u1: r4(x + d.w[k]!), faixa: 'fim' });
    x += d.w[k]!;
  });
  // Fundos: ocupam a largura toda ou deixam um terraço numa ponta.
  const mf = o.fundos.map((i) => medidaDe(i, cb));
  if (mf.some((v) => v === null)) return null;
  const maxF = mf.reduce((s, v) => s + v!.max, 0);
  const minF = mf.reduce((s, v) => s + v!.min, 0);
  let sobra = r4(W - Math.min(W, maxF));
  if (sobra > 0.05 && sobra < 1.6) {
    if (W - 1.6 < minF) return null;
    sobra = 1.6;
  }
  const larguraF = r4(W - sobra);
  const u0 = o.terraco === 'inicio' ? sobra : 0;
  const meio = r4((xs + xd) / 2);
  // A faixa de banho fica do lado de fora, para o quarto alcançar o hall.
  const posF = enfileirar(o.fundos, cb, u0, larguraF, true, (k) => {
    const antes = mf.slice(0, k).reduce((s, v) => s + v!.min, 0) + mf[k]!.min / 2 + u0;
    return antes < meio ? 'inicio' : 'fim';
  });
  if (!posF) return null;
  // A sobra da fileira vai para o último cômodo que não seja banheiro: banheiro esticado passa o da suíte.
  const resto = r4(u0 + larguraF - posF[posF.length - 1]!.u1);
  const estica = Math.max(0, posF.reduce((ultimo, q, k) => (q.item.tipo === 'banho' ? ultimo : k), -1));
  posF[estica]!.u1 = r4(posF[estica]!.u1 + resto);
  for (const q of posF.slice(estica + 1)) {
    q.u0 = r4(q.u0 + resto);
    q.u1 = r4(q.u1 + resto);
  }

  let hall: [number, number] = [xs, xd];
  hall = alcancar(alcancar(hall, frente, ca), posF, cb);
  const laje: [number, number] = o.terraco === 'inicio' ? [Math.max(0, r4(sobra - TERRACO)), sobra] : [larguraF, Math.min(W, r4(larguraF + TERRACO))];
  if (o.estudo && sobra > 0.05) hall = [Math.min(hall[0], r4(laje[1] - PASSO_DA_PORTA)), Math.max(hall[1], r4(laje[0] + PASSO_DA_PORTA))];
  // Sobras curtas nas pontas entram no hall: para um quarto seriam só um nicho.
  const curta = (postos: readonly Posto[], k: number): number => (postos.length > 0 && postos[k < 0 ? postos.length - 1 : 0]!.item.tipo === 'suite' ? 0.4 : 1.35);
  if (hall[0] < Math.max(curta(frente, 0), o.donoFundos ? curta(posF, 0) : 0)) hall[0] = 0;
  if (W - hall[1] < Math.max(curta(frente, -1), o.donoFundos ? curta(posF, -1) : 0)) hall[1] = W;
  const m = new Montagem();
  const yc0 = ca;
  const yc1 = r4(ca + HALL);
  m.add('circulacao', 'Circulação', 'circulacao', ret(xs, ca - L, xd, ca), ret(hall[0], yc0, hall[1], yc1));
  const mapaF: Mapa = (a, b, v0, v1) => ret(a, ca - v1, b, ca - v0);
  const mapaT: Mapa = (a, b, v0, v1) => ret(a, yc1 + v0, b, yc1 + v1);
  const pontas: [number, number][] = [[0, hall[0]], [hall[1], W]];
  const herdeiro = (postos: readonly Posto[], [a, b]: [number, number]): Posto | undefined => postos.find((q) => q.u0 <= a + 0.01 && q.u1 >= b - 0.01 && q.item.tipo !== 'banho');
  const heranca = new Map<Posto, { de: number; ate: number; h: number }>();
  for (const ponta of pontas) {
    if (ponta[1] - ponta[0] < 0.05) continue;
    const listas = o.donoFundos ? [posF, frente] : [frente, posF];
    const quem = herdeiro(listas[0]!, ponta) ?? herdeiro(listas[1]!, ponta);
    if (!quem || heranca.has(quem)) return null;
    heranca.set(quem, { de: ponta[0], ate: ponta[1], h: HALL });
  }
  for (const q of frente) if (!construir(m, q, ca, mapaF, 'circulacao', heranca.get(q), true)) return null;
  for (const q of posF) {
    const ext = heranca.get(q);
    // A sobra do hall passa para a peça de trás: o mapa dela já mede `v` a partir do hall.
    if (!construir(m, q, cb, mapaT, 'circulacao', ext, false)) return null;
  }
  // Diante da escada fica o closet do quarto vizinho: a circulação não chega ali (é o patamar de meio nível), e
  // uma sacada presa a um quarto seria área social que só ele alcança.
  const antes = r4(ca - L);
  if (antes > 0.05) {
    const vizinho = frente.find((q) => Math.abs(q.u1 - xs) < 0.01) ?? frente.find((q) => Math.abs(q.u0 - xd) < 0.01);
    if (!vizinho || vizinho.item.tipo === 'banho') return null;
    // Suíte que já tem closet ganha ali a sacada privativa dela (no quarto, o trecho o deixaria em L); senão, é o closet do vizinho.
    const quarto = m.comodos.find((c) => c.chave === vizinho.item.chave)!;
    if (m.comodos.some((c) => c.chave === `closet_${vizinho.item.chave}`)) {
      if (!quarto.rets.some((r) => (Math.abs(r.x1 - xs) < 0.01 || Math.abs(r.x0 - xd) < 0.01) && r.y0 < antes - 1.1)) return null;
      m.add('varanda_pe', 'Varanda da Frente', 'varanda', ret(xs, 0, xd, antes));
      m.liga(quarto.chave, 'varanda_pe', 'entrada');
      m.liga('varanda_pe', 'exterior', 'aberta');
    } else {
      const closet = m.add('closet_frente', `Closet ${vizinho.item.chave.match(/\d+/)?.[0] ?? ''}`.trim(), 'closet', ret(xs, 0, xd, antes));
      if (vizinho.item.tipo === 'suite') closet.suite = true;
      m.liga(closet.chave, vizinho.item.chave, 'vao');
    }
  }
  if (sobra > 0.05) {
    const [a, b] = laje;
    const vizinho = o.terraco === 'inicio' ? posF[0]! : posF[posF.length - 1]!;
    const comum = Math.min(b, hall[1]) - Math.max(a, hall[0]);
    const noHall = comum >= 1.9;
    // Diante do hall vira uma sala de trabalho; longe dele, terraço de quem está ao lado.
    if (comum >= PASSO_DA_PORTA - 0.01 && b - a >= 2.4 && o.estudo) {
      m.add('estudo', 'Escritório', 'escritorio', ret(a, yc1, b, yc1 + cb));
      // Hall comprido sem chegar à fachada não tem janela própria: recebe a luz do escritório, aberto para ele.
      m.liga('estudo', 'circulacao', hall[1] - hall[0] >= 4 && hall[0] > 0 && hall[1] < W ? 'aberta' : 'interna');
      return { m, xs, W };
    }
    // Terraço que só um quarto comum alcançaria não vira varanda: a sobra fica como cobertura do térreo.
    if (!noHall && vizinho.item.tipo === 'quarto') return { m, xs, W };
    const chave = 'varanda_terraco';
    m.add(chave, 'Varanda', 'varanda', ret(a, yc1, b, yc1 + cb));
    m.liga(chave, 'exterior', 'aberta');
    if (noHall) m.liga('circulacao', chave, 'correr');
    else {
      const [qa, qb] = frenteParaPorta(vizinho, cb);
      const encosta = o.terraco === 'inicio' ? Math.abs(qa - b) < 0.01 : Math.abs(qb - a) < 0.01;
      if (vizinho.item.tipo === 'banho' || !encosta) return null;
      m.liga(vizinho.item.chave, chave, 'correr');
    }
  }
  return { m, xs, W };
}

/** Sobra ao lado do hall de cima: estar íntimo quando cabe sofá e TV; senão, sala de trabalho. */
export function salaDeCima(m: Montagem, r: Ret): void {
  if (Math.min(r.x1 - r.x0, r.y1 - r.y0) >= 3.2 && (r.x1 - r.x0) * (r.y1 - r.y0) >= 15.5) {
    m.add('estar_intimo', 'Estar Íntimo', 'sala', r);
    m.liga('estar_intimo', 'circulacao', 'aberta');
  } else {
    m.add('estar_intimo', 'Escritório', 'escritorio', r);
    m.liga('estar_intimo', 'circulacao', 'interna');
  }
}
