/**
 * Casas térreas compostas por setores inteiros, com as medidas tiradas dos móveis:
 * - `larga`: garagem e molhados numa coluna, estar e jantar na do meio e a ala íntima deitada ao lado;
 * - `sem-garagem`: estar e jantar na ponta; cozinha, serviço e lavabo abrem a fileira dos fundos da ala;
 * - `estreita`: garagem, cozinha e serviço na coluna da ala menor e estar e jantar na outra; quartos atrás;
 * - `mínima`: um quarto, com hall curto e varanda de entrada recortada no volume.
 * A parede da TV é sempre uma parede sem janela (garagem, banho ou lateral cega) e o estar fica de frente para ela.
 */

import { Montagem } from '../montagem.ts';
import { limitarA, r4, ret, type Planta, type Programa } from '../tipos.ts';
import { deitada, divisoes, emPe, montarAla } from './ala.ts';
import { CORREDOR, itensDoPrograma, type Item } from './itens.ts';

export const GARAGEM: Record<number, number> = { 0: 0, 1: 3.2, 2: 5.4 };
export const PROF_GARAGEM = 5.3;
const VARANDA = 1.55;
/** Mínimos dos setores (m). */
const ESTAR = 3.55;
const JANTAR = 2.9;
/** Profundidade do serviço: porta de saída e janela na mesma parede. */
const SERVICO = 2.2;
const SERVICO_MINIMO = 2.05;
const COZINHA = 2.7;
const LAVABO = 1.4;

function* larguras(p: Programa, min: number, max: number, passo: number): Generator<number> {
  if (p.larguraFixa) {
    if (p.larguraMax >= min - 1e-6 && p.larguraMax <= max + 1e-6) yield p.larguraMax;
    return;
  }
  const teto = Math.min(max, p.larguraMax);
  for (let w = min; w <= teto + 1e-6; w += passo) yield r4(w);
  if (teto > min && (teto - min) % passo > 0.15) yield r4(teto);
}

/** Entrada, estar, jantar e as ligações que toda casa tem. */
export function ligarBase(m: Montagem, p: Programa, o: { cozinhaCom: string }): void {
  if (m.tem('varanda')) {
    m.liga('sala', 'varanda', 'entrada');
    m.liga('varanda', 'exterior', 'aberta');
  } else m.liga('sala', 'exterior', 'entrada');
  if (m.tem('jantar')) m.liga('jantar', 'sala', 'aberta');
  m.liga('cozinha', o.cozinhaCom, p.cozinhaIntegrada ? 'aberta' : 'vao');
  if (m.tem('servico')) {
    m.liga('servico', 'cozinha', 'interna');
    m.liga('servico', 'exterior', 'entrada');
  } else m.ligacoes.push({ a: 'cozinha', b: 'exterior', tipo: 'entrada', opcional: true });
  if (m.tem('despensa')) m.liga('despensa', 'cozinha', 'interna');
  if (m.tem('garagem')) {
    m.liga('garagem', 'exterior', 'aberta');
    m.liga(m.tem('servico') ? 'servico' : m.tem('despensa') ? 'despensa' : 'cozinha', 'garagem', 'interna');
  }
}

