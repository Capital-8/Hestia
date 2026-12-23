/**
 * Sobrado da tipologia `central`: escada na faixa da frente, hall sobre ela e cômodos dos fundos encostados no hall.
 */

import { H, Montagem } from './montagem.ts';
import {
  BANHO_AO_LADO,
  DENTE,
  FOLGA_EXTRA,
  FRESTA,
  PASSO_PORTA,
  PROF_GARAGEM,
  PROF_PORCH,
  RETALHO_DA_BAIA,
  WS,
  arranjos,
  comodoSimples,
  eQuarto,
  estarIntimo,
  itensDoSuperior,
  limites,
  nomeDoBanho,
  quartosProporcionais,
  recuarQuartos,
  suiteComBanhoAoLado,
  type Item,
} from './sobradoBase.ts';
import { terreoCentral } from './sobradoTerreo.ts';
import { r4, ret, type Planta, type Programa } from './tipos.ts';

export interface Central {
  readonly W: number;
  /** Fim da faixa da frente (início do hall). */
  readonly yh: number;
  readonly fundo: number;
  readonly L: number;
  /** Largura do cômodo à esquerda da escada (0: escada encostada na divisa). */
  readonly xs: number;
  /** Quanto o hall passa da escada para a direita. */
  readonly e: number;
}

/** Larguras dos cômodos dos fundos: todos encostam no hall; a folga vai para um lado, outro ou todos. */
function larguraDosFundos(itens: readonly Item[], c: Central): { x0: number; x1: number }[] | null {
  const prof = c.fundo;
  const lim = itens.map((i) => limites(i, prof));
  const soma = lim.reduce((s, [a]) => s + a, 0);
  if (soma > c.W + 1e-6) return null;
  const h0 = c.xs;
  const h1 = c.xs + WS + c.e;
  const ordens = [itens.map((_, k) => k), itens.map((_, k) => itens.length - 1 - k)];
  const distribuicoes: number[][] = [];
  // Folga repartida por igual, depois enchendo um lado primeiro.
  const iguais = lim.map(([a]) => a);
  let sobra = c.W - soma;
  for (let volta = 0; volta < 5 && sobra > 0.005; volta++) {
    const abertos = iguais.map((w, k) => ({ k, folga: lim[k]![1] - w })).filter((x) => x.folga > 0.005);
    if (!abertos.length) break;
    const parte = sobra / abertos.length;
    for (const { k, folga } of abertos) {
      const g = Math.min(parte, folga);
      iguais[k] = iguais[k]! + g;
      sobra -= g;
    }
  }
  distribuicoes.push(iguais);
  for (const ordem of ordens) {
    const w = lim.map(([a]) => a);
    let resto = c.W - soma;
    for (const k of ordem) {
      const g = Math.min(resto, lim[k]![1] - w[k]!);
      w[k] = w[k]! + g;
      resto -= g;
    }
    distribuicoes.push(w);
  }
  for (const larguras of distribuicoes) {
    const total = larguras.reduce((s, v) => s + v, 0);
    // Retalho pequeno entra no cômodo mais largo; folga que nenhum aceita vira varanda íntima numa ponta.
    let resto = c.W - total;
    if (resto > 0.005 && resto <= FOLGA_EXTRA) {
      const k = larguras.indexOf(Math.max(...larguras));
      larguras[k] = larguras[k]! + resto;
      resto = 0;
    }
    if (resto > 0.05 && resto < 1.4) continue;
    // A sobra vai para uma ponta, ou se divide nas duas para os cômodos ficarem sobre o hall.
    const meio = r4((h0 + h1) / 2 - (c.W - resto) / 2);
    const inicios = resto > 0.05 ? [0, r4(resto), ...(meio >= 1.4 && resto - meio >= 1.4 ? [meio] : [])] : [0];
    for (const inicio of inicios) {
      // A sobra vira varanda íntima: só ao lado de um quarto, que é quem abre para ela.
      if (inicio > 0.05 && !eQuarto(itens[0]!)) continue;
      const noFim = resto > 0.05 && resto - inicio > 0.05;
      if (noFim && !eQuarto(itens[itens.length - 1]!)) continue;
      let x = inicio;
      const pos: { x0: number; x1: number }[] = [];
      let serve = true;
      // Parede dos fundos quase alinhada com a da escada vira dente: encosta nela.
      const aPrumo = (v: number): number => (v < 0.05 || v > c.W - 0.05 ? v : ([h0, h1].find((h) => h > 0.05 && Math.abs(v - h) < DENTE) ?? v));
      itens.forEach((it, k) => {
        const x0 = aPrumo(x);
        const fim = k === itens.length - 1 && resto <= 0.05 ? c.W : r4(x + larguras[k]!);
        const x1 = aPrumo(fim);
        x = fim;
        // Na suíte, o quarto (e não o banheiro) é que precisa alcançar o hall.
        const banhoNaEsquerda = it.tipo === 'suite' && (x0 + x1) / 2 < (h0 + h1) / 2;
        const q0 = it.tipo === 'suite' && banhoNaEsquerda ? x0 + BANHO_AO_LADO : x0;
        const q1 = it.tipo === 'suite' && !banhoNaEsquerda ? x1 - BANHO_AO_LADO : x1;
        // Folga a mais: o alinhamento de paredes próximas pode comer alguns centímetros.
        if (Math.min(q1, h1) - Math.max(q0, h0) < PASSO_PORTA + FRESTA - 1e-6) serve = false;
        pos.push({ x0: r4(x0), x1 });
      });
      if (serve) return pos;
    }
  }
  return null;
}

