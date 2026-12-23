/**
 * Sobrados compostos em volta da escada, que fica sempre numa caixa própria, encostada em parede nos dois lados longos:
 * - `largo`: a caixa separa a garagem (ou o hall de entrada) do estar; em cima ela chega num hall curto entre duas
 *   fileiras de quartos;
 * - `estreito`: a caixa fica na lateral, junto com os banheiros; hall de entrada na frente e estar nos fundos;
 * - `mínimo`: sem garagem, escada no canto dos fundos.
 * A borda de maior `y` da escada é o pé dela no térreo e a chegada no superior.
 */

import { LARGURA_VAO_ESCADA as VAO } from '../bloco.ts';
import { Montagem } from '../montagem.ts';
import { limitarA, r4, ret, type Planta, type Programa, type Ret } from '../tipos.ts';
import { deitada, montarAla } from './ala.ts';
import { itensDoPrograma, medidaDe, type Item } from './itens.ts';
import { HALL, salaDeCima, superiorLargo } from './sobradoSuperior.ts';
import { GARAGEM, PROF_GARAGEM } from './terrea.ts';

const LAVABO = 1.55;
const HALL_MINIMO = 1.5;
/** Avanço da varanda de entrada diante do hall. */
const ALPENDRE = 1.55;
/** Diante de hall estreito o alpendre avança mais, para caber quem chega e duas poltronas. */
const alpendreDe = (hall: number): number => r4(Math.max(ALPENDRE, Math.min(2.1, 3.4 / hall)));
/** Profundidade do estar nos fundos do sobrado estreito (m). */
const ESTAR_FUNDO = 4.2;

/** Folga do vão além do lance: a chegada. */
const comprimentoDoVao = (p: Programa): number => r4(p.comprimentoEscada + 0.25);

function ligarTerreo(m: Montagem, p: Programa, entradaEm: string, cozinhaCom: string): void {
  if (m.tem('varanda')) {
    m.liga(entradaEm, 'varanda', 'entrada');
    m.liga('varanda', 'exterior', 'aberta');
  } else m.liga(entradaEm, 'exterior', 'entrada');
  m.liga('cozinha', cozinhaCom, p.cozinhaIntegrada ? 'aberta' : 'vao');
  if (m.tem('servico')) {
    m.liga('servico', 'cozinha', 'interna');
    m.liga('servico', 'exterior', 'entrada');
  } else m.ligacoes.push({ a: 'cozinha', b: 'exterior', tipo: 'entrada', opcional: true });
  if (m.tem('despensa')) m.liga('despensa', 'cozinha', 'interna');
  if (m.tem('garagem')) {
    m.liga('garagem', 'exterior', 'aberta');
    m.liga(m.tem('servico') ? 'servico' : m.tem('despensa') ? 'despensa' : 'cozinha', 'garagem', 'interna');
  }
  if (m.tem('gourmet')) {
    m.liga('jantar', 'gourmet', 'correr');
    m.liga('gourmet', 'exterior', 'aberta');
  }
}

/**
 * Térreo do sobrado largo. O volume da garagem passa `dx` do pavimento de cima à esquerda; a varanda de entrada avança
 * diante do hall; quartos térreos formam uma ala ao lado do estar.
 */