/** Coluna de garagem, serviço e cozinha: `x` de 0 a `w`, garagem até `yg`, fundo em `D`. */
function colunaDeServico(m: Montagem, p: Programa, w: number, yg: number, D: number, lavabo: boolean): boolean {
  const fundo = r4(D - yg);
  if (w > 4.4) {
    // Garagem dupla: a coluna é larga e o serviço cabe ao lado da cozinha.
    if (fundo < 2.8) return false;
    const ws = p.lavanderia ? 1.9 : 0;
    const wk = r4(w - ws - (lavabo ? LAVABO : 0));
    if (p.lavanderia) {
      const topo = fundo - 2.4 >= 1.5 ? r4(yg + 2.4) : D;
      m.add('servico', 'Área de Serviço', 'servico', ret(0, yg, ws, topo));
      if (topo < D) m.add('despensa', 'Despensa', 'despensa', ret(0, topo, ws, D));
    }
    if (lavabo) {
      const topo = fundo - 2.2 >= 1.3 ? r4(yg + 2.2) : D;
      m.add('lavabo', 'Lavabo', 'lavabo', ret(w - LAVABO, yg, w, topo));
      if (topo < D) m.add('cozinha', 'Cozinha', 'cozinha', ret(w - LAVABO, topo, w, D));
    }
    m.add('cozinha', 'Cozinha', 'cozinha', ret(ws, yg, ws + wk, D));
    return true;
  }
  const comFaixa = p.lavanderia || lavabo || fundo > 4.7;
  const faixa = !comFaixa ? 0 : limitarA(fundo - 3.3, SERVICO, 2.3);
  if (fundo - faixa < COZINHA) return false;
  const y = r4(yg + faixa);
  if (faixa > 0) {
    const xl = lavabo ? r4(w - LAVABO) : w;
    if (lavabo) m.add('lavabo', 'Lavabo', 'lavabo', ret(xl, yg, w, y));
    m.add(p.lavanderia ? 'servico' : 'despensa', p.lavanderia ? 'Área de Serviço' : 'Despensa', p.lavanderia ? 'servico' : 'despensa', ret(0, yg, xl, y));
  }
  m.add('cozinha', 'Cozinha', 'cozinha', ret(0, y, w, D));
  return true;
}

const FUNDOS_DA_ALA = [
  [3.3, 4.1],
  [3.45, 4.3],
  [3.3, 3.3],
  [3.45, 3.45],
  [4.1, 4.1],
  [4.1, 3.3],
] as const;

export function* terreaLarga(p: Programa): Generator<Planta> {
  if (p.quartos < 1) return;
  const { quartos, banhos, escritorio } = itensDoPrograma(p);
  const itens: Item[] = [...quartos, ...banhos, ...(escritorio ? [escritorio] : [])];
  for (const vagas of p.garagem === 2 ? [2] : p.garagem === 1 ? [1] : []) {
    const Wg = GARAGEM[vagas]!;
    for (const Wl of [4.5, 4.9, 5.3]) {
      const Ws = r4(Wg + Wl);
      for (const [ca, cb] of FUNDOS_DA_ALA) {
        const fundoAla = r4(ca + CORREDOR + cb);
        const Pv = p.varanda ? VARANDA : 0;
        // A ala recua da rua o que sobrar da profundidade: a garagem e a varanda avançam e fazem o volume.
        const alvos = new Set([0, 1.2, 1.8].map((r) => r4(Math.max(fundoAla + r, PROF_GARAGEM + 4.5))));
        for (const alvo of alvos) {
          const D = Math.min(alvo, p.profundidadeMax);
          const yF = r4(D - fundoAla);
          // O telhado só emenda sem dente: a ala encosta na frente (0) ou recua pelo menos 0,9 m.
          if (yF < -1e-6 || (yF > 1e-6 && yF < 0.9 - 1e-6) || yF > 2.4 + 1e-6) continue;
          const yc0 = r4(yF + ca);
          const yc1 = r4(yc0 + CORREDOR);
          // Divisa estar × jantar na borda do corredor que deixa os dois usáveis.
          const divisa = [yc1, yc0].find((y) => y - Pv >= ESTAR && D - y >= JANTAR);
          if (divisa === undefined) continue;
          for (const d of divisoes(itens)) {
            if (d.a.length === 0 || d.b.length === 0) continue;
            for (const dono of ['b', 'a'] as const) {
              const m = new Montagem();
              const pronta = montarAla(m, {
                a: { itens: d.a, c: ca },
                b: { itens: d.b, c: cb },
                h: CORREDOR,
                comprimento: r4(p.larguraMax - Ws),
                exato: p.larguraFixa === true,
                dono,
                planta: deitada(Ws, yF),
              });
              if (!pronta) continue;
              m.add('garagem', vagas === 2 ? 'Garagem (2 vagas)' : 'Garagem', 'garagem', ret(0, 0, Wg, PROF_GARAGEM));
              if (Pv > 0) m.add('varanda', 'Varanda', 'varanda', ret(Wg, 0, Ws, Pv));
              m.add('sala', 'Sala de Estar', 'sala', ret(Wg, Pv, Ws, divisa));
              m.add('jantar', 'Sala de Jantar', 'jantar', ret(Wg, divisa, Ws, D));
              if (!colunaDeServico(m, p, Wg, PROF_GARAGEM, D, p.lavabo)) continue;
              m.liga('circulacao', 'sala', 'aberta');
              if (divisa === yc0) m.liga('circulacao', 'jantar', 'aberta');
              if (m.tem('lavabo')) m.liga('lavabo', PROF_GARAGEM + 1 < divisa ? 'sala' : 'jantar', 'banho');
              ligarBase(m, p, { cozinhaCom: 'jantar' });
              if (p.varanda && !p.larguraFixa && p.profundidadeMax - D >= 2.6) varandaDosFundos(m, Wg, Ws, D);
              else saidaAosFundos(m);
              yield { tipologia: 'composta-larga', pavimentos: [m.pavimento()] };
            }
          }
        }
      }
    }
  }
}