interface Frente {
  readonly a: Item | null;
  readonly b: Item | null;
  /** Banheiro social ao lado da escada (ocupa a extensão do hall). */
  readonly banhoLado: Item | null;
}

function superiorCentral(f: Frente, fundos: readonly Item[], c: Central, recua: boolean): Montagem | null {
  const { W, yh, L, xs, e } = c;
  const yH = r4(yh + H);
  const D = r4(yH + c.fundo);
  const antes = r4(yh - L);
  const pos = larguraDosFundos(fundos, c);
  if (!pos) return null;
  const xb = r4(xs + WS + e);
  const m = new Montagem();
  m.add('circulacao', 'Circulação', 'circulacao', ret(xs, antes <= RETALHO_DA_BAIA ? 0 : antes, xs + WS, yh), ret(xs, yh, xb, yH));

  let banhoNoPe: Item | null = null;
  const colocarFrente = (it: Item, lado: 'a' | 'b'): boolean => {
    const x0 = lado === 'a' ? 0 : f.banhoLado || e < 0.05 ? xb : r4(xs + WS);
    const x1 = lado === 'a' ? xs : W;
    // O que fica ao lado da escada, abaixo do hall, pertence ao cômodo da direita quando não há banheiro ali.
    const rets = lado === 'b' && !f.banhoLado && e >= 0.05 ? [ret(x0, 0, x1, yh), ret(xb, yh, x1, yH)] : [ret(x0, 0, x1, yH)];
    const util = x1 - (lado === 'b' ? xb : x0);
    const [min, max] = limites(it, yH);
    if (it.tipo === 'suite' && util >= 2.75 + BANHO_AO_LADO && util <= max + 0.01) {
      if (rets.length > 1) return false;
      suiteComBanhoAoLado(m, it, rets[0]!, lado === 'a', true);
    } else if (it.tipo === 'suite') {
      // Sem largura para o banho ao lado: ele vai para a frente da escada.
      if (antes < 1.5 || banhoNoPe || util < Math.max(2.75, yH / 2) - 0.01 || util > max - BANHO_AO_LADO + 0.01 || (lado === 'b' && x0 > xs + WS + 0.01)) return false;
      banhoNoPe = it;
      const q = m.add(it.chave, it.nome, 'quarto', ...rets);
      q.suite = true;
      const banho = m.add(`banho_${it.chave}`, nomeDoBanho(it.nome), 'banho', ret(xs, 0, xs + WS, antes));
      banho.suite = true;
      m.liga(`banho_${it.chave}`, it.chave, 'banho');
    } else {
      if (util < min - 0.01 || util > max + 0.01) return false;
      for (const r of rets) comodoSimples(m, it, r);
    }
    m.liga(it.chave, 'circulacao', 'interna');
    return true;
  };

  // Sem largura à esquerda da escada o cômodo pedido ali sumiria.
  if (f.a && xs <= 0.05) return null;
  if (xs > 0.05) {
    if (f.a) {
      if (!colocarFrente(f.a, 'a')) return null;
    } else {
      if (xs < 1.6) return null;
      estarIntimo(m, ret(0, 0, xs, yH));
    }
  }
  const restoB = r4(W - xb);
  // Abaixo do hall que passa da escada só há cômodo se o da direita (ou o banheiro) descer até ali.
  const faixaSemDono = !f.banhoLado && e >= 0.05;
  if (f.b) {
    if (!colocarFrente(f.b, 'b')) return null;
  } else if (restoB >= 1.6) {
    estarIntimo(m, ...(faixaSemDono ? [ret(xs + WS, 0, W, yh), ret(xb, yh, W, yH)] : [ret(xb, 0, W, yH)]));
  } else if (restoB > 0.05 || faixaSemDono) return null;

  if (f.banhoLado) {
    // Faixa funda demais para um banheiro só: a parte da frente fica com o cômodo ao lado.
    const sobraFrente = yh > 3.8 ? yh - 2.8 : 0;
    if (sobraFrente > 0) {
      if (!f.b) return null;
      m.add('varanda_banho', 'Varanda', 'varanda', ret(xs + WS, 0, xb, sobraFrente));
      m.liga('varanda_banho', 'exterior', 'aberta');
    }
    comodoSimples(m, f.banhoLado, ret(xs + WS, sobraFrente, xb, yh));
    m.liga(f.banhoLado.chave, 'circulacao', 'banho');
  }
  // Frente da escada longa e sem banheiro vira sacada do cômodo ao lado, nunca um nicho sem nome.
  if (antes > RETALHO_DA_BAIA && !banhoNoPe) {
    const dono = f.a && xs > 0.05 ? f.a : f.b && !f.banhoLado && e < 0.05 ? f.b : null;
    if (!dono) return null;
    m.add('varanda_pe', 'Varanda da Frente', 'varanda', ret(xs, 0, xs + WS, antes));
    m.liga(dono.chave, 'varanda_pe', 'entrada');
    m.liga('circulacao', 'varanda_pe', 'aberta');
    m.liga('varanda_pe', 'exterior', 'aberta');
  }

  if (f.banhoLado && m.tem('varanda_banho')) m.liga(f.b!.chave, 'varanda_banho', 'entrada');
  fundos.forEach((it, k) => {
    const { x0, x1 } = pos[k]!;
    const r = ret(x0, yH, x1, D);
    const naEsquerda = (x0 + x1) / 2 < (xs + xb) / 2;
    if (it.tipo === 'suite') suiteComBanhoAoLado(m, it, r, naEsquerda, false);
    else comodoSimples(m, it, r);
    m.liga(it.chave, 'circulacao', it.tipo === 'banho' ? 'banho' : 'interna');
  });
  const primeiro = pos[0]!.x0;
  const ultimo = pos[pos.length - 1]!.x1;
  for (const [chave, de, ate, viz] of [
    ['varanda_fundos_e', 0, primeiro, fundos[0]!],
    ['varanda_fundos_d', ultimo, W, fundos[fundos.length - 1]!],
  ] as const) {
    if (ate - de <= 0.05) continue;
    // Encostada no hall, a varanda abre para ele também.
    const noHall = Math.min(ate, xb) - Math.max(de, xs) >= PASSO_PORTA - 1e-6;
    // Suíte com o banheiro desse lado não encosta na varanda.
    const k = chave === 'varanda_fundos_e' ? 0 : fundos.length - 1;
    const banhoNoMeio = viz.tipo === 'suite' && ((pos[k]!.x0 + pos[k]!.x1) / 2 < (xs + xb) / 2) === (chave === 'varanda_fundos_e');
    if (!eQuarto(viz) || (!noHall && banhoNoMeio)) return null;
    m.add(chave, 'Varanda Íntima', 'varanda', ret(de, yH, ate, D));
    if (noHall) m.liga('circulacao', chave, 'correr');
    else {
      // Fora do alcance do hall, a varanda abre também para o estar íntimo que encosta nela, para não ser só do quarto.
      const estar = m.comodos.find((x) => x.chave.startsWith('estar_intimo') && x.rets.some((r) => Math.abs(r.y1 - yH) < 0.01 && Math.min(r.x1, ate) - Math.max(r.x0, de) >= PASSO_PORTA + FRESTA));
      if (estar) m.liga(estar.chave, chave, 'correr');
    }
    if (!banhoNoMeio) m.liga(viz.chave, chave, 'correr');
    m.liga(chave, 'exterior', 'aberta');
  }
  if (recua && !recuarQuartos(m)) return null;
  return quartosProporcionais(m) ? m : null;
}