function terreoLargo(p: Programa, o: { xs: number; W: number; ca: number; cb: number; L: number; dx: number }): Montagem | null {
  const { xs, W, ca, cb, L } = o;
  const x0 = -o.dx;
  const xd = r4(xs + VAO);
  const yc0 = ca;
  const yc1 = r4(ca + HALL);
  const D = r4(yc1 + cb);
  const antes = r4(ca - L);
  const m = new Montagem();
  const vagas = p.garagem;
  const vao = r4(xs - x0);
  let Wg = 0;
  if (vagas > 0) {
    const alvo = vagas === 2 && vao - GARAGEM[2]! >= HALL_MINIMO ? GARAGEM[2]! : GARAGEM[1]!;
    // A sobra de largura fica com a garagem antes de alargar o hall.
    Wg = r4(Math.max(alvo, Math.min(alvo + 0.8, vao - 1.8)));
  }
  const xg = r4(x0 + Wg);
  if (xs - xg < HALL_MINIMO || xs - xg > 2.9) return null;
  // Recuo curto diante da vaga não serve a nada: a garagem vem até o plano da fachada.
  const recuoDaVaga = r4(yc1 - PROF_GARAGEM);
  const yg = recuoDaVaga < 1.2 ? 0 : recuoDaVaga;
  if (vagas > 0) m.add('garagem', Wg >= 5.4 ? 'Garagem (2 vagas)' : 'Garagem', 'garagem', ret(x0, yg, xg, yc1));
  // O hall de entrada termina no pé da escada; dali em diante a passagem é da sala.
  m.add('hall', 'Hall', 'circulacao', ret(xs, antes, xd, yc0), ret(xg, 0, xs, yc0));
  if (p.varanda) m.add('varanda', 'Varanda', 'varanda', ret(xg, -alpendreDe(xs - xg), xs, 0));
  // Diante da escada: lavabo com janela para a frente, de porta para o hall.
  if (p.lavabo) {
    if (antes < 1.3) return null;
    m.add('lavabo', 'Lavabo', 'lavabo', ret(xs, 0, xd, antes));
    m.liga('lavabo', 'hall', 'banho');
  } else if (antes > 0.05) return null;
  const xe = r4(Math.min(W, xd + 5.4));
  if (xe - xd < 3.5) return null;
  m.add('sala', 'Sala de Estar', 'sala', ret(xd, 0, xe, yc1), ret(xg, yc0, xd, yc1));
  m.liga('hall', 'sala', 'aberta');
  // Fundos: serviço, cozinha, jantar e o que sobrar vira varanda coberta ligada ao jantar.
  const ws = p.lavanderia ? 1.8 : 0;
  if (ws > 0) m.add('servico', 'Área de Serviço', 'servico', ret(x0, yc1, x0 + ws, D));
  const xk = r4(x0 + ws + limitarA(12 / cb, 2.9, 3.9));
  const xj = r4(Math.max(xk + limitarA(15 / cb, 3.2, 4.6), xd + 0.0));
  if (xj > W + 0.05 || xj - xk > 5.6) return null;
  const fimJantar = W - xj < 2.0 ? W : xj;
  if (fimJantar - xk > 5.8) return null;
  m.add('cozinha', 'Cozinha', 'cozinha', ret(x0 + ws, yc1, xk, D));
  m.add('jantar', 'Sala de Jantar', 'jantar', ret(xk, yc1, fimJantar, D));
  if (Math.min(fimJantar, xe) - Math.max(xk, xg) < 1.4) return null;
  m.liga('jantar', 'sala', 'aberta');
  if (W - fimJantar > 0.05) m.add('gourmet', 'Varanda Gourmet', 'varanda', ret(fimJantar, yc1, W, D));
  if (W - xe > 0.05) return null;
  if (p.quartosTerreo > 0) {
    const itens: Item[] = [
      { tipo: 'banho', chave: 'banho_t', nome: 'Banheiro Térreo', ...(p.suites > 0 ? { contido: true } : {}) },
      ...Array.from({ length: p.quartosTerreo }, (_, k): Item => ({ tipo: 'quarto', chave: `quarto_t${k + 1}`, nome: p.quartosTerreo === 1 ? 'Quarto Térreo' : `Quarto Térreo ${k + 1}` })),
    ];
    const cFrente = limitarA(ca, 3.2, 3.5);
    const cFundos = 3.4;
    const pronta = montarAla(m, {
      a: { itens: itens.slice(1, 2), c: cFrente },
      b: { itens: [itens[0]!, ...itens.slice(2)], c: cFundos },
      h: HALL,
      comprimento: r4(p.larguraMax - W - o.dx),
      exato: false,
      dono: p.quartosTerreo > 1 ? 'b' : 'a',
      planta: deitada(W, yc0 - cFrente),
      circulacao: 'circulacao_t',
      nomeCirculacao: 'Circulação Térreo',
    });
    if (!pronta) return null;
    m.liga('circulacao_t', 'sala', 'aberta');
  }
  ligarTerreo(m, p, 'hall', 'jantar');
  return m;
}