function varandaDosFundos(m: Montagem, x0: number, x1: number, D: number): void {
  m.add('gourmet', 'Varanda Gourmet', 'varanda', ret(x0, D, x1, D + 2.6));
  m.liga('jantar', 'gourmet', 'correr');
  m.liga('gourmet', 'exterior', 'aberta');
}

/** Sem varanda nos fundos, o jantar ganha porta de correr para o quintal. */
function saidaAosFundos(m: Montagem): void {
  m.ligacoes.push({ a: 'jantar', b: 'exterior', tipo: 'correr', opcional: true });
}

export function* terreaSemGaragem(p: Programa): Generator<Planta> {
  if (p.quartos < 1 || p.garagem > 0) return;
  const { quartos, banhos, escritorio } = itensDoPrograma(p);
  const itens: Item[] = [...quartos, ...banhos, ...(escritorio ? [escritorio] : [])];
  for (const Ws of [4.0, 4.4, 5.0]) {
    for (const [ca, cb] of [[3.3, 3.45], [3.4, 3.48], [3.3, 4.1], [3.45, 4.1]] as const) {
      const D = r4(ca + CORREDOR + cb);
      if (D > p.profundidadeMax + 1e-6) continue;
      const Pv = p.varanda ? limitarA(ca + CORREDOR - ESTAR, 0, VARANDA) : 0;
      const varanda = Pv >= VARANDA ? VARANDA : 0;
      // Sem fundo para a varanda inteira, ela é um recuo na ponta, diante da porta.
      const recuo = p.varanda && varanda === 0 ? 2.05 : 0;
      for (const Wk of [2.6, 2.9, 3.2]) {
        const wf = p.lavanderia || p.lavabo ? 2.2 : 0;
        for (const d of divisoes(itens)) {
          if (d.a.length === 0 || d.b.length === 0) continue;
          for (const dono of ['b', 'a'] as const) {
            const m = new Montagem();
            const pronta = montarAla(m, {
              a: { itens: d.a, c: ca },
              b: { itens: d.b, c: cb, inicio: r4(Wk + wf) },
              h: CORREDOR,
              comprimento: r4(p.larguraMax - Ws),
              exato: p.larguraFixa === true,
              dono,
              planta: deitada(Ws, 0),
            });
            if (!pronta) continue;
            const yc0 = ca;
            const yc1 = r4(ca + CORREDOR);
            m.add('cozinha', 'Cozinha', 'cozinha', ret(Ws, yc1, Ws + Wk, D));
            if (wf > 0) {
              const x0 = r4(Ws + Wk);
              const x1 = r4(x0 + wf);
              const yl = p.lavabo ? r4(p.lavanderia ? yc1 + 1.35 : D) : yc1;
              if (p.lavabo) {
                m.add('lavabo', 'Lavabo', 'lavabo', ret(x0, yc1, x1, yl));
                m.liga('lavabo', 'circulacao', 'banho');
              }
              if (p.lavanderia) m.add('servico', 'Área de Serviço', 'servico', ret(x0, yl, x1, D));
            }
            if (varanda > 0) m.add('varanda', 'Varanda', 'varanda', ret(0, 0, Ws, varanda));
            if (recuo > 0) {
              m.add('varanda', 'Varanda', 'varanda', ret(0, 0, recuo, VARANDA));
              m.add('sala', 'Sala de Estar', 'sala', ret(recuo, 0, Ws, VARANDA), ret(0, VARANDA, Ws, yc1));
            } else m.add('sala', 'Sala de Estar', 'sala', ret(0, varanda, Ws, yc1));
            m.add('jantar', 'Sala de Jantar', 'jantar', ret(0, yc1, Ws, D));
            if (yc0 - varanda < 2) continue;
            m.liga('circulacao', 'sala', 'aberta');
            ligarBase(m, p, { cozinhaCom: 'jantar' });
            if (p.varanda && !p.larguraFixa && p.profundidadeMax - D >= 2.6) varandaDosFundos(m, 0, Ws, D);
            else saidaAosFundos(m);
            yield { tipologia: 'composta-sem-garagem', pavimentos: [m.pavimento()] };
          }
        }
      }
    }
  }
}