/** Recuar o quarto da frente é o último recurso: só quando nenhuma distribuição sai proporcional sem a sacada. */
export function* central(p: Programa): Generator<Planta> {
  let saiu = false;
  for (const planta of distribuirCentral(p, false)) {
    saiu = true;
    yield planta;
  }
  if (!saiu) yield* distribuirCentral(p, true);
}

function* distribuirCentral(p: Programa, recua: boolean): Generator<Planta> {
  const L = r4(p.comprimentoEscada + 0.25);
  const itens = itensDoSuperior(p);
  const teto = Math.min(16, p.larguraMax);
  const larguras: number[] = [];
  if (p.larguraFixa) larguras.push(r4(teto), r4(teto - 0.8), r4(teto - 1.6));
  else {
    for (let w = 6.2; w < teto - 0.2; w += 0.7) larguras.push(r4(w));
    larguras.push(r4(teto));
  }
  const vagasOpcoes = p.garagem >= 2 ? [2, 1] : [p.garagem];
  // Com quartos no térreo a garagem não pode avançar sobre o corredor deles.
  const fundaGaragem = p.quartosTerreo > 0 && p.garagem > 0 ? [PROF_GARAGEM] : [];
  const frentes = [...new Set([L, Math.max(L, 3.7), Math.max(L, 4.2), r4(L + 1.6), ...fundaGaragem].map(r4))];
  for (const W of larguras.filter((w) => w >= 6)) {
    for (const yh of frentes) {
      for (const fundo of [2.9, 3.4, 4.1]) {
        if (yh + H + fundo > p.profundidadeMax + 1e-6) continue;
        const D = yh + H + fundo;
        const porchCabe = D + (p.varanda ? PROF_PORCH : 0) <= p.profundidadeMax + 1e-6;
        const pt = porchCabe ? p : { ...p, varanda: false };
        for (const arr of arranjos(itens)) {
          // Largura mínima dos fundos não depende de xs/e: evita chamadas fadadas a falhar.
          const minFundos = arr.fundos.reduce((s, it) => s + limites(it, fundo)[0], 0);
          if (minFundos > W + 1e-6) continue;
          let achou = 0;
          for (const e of [0, 0.9, 1.25, 1.8, 2.4]) {
            if (arr.lado && e < 1.7) continue;
            const base = W - WS - e;
            const yH = r4(yh + H);
            // Além das medidas usuais, os extremos que os dois cômodos da frente aceitam nesta profundidade.
            const [minA, maxA] = arr.a ? limites(arr.a, yH) : [0, 0];
            const [minB, maxB] = arr.b ? limites(arr.b, yH) : [0, 0];
            const doA = arr.a ? [minA, r4((minA + maxA) / 2)] : [];
            const doB = arr.b ? [r4(base - minB), r4(base - (minB + maxB) / 2)] : [];
            const opcoesXs = arr.a ? [...new Set([3.1, 3.4, 3.7, 4.0, 4.6, 5.4, r4(base / 2), r4(base - 3.4), r4(base - 3.7), r4(base - 4.6), ...doA, ...doB])] : arr.b ? [0] : [0, r4(base / 2)];
            for (const xs of opcoesXs) {
              if (xs < 0 || xs > base + 1e-6) continue;
              // Poda barata antes de montar o superior: o mesmo teste que colocarFrente faria.
              if (arr.a ? xs <= 0.05 : xs > 0.05 && xs < 1.6) continue;
              if (arr.a && arr.a.tipo !== 'suite' && (xs < minA - 0.01 || xs > maxA + 0.01)) continue;
              const xb = xs + WS + e;
              if (arr.b && arr.b.tipo !== 'suite') {
                const util = W - xb;
                if (util < minB - 0.01 || util > maxB + 0.01) continue;
              }
              if (!arr.b) {
                const restoB = r4(W - (xs + WS + e));
                if (!(restoB >= 1.6) && (restoB > 0.05 || (!arr.lado && e >= 0.05))) continue;
              }
              const c: Central = { W, yh, fundo, L, xs, e };
              const sup = superiorCentral({ a: arr.a, b: arr.b, banhoLado: arr.lado }, arr.fundos, c, recua);
              if (!sup) continue;
              for (const vagas of vagasOpcoes) {
                const inf = terreoCentral(pt, vagas, c);
                if (!inf) continue;
                yield { tipologia: 'sobrado-central', pavimentos: [inf.pavimento(), sup.pavimento()], escada: { vao: ret(xs, yh - L, xs + WS, yh) } };
                achou++;
                break;
              }
              if (achou) break;
            }
            if (achou) break;
          }
        }
      }
    }
  }
}