export function* sobradoLargo(p: Programa): Generator<Planta> {
  const L = comprimentoDoVao(p);
  const { quartos, banhos, escritorio } = itensDoPrograma(p);
  const itens: Item[] = [...quartos, ...banhos, ...(escritorio ? [escritorio] : [])];
  const extra = p.lavabo ? LAVABO : 0;
  const ca = r4(L + extra);
  const larguraTerrea = p.quartosTerreo > 0 ? 3.4 : 0;
  const Wmax = r4(p.larguraMax - larguraTerrea);
  const alvos: (number | null)[] = p.larguraFixa && p.quartosTerreo === 0 ? [Wmax, null] : [null];
  const n = itens.length;
  // Cada peça vai para a esquerda da escada, para a direita dela ou para os fundos.
  for (let codigo = 0; codigo < 3 ** n; codigo++) {
    const partes: Item[][] = [[], [], []];
    let k = codigo;
    for (const i of itens) {
      partes[k % 3]!.push(i);
      k = Math.floor(k / 3);
    }
    const [esq, dir, fundos] = partes as [Item[], Item[], Item[]];
    if (esq.length !== 1 || dir.length < 1 || dir.length > 2 || fundos.length < 1 || fundos.length > 3) continue;
    if (esq[0]!.tipo === 'banho' || dir[0]!.tipo === 'banho') continue;
    // Nos fundos, o banho social fica no meio, diante da escada.
    const banho = fundos.filter((i) => i.tipo === 'banho');
    const secos = fundos.filter((i) => i.tipo !== 'banho');
    const ordens = banho.length ? [[...secos.slice(0, 1), ...banho, ...secos.slice(1)], [...secos.slice(1), ...banho, ...secos.slice(0, 1)]] : [secos, [...secos].reverse()];
    for (const ordem of ordens) {
      for (const cb of [3.25, 3.45, 4.1]) {
        const D = r4(ca + HALL + cb);
        if (D + (p.varanda ? ALPENDRE : 0) > p.profundidadeMax + 1e-6) continue;
        const me = medidaDe(esq[0]!, ca);
        const md = dir.map((i) => medidaDe(i, ca));
        if (!me || md.some((v) => v === null)) continue;
        // Sem largura pedida: a ideal dos quartos ou a que dá ao estar embaixo a medida cheia.
        const folgado = r4(md.reduce((s, v) => s + v!.max, 0) - 0.05);
        for (const WL of new Set([me.ideal, me.min, me.max, 4.6, 5.0].map(r4))) {
          if (WL < me.min - 1e-6 || WL > me.max + 1e-6) continue;
          for (const dx of [0, 0.6, 1.2, 1.8, 2.4]) {
            for (const [alvo, terraco] of [...alvos.map((a) => (a === null ? a : r4(a - dx))), r4(WL + VAO + folgado)].flatMap((a) => [[a, 'inicio'], [a, 'fim']] as const)) {
              const sup = superiorLargo({ esq, dir, fundos: ordem, ca, cb, L, WL, W: alvo, donoFundos: true, terraco, estudo: !p.escritorio && fundos.length < 3 });
              if (!sup || sup.W + dx > Wmax + 1e-6) continue;
              const inf = terreoLargo(p, { xs: sup.xs, W: sup.W, ca, cb, L, dx });
              if (!inf) continue;
              yield {
                tipologia: 'composta-sobrado-largo',
                pavimentos: [inf.pavimento(), sup.m.pavimento()],
                escada: { vao: ret(sup.xs, ca - L, sup.xs + VAO, ca) },
              };
            }
          }
        }
      }
    }
  }
}