export function* terreaEstreita(p: Programa): Generator<Planta> {
  if (p.quartos < 1 || p.garagem < 1) return;
  const { quartos, banhos, escritorio } = itensDoPrograma(p);
  const itens: Item[] = [...quartos, ...banhos, ...(escritorio ? [escritorio] : [])];
  const Pv = p.varanda ? VARANDA : 0;
  for (const W of larguras(p, 7.6, 10.2, 0.4)) {
    for (const ca of [3.2, 3.4, 3.6, 4.05]) {
      const cb = r4(W - CORREDOR - ca);
      if (cb < 3.0 || cb > 5.2) continue;
      const Wg = p.garagem === 2 ? GARAGEM[2]! : ca;
      if (W - Wg < 3.3) continue;
      for (const profCozinha of [3.0, 3.4]) {
        const yk = r4(PROF_GARAGEM + profCozinha);
        const fimServico = p.lavanderia ? r4(yk + SERVICO) : yk;
        const lavabo = p.lavabo;
        for (const yB of [r4(PROF_GARAGEM + 3.1), yk, r4(PROF_GARAGEM + 3.7), r4(PROF_GARAGEM + 4.15)]) {
          if (yB > fimServico + 0.6 || yB < yk - 0.6) continue;
          for (const d of divisoes(itens)) {
            if (d.a.length === 0 || d.b.length === 0) continue;
            for (const dono of ['b', 'a'] as const) {
              const m = new Montagem();
              const pronta = montarAla(m, {
                a: { itens: d.a, c: ca, inicio: r4(Math.max(0, fimServico - yB)) },
                b: { itens: d.b, c: cb },
                h: CORREDOR,
                comprimento: r4(p.profundidadeMax - yB),
                dono,
                planta: emPe(0, yB),
              });
              if (!pronta || Math.abs(fimServico - yB) > 5 || fimServico < yB - 1e-6) continue;
              m.add('garagem', p.garagem === 2 ? 'Garagem (2 vagas)' : 'Garagem', 'garagem', ret(0, 0, Wg, PROF_GARAGEM));
              if (Pv > 0) m.add('varanda', 'Varanda', 'varanda', ret(Wg, 0, W, Pv));
              // Atrás da garagem dupla o convívio é um L só: estar na frente, jantar junto da cozinha.
              const junto = p.garagem === 2;
              if (junto) m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wg, Pv, W, PROF_GARAGEM), ret(ca, PROF_GARAGEM, W, yB));
              else {
                const divisa = r4(PROF_GARAGEM + 0.3);
                m.add('sala', 'Sala de Estar', 'sala', ret(ca, Pv, W, divisa));
                m.add('jantar', 'Sala de Jantar', 'jantar', ret(ca, divisa, W, yB));
              }
              const mesa = junto ? 'sala' : 'jantar';
              m.add('cozinha', 'Cozinha', 'cozinha', ret(0, PROF_GARAGEM, ca, yk));
              if (p.lavanderia) {
                const xl = lavabo ? r4(ca - LAVABO) : ca;
                m.add('servico', 'Área de Serviço', 'servico', ret(0, yk, xl, fimServico));
                if (lavabo) {
                  m.add('lavabo', 'Lavabo', 'lavabo', ret(xl, yk, ca, fimServico));
                  m.liga('lavabo', 'circulacao', 'banho');
                }
              } else if (lavabo) continue;
              m.liga('circulacao', mesa, 'aberta');
              if (m.tem('varanda')) {
                m.liga('sala', 'varanda', 'entrada');
                m.liga('varanda', 'exterior', 'aberta');
              } else m.liga('sala', 'exterior', 'entrada');
              if (!junto) m.liga('jantar', 'sala', 'aberta');
              m.liga('cozinha', mesa, p.cozinhaIntegrada ? 'aberta' : 'vao');
              m.liga('cozinha', 'garagem', 'interna');
              m.liga('garagem', 'exterior', 'aberta');
              // Os quartos ocupam os fundos: a saída para o quintal é pela lateral do convívio.
              m.ligacoes.push({ a: mesa, b: 'exterior', tipo: 'correr', opcional: true });
              if (p.lavanderia) {
                m.liga('servico', 'cozinha', 'interna');
                m.liga('servico', 'exterior', 'entrada');
              } else m.ligacoes.push({ a: 'cozinha', b: 'exterior', tipo: 'entrada', opcional: true });
              yield { tipologia: 'composta-estreita', pavimentos: [m.pavimento()] };
            }
          }
        }
      }
    }
  }
}