/** Sobrado de lote estreito: escada e banheiros numa coluna, quartos na outra, suítes nas pontas. */
export function* sobradoEstreito(p: Programa): Generator<Planta> {
  if (p.quartosTerreo > 0) return;
  const L = comprimentoDoVao(p);
  const { quartos, banhos, escritorio } = itensDoPrograma(p);
  const tetoW = Math.min(8.8, p.larguraMax);
  const Ws: number[] = p.larguraFixa ? [p.larguraMax] : [6.8, 7, 7.2, 7.6, 8, 8.4].filter((w) => w <= tetoW + 1e-6);
  for (const W of Ws) {
    if (W > 8.8 || W < 6.7) continue;
    const xa = 2.4;
    const xb = r4(xa + HALL);
    const cB = r4(W - xb);
    if (cB < 2.9) continue;
    for (const F of [3.6, 3.9, 4.2]) {
      for (const T of [3.4, 3.8, 4.1]) {
        // Frente: suíte principal (ou quarto) na largura toda, com closet e banho de frente para a lateral.
        const mestre = quartos[0]!;
        const demais = quartos.slice(1);
        const deFundo = demais.filter((q) => q.tipo === 'suite');
        if (deFundo.length > 1) continue;
        const doMeio: Item[] = [...demais.filter((q) => q.tipo === 'quarto'), ...(escritorio ? [escritorio] : [])];
        for (const wl of p.lavabo ? [1.5, 1.8] : [0]) for (const fundosComQuarto of deFundo.length ? [false] : doMeio.length > 2 ? [true] : [false, true]) {
          const meio = [...doMeio];
          const naPonta = deFundo[0] ?? (fundosComQuarto ? meio.pop() : undefined);
          const sup = new Montagem();
          const ys = F;
          const yChega = r4(ys + L);
          let yA = r4(yChega + HALL);
          const vao = ret(0, ys, 2.35, yChega);
          const xq = r4(W - 2.5);
          if (mestre.tipo === 'suite') {
            const q = sup.add(mestre.chave, mestre.nome, 'quarto', ret(0, 0, xq, F));
            q.suite = true;
            const k = sup.add(`closet_${mestre.chave}`, 'Closet', 'closet', ret(xq, 0, W, 1.75));
            k.suite = true;
            const b = sup.add(`banho_${mestre.chave}`, p.suites === 1 ? 'Banheiro Suíte' : 'Banheiro Suíte 1', 'banho', ret(xq, 1.75, W, F));
            b.suite = true;
            sup.liga(k.chave, mestre.chave, 'vao');
            sup.liga(b.chave, k.chave, 'banho');
          } else {
            sup.add(mestre.chave, mestre.nome, 'quarto', ret(0, 0, xb, F));
            sup.add('varanda_frente', 'Varanda', 'varanda', ret(xb, 0, W, F));
            sup.liga(mestre.chave, 'varanda_frente', 'correr');
            sup.liga('varanda_frente', 'exterior', 'aberta');
          }
          sup.liga(mestre.chave, 'circulacao', 'interna');
          // Coluna dos banheiros, depois da chegada da escada.
          for (const b of banhos) {
            sup.add(b.chave, b.nome, 'banho', ret(0, yA, xa, yA + 1.8));
            sup.liga(b.chave, 'circulacao', 'banho');
            yA = r4(yA + 1.8);
          }
          // Coluna dos quartos.
          let yB = F;
          let portaFinal = r4(yChega + HALL);
          const profs = meio.map((q) => (q.tipo === 'escritorio' ? 2.8 : limitarA(10.6 / cB, 2.9, 3.6)));
          // Diferença pequena entre as duas colunas some nos quartos.
          const falta = yA - F - profs.reduce((s, v) => s + v, 0);
          const cadaUm = meio.length && falta > 0 && falta / meio.length <= 0.8 ? falta / meio.length : 0;
          for (const [k, q] of meio.entries()) {
            const prof = r4(profs[k]! + cadaUm);
            sup.add(q.chave, q.nome, q.tipo === 'escritorio' ? 'escritorio' : 'quarto', ret(xb, yB, W, yB + prof));
            sup.liga(q.chave, 'circulacao', 'interna');
            portaFinal = Math.max(portaFinal, r4(yB + 1.1));
            yB = r4(yB + prof);
          }
          if (banhos.length) portaFinal = Math.max(portaFinal, r4(yA - 0.7));
          let fim = Math.max(yA, yB);
          if (Math.abs(yA - yB) > 0.05) {
            if (yA > yB && meio.length) {
              const falta = r4(yA - yB);
              if (falta <= 0.9) {
                const ultimo = sup.comodos.find((c) => c.chave === meio[meio.length - 1]!.chave)!;
                ultimo.rets = ultimo.rets.map((r) => (Math.abs(r.y1 - yB) < 0.01 ? ret(r.x0, r.y0, r.x1, yA) : r));
              } else if (falta >= 2) {
                salaDeCima(sup, ret(xb, yB, W, yA));
                portaFinal = yA;
              } else continue;
            } else if (yA > yB) {
              salaDeCima(sup, ret(xb, yB, W, yA));
            } else {
              const falta = r4(yB - yA);
              if (falta < 1.6 && naPonta) {
                const b = banhos.length ? sup.comodos.find((c) => c.chave === banhos[banhos.length - 1]!.chave)! : null;
                if (!b || falta > 0.7) continue;
                b.rets = b.rets.map((r) => (Math.abs(r.y1 - yA) < 0.01 ? ret(r.x0, r.y0, r.x1, yB) : r));
              } else if (falta >= 1.6) {
                // Banheiro da suíte dos fundos sobe para a coluna dos molhados.
                if (naPonta?.tipo !== 'suite') continue;
              } else continue;
            }
            fim = Math.max(yA, yB);
          }
          sup.add('circulacao', 'Circulação', 'circulacao', vao, ret(2.35, ys, xb, yChega), ret(0, yChega, xb, yChega + HALL));
          if (naPonta) {
            sup.add('circulacao', 'Circulação', 'circulacao', ret(xa, yChega + HALL, xb, fim));
            const topo = r4(fim + T);
            if (naPonta.tipo === 'suite') {
              const base = yA < fim - 0.05 ? yA : fim;
              const q = sup.add(naPonta.chave, naPonta.nome, 'quarto', ret(xa, fim, W, topo));
              q.suite = true;
              const yBanho = r4(topo - 1.75);
              const b = sup.add(`banho_${naPonta.chave}`, naPonta.nome.replace('Suíte', 'Banheiro Suíte'), 'banho', ret(0, yBanho, xa, topo));
              b.suite = true;
              if (yBanho - base < 1.4) continue;
              const k = sup.add(`closet_${naPonta.chave}`, `Closet ${naPonta.nome.match(/\d+/)?.[0] ?? ''}`.trim(), 'closet', ret(0, base, xa, yBanho));
              k.suite = true;
              sup.liga(k.chave, naPonta.chave, 'vao');
              sup.liga(b.chave, k.chave, 'banho');
            } else {
              sup.add(naPonta.chave, naPonta.nome, 'quarto', ret(Math.max(0, r4(W - 4.4)) < 0.6 ? 0 : r4(W - 4.4), fim, W, topo));
              if (W - 4.4 >= 1.6) {
                sup.add('varanda_fundos', 'Varanda', 'varanda', ret(0, fim, r4(W - 4.4), topo));
                sup.liga(naPonta.chave, 'varanda_fundos', 'correr');
                sup.liga('varanda_fundos', 'exterior', 'aberta');
              }
            }
            sup.liga(naPonta.chave, 'circulacao', 'interna');
            fim = topo;
          } else {
            const topoHall = Math.min(fim, Math.max(portaFinal, r4(yChega + HALL)));
            if (topoHall > yChega + HALL + 0.05) sup.add('circulacao', 'Circulação', 'circulacao', ret(xa, yChega + HALL, xb, fim));
          }
          // ---- térreo: garagem à direita, entrada à esquerda, estar e jantar abertos para os fundos.
          const inf = new Montagem();
          const comGaragem = p.garagem > 0;
          const xg = r4(Math.min(xb + 0.1, W - 3.2));
          if (comGaragem && xg < xa + 1.2) continue;
          const Pv = p.varanda ? 1.75 : 0;
          const xe = comGaragem ? xg : xb;
          if (comGaragem) inf.add('garagem', 'Garagem', 'garagem', ret(xg, 0, W, PROF_GARAGEM));
          if (Pv > 0) inf.add('varanda', 'Varanda', 'varanda', ret(0, 0, xe, Pv));
          const comLavabo = p.lavabo;
          inf.add('hall', 'Hall', 'circulacao', ret(comLavabo ? wl : 0, Pv, xe, ys), ret(0, ys, xe, yChega));
          if (comLavabo) {
            inf.add('lavabo', 'Lavabo', 'lavabo', ret(0, Pv, wl, ys));
            inf.liga('lavabo', 'hall', 'banho');
          }
          const yCol = comGaragem ? PROF_GARAGEM : ys;
          const x0k = xe;
          const yJ = yChega;
          // Sem lavanderia no programa, a faixa vira despensa quando a cozinha ficaria comprida demais.
          const profServ = p.lavanderia ? 2.1 : yJ + 3.6 - yCol > 4.6 ? 1.6 : 0;
          if (p.lavanderia) inf.add('servico', 'Área de Serviço', 'servico', ret(x0k, yCol, W, yCol + profServ));
          else if (profServ > 0) inf.add('despensa', 'Despensa', 'despensa', ret(x0k, yCol, W, yCol + profServ));
          const yk0 = r4(yCol + profServ);
          const yk1 = r4(Math.max(yk0 + limitarA(11.5 / (W - x0k), 3.0, 3.8), yJ + 3.6));
          if (yk1 - yk0 > 4.8) continue;
          inf.add('cozinha', 'Cozinha', 'cozinha', ret(x0k, yk0, W, yk1));
          if (!comGaragem) inf.add('hall', 'Hall', 'circulacao', ret(x0k, Pv, W, yCol));
          // Estar com a medida dos móveis; o que o andar de cima avançar além dele cobre a varanda dos fundos.
          const pedida = r4(Math.max(fim, yk1 + (T > 4 ? 4.2 : 3.7)));
          const Dterreo = p.varanda && pedida - yk1 > ESTAR_FUNDO + 0.6 ? r4(yk1 + ESTAR_FUNDO) : pedida;
          if (Dterreo > p.profundidadeMax + 1e-6 || Dterreo - yk1 > 5.2 || !comGaragem) continue;
          inf.add('jantar', 'Sala de Jantar', 'jantar', ret(0, yJ, x0k, yk1));
          inf.add('sala', 'Sala de Estar', 'sala', ret(0, yk1, W, Dterreo));
          if (yk1 - yJ < 2.9) continue;
          inf.liga('jantar', 'hall', 'aberta');
          inf.liga('jantar', 'sala', 'aberta');
          if (p.varanda && p.profundidadeMax - Dterreo >= 2.4) {
            inf.add('gourmet', 'Varanda Gourmet', 'varanda', ret(0, Dterreo, W, Math.abs(fim - Dterreo - 2.4) < 0.5 ? fim : Dterreo + 2.4));
            inf.liga('sala', 'gourmet', 'correr');
            inf.liga('gourmet', 'exterior', 'aberta');
          }
          if (Dterreo - fim > 0.05) {
            // O estar dos fundos passa do andar de cima: laje sobre ele, terraço quando há largura.
            const vizinho = naPonta?.chave ?? (sup.tem('estar_intimo') ? 'estar_intimo' : meio[meio.length - 1]?.chave);
            if (vizinho && Dterreo - fim >= 1.5) {
              sup.add('varanda_laje', 'Varanda', 'varanda', ret(xa, fim, W, Math.min(Dterreo, fim + 2.4)));
              sup.liga(vizinho, 'varanda_laje', 'correr');
              sup.liga('varanda_laje', 'exterior', 'aberta');
            }
          }
          const ligacoes = inf.ligacoes;
          inf.ligacoes = [];
          ligarTerreo(inf, p, 'hall', 'jantar');
          inf.ligacoes = [...ligacoes, ...inf.ligacoes.filter((l) => !(l.a === 'jantar' && l.b === 'gourmet') && !(l.a === 'gourmet'))];
          yield { tipologia: 'composta-sobrado-estreito', pavimentos: [inf.pavimento(), sup.pavimento()], escada: { vao } };
        }
      }
    }
  }
}