export function* terreaMinima(p: Programa): Generator<Planta> {
  if (p.quartos !== 1 || p.garagem > 0 || p.suites > 0 || p.escritorio) return;
  for (const W of larguras(p, 5.8, 7.6, 0.4)) {
    for (const Dq of p.lavanderia ? [3.0, 3.2, 3.4] : [3.2, 3.4]) {
      for (const Ds of p.lavanderia ? [4.6, 4.75, 4.8] : [4.3, 4.6, 4.8]) {
        for (const comRecuo of p.lavanderia && p.varanda ? [true, false] : [true]) {
        const D = r4(Dq + Ds);
        if (D > p.profundidadeMax + 1e-6) continue;
        // Frente: cozinha à esquerda, atrás da varanda de entrada; o estar ocupa o resto da fachada.
        const Wk = r4(limitarA(W * 0.4, 2.45, 2.9));
        // Fundos: quarto, faixa do hall com o closet atrás e o banheiro na outra lateral.
        const Wb = 1.65;
        const Wh = 1.4;
        const Wq = r4(W - Wb - Wh);
        if (Wq < 2.9 || Wq > 4.2) continue;
        const xh = r4(Wq + Wh);
        const yh = r4(Ds + 1.3);
        const m = new Montagem();
        if (p.lavanderia) {
          // Cozinha na frente e serviço atrás dela, na lateral (porta e janela); a varanda é um recuo do estar.
          const ys = r4(Ds - SERVICO_MINIMO);
          if (ys < COZINHA) continue;
          m.add('cozinha', 'Cozinha', 'cozinha', ret(0, 0, Wk, ys));
          m.add('servico', 'Área de Serviço', 'servico', ret(0, ys, Wk, Ds));
          const xv = r4(W - 2);
          if (comRecuo && p.varanda && xv - Wk >= 1.4) {
            m.add('varanda', 'Varanda', 'varanda', ret(xv, 0, W, 1.55));
            m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk, 0, xv, 1.55), ret(Wk, 1.55, W, Ds));
          } else m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk, 0, W, Ds));
        } else {
          const varanda = p.varanda ? 1.55 : 0;
          if (varanda > 0) m.add('varanda', 'Varanda', 'varanda', ret(0, 0, Wk, varanda));
          m.add('sala', 'Sala de Estar e Jantar', 'sala', ret(Wk, 0, W, Ds));
          m.add('cozinha', 'Cozinha', 'cozinha', ret(0, varanda, Wk, Ds));
        }
        m.add('quarto_1', 'Quarto', 'quarto', ret(0, Ds, Wq, D));
        m.add('circulacao', 'Circulação', 'circulacao', ret(Wq, Ds, xh, yh));
        const closet = m.add('closet_quarto_1', 'Closet', 'closet', ret(Wq, yh, xh, D));
        closet.suite = true;
        m.add('banho_1', 'Banheiro', 'banho', ret(xh, Ds, W, D));
        m.liga('quarto_1', 'circulacao', 'interna');
        m.liga('closet_quarto_1', 'quarto_1', 'vao');
        m.liga('banho_1', 'circulacao', 'banho');
        m.liga('circulacao', 'sala', 'vao');
        ligarBase(m, p, { cozinhaCom: 'sala' });
        yield { tipologia: 'composta-minima', pavimentos: [m.pavimento()] };
        }
      }
    }
  }
}