/** Casa de dois pavimentos em pouco terreno: um dormitório em cima, escada na lateral, com o pé e a chegada nos fundos. */
export function* sobradoMinimo(p: Programa): Generator<Planta> {
  if (p.quartos !== 1 || p.garagem > 0 || p.quartosTerreo > 0 || p.escritorio) return;
  const L = comprimentoDoVao(p);
  const { quartos, banhos } = itensDoPrograma(p);
  const q = quartos[0]!;
  const Ws = p.larguraFixa ? [p.larguraMax] : [6.8, 7.2, 7.6].filter((w) => w <= p.larguraMax + 1e-6);
  for (const W of Ws) {
    if (W < 6.4 || W > 8.2) continue;
    for (const alvo of new Set([8.4, 8.6, 9, 9.4, p.profundidadeMax].map((d) => Math.min(d, p.profundidadeMax)))) {
      for (const chegada of [1.2, HALL]) {
        const D = alvo;
        const yChega = r4(D - chegada);
        const ys = r4(yChega - L);
        if (ys < 3.6 || ys > 4.8) continue;
        const vao: Ret = ret(0, ys, VAO, yChega);
        const xh = r4(VAO + 1.2);
        const inf = new Montagem();
        // Frente: estar e jantar lado a lado, com a varanda de entrada recortada na ponta oposta à escada.
        const Pv = p.varanda ? 1.55 : 0;
        const xe = r4(W - 2.3);
        if (Pv > 0) {
          inf.add('varanda', 'Varanda', 'varanda', ret(xe, 0, W, Pv));
          inf.add('sala', 'Sala de Estar e Jantar', 'sala', ret(0, 0, xe, Pv), ret(0, Pv, W, ys));
        } else inf.add('sala', 'Sala de Estar e Jantar', 'sala', ret(0, 0, W, ys));
        // Ao lado da escada a sala segue até o hall dos fundos, onde ficam o pé dela e o lavabo.
        inf.add('sala', 'Sala de Estar e Jantar', 'sala', ret(VAO, ys, xh, yChega));
        inf.add('hall', 'Hall', 'circulacao', vao, ret(0, yChega, xh, D));
        inf.liga('hall', 'sala', 'aberta');
        // Fundos: cozinha aberta para a passagem; lavabo e serviço na última faixa, com janela.
        const faixa = p.lavabo || p.lavanderia ? 1.7 : 0;
        const yk = r4(D - faixa);
        if (yk - ys < 2.5) continue;
        inf.add('cozinha', 'Cozinha', 'cozinha', ret(xh, ys, W, yk));
        const xl = p.lavabo ? r4(xh + 1.45) : xh;
        if (p.lavabo) {
          inf.add('lavabo', 'Lavabo', 'lavabo', ret(xh, yk, xl, D));
          inf.liga('lavabo', 'hall', 'banho');
        }
        if (faixa > 0) inf.add(p.lavanderia ? 'servico' : 'cozinha', p.lavanderia ? 'Área de Serviço' : 'Cozinha', p.lavanderia ? 'servico' : 'cozinha', ret(xl, yk, W, D));
        ligarTerreo(inf, p, 'sala', 'sala');
        inf.ligacoes.push({ a: 'sala', b: 'exterior', tipo: 'correr', opcional: true });

        for (const Fv of p.varanda ? [1.55, 2] : [0]) {
          const m = new Montagem();
          const suite = q.tipo === 'suite';
          if (Fv > 0) {
            m.add('varanda_sup', 'Varanda', 'varanda', ret(0, 0, W, Fv));
            m.liga(q.chave, 'varanda_sup', 'correr');
            m.liga('varanda_sup', 'exterior', 'aberta');
          }
          const yq = r4(D - 1.8);
          m.add(q.chave, q.nome, 'quarto', ret(VAO, Fv, W, yq));
          const closet = m.add(`closet_${q.chave}`, 'Closet', 'closet', ret(0, Fv, VAO, ys));
          m.liga(closet.chave, q.chave, 'vao');
          m.liga(q.chave, 'circulacao', 'interna');
          m.add('circulacao', 'Circulação', 'circulacao', vao, ret(VAO, yq, xh, D), ret(0, yChega, VAO, D));
          const banho = suite
            ? m.add(`banho_${q.chave}`, 'Banheiro Suíte', 'banho', ret(xh, yq, W, D))
            : m.add(banhos[0]!.chave, banhos[0]!.nome, 'banho', ret(xh, yq, W, D));
          closet.suite = true;
          if (suite) {
            banho.suite = true;
            m.comodos.find((c) => c.chave === q.chave)!.suite = true;
          }
          m.liga(banho.chave, suite ? q.chave : 'circulacao', 'banho');
          yield {
            tipologia: 'composta-sobrado-minimo',
            pavimentos: [structuredClone(inf.pavimento()), m.pavimento()],
            escada: { vao: { ...vao } },
          };
        }
      }
    }
  }
}
