/**
 * Sobrados de hall curto. A escada ocupa uma baia e o superior se distribui em volta de um patamar pequeno:
 * - `central`: a escada fica na faixa da frente, entre dois cômodos que ocupam toda a profundidade dela; o hall corre
 *   sobre a escada e os cômodos dos fundos encostam nele. Lotes médios e largos (e estreitos com um cômodo na frente).
 * - `meio`: lotes estreitos e fundos. Dois cômodos na frente, dois nos fundos e, entre eles, a escada com um corredor
 *   curto e uma coluna de banheiros.
 * Todos os quartos saem retangulares ou quase, sem cauda de corredor.
 */

import { cabeQuadrado, SALA_LIVRE } from '@hestia/model';
import { LARGURA_VAO_ESCADA } from './bloco.ts';
import { H, LARG_GARAGEM, Montagem, ligarServico } from './montagem.ts';
import { r4, ret, subtrair, type Planta, type Programa, type Ret } from './tipos.ts';

const WS = LARGURA_VAO_ESCADA;
const BANHO_AO_LADO = 1.75;
const PROF_BANHO = 2.5;
/** Comprimento de um closet de largura de banheiro antes de virar um tubo. */
const CLOSET_MAXIMO = 3.1;
/** Área (m²) a partir da qual o estar ao redor da escada se divide em estar e jantar. */
const SALA_QUE_SE_DIVIDE = 40;
const PROF_GARAGEM = 5.2;
const PROF_PORCH = 1.6;
const DENTE = 0.35;
const PROF_LAVABO = 2.4;
/** Parede comum que uma porta pede, com os cantos. */
const PASSO_PORTA = 1.3;
const FRESTA = 0.1;
/** Folga que um cômodo dos fundos aceita além do máximo para não sobrar retalho. */
const FOLGA_EXTRA = 0.6;
/** Retalho atrás da escada até este comprimento fica na própria baia. */
const RETALHO_DA_BAIA = 0.8;
const AREA_MIN_QUARTO = 9.9;
const AREA_MAX_QUARTO = 25;
const PROPORCAO_DA_PRINCIPAL = 1.35;
const RECUO_MINIMO = 1.2;

interface Item {
  chave: string;
  nome: string;
  tipo: 'suite' | 'quarto' | 'banho' | 'escritorio';
}

function itensDoSuperior(p: Programa): Item[] {
  const itens: Item[] = [];
  for (let i = 1; i <= p.quartos; i++) {
    const suite = i <= p.suites;
    const nome = suite ? (p.suites === 1 ? 'Suíte Master' : i === 1 ? 'Suíte 1 (Master)' : `Suíte ${i}`) : p.quartos === 1 ? 'Quarto' : `Quarto ${i}`;
    itens.push({ chave: `quarto_${i}`, nome, tipo: suite ? 'suite' : 'quarto' });
  }
  const sociais = Math.max(p.quartos > p.suites ? 1 : 0, p.banheiros - p.suites);
  for (let i = 1; i <= sociais; i++) itens.push({ chave: `banho_${i}`, nome: sociais === 1 ? 'Banheiro Social' : `Banheiro ${i}`, tipo: 'banho' });
  if (p.escritorio) itens.push({ chave: 'escritorio', nome: 'Escritório', tipo: 'escritorio' });
  return itens;
}

const nomeDoBanho = (nome: string): string => nome.replace(/^Suíte/, 'Banheiro Suíte');
const eQuarto = (i: Item): boolean => i.tipo === 'suite' || i.tipo === 'quarto';

/** Largura mínima e máxima de um cômodo numa faixa de profundidade `prof` (suíte com banho ao lado). */
function limites(i: Item, prof: number): [number, number] {
  // Banheiro fundo pede mais largura, para não virar um tubo.
  if (i.tipo === 'banho') return [r4(Math.max(1.6, prof / 1.85)), r4(Math.max(2.1, prof / 1.85 + 0.3))];
  if (i.tipo === 'escritorio') return [2.4, 3.6];
  const quarto = Math.max(2.75, AREA_MIN_QUARTO / prof, prof / 1.85);
  const teto = Math.max(quarto, Math.min(4.6, prof * 1.85, AREA_MAX_QUARTO / prof));
  return i.tipo === 'suite' ? [r4(quarto + BANHO_AO_LADO), r4(teto + BANHO_AO_LADO)] : [r4(quarto), r4(teto)];
}

/** Banheiro de suíte na lateral do retângulo, com closet no que sobrar da profundidade. */
function suiteComBanhoAoLado(m: Montagem, i: Item, r: Ret, banhoNaEsquerda: boolean, fachadaEmBaixo: boolean): void {
  const xb = banhoNaEsquerda ? r.x0 + BANHO_AO_LADO : r.x1 - BANHO_AO_LADO;
  const q = m.add(i.chave, i.nome, 'quarto', banhoNaEsquerda ? ret(xb, r.y0, r.x1, r.y1) : ret(r.x0, r.y0, xb, r.y1));
  q.suite = true;
  const [bx0, bx1] = banhoNaEsquerda ? [r.x0, xb] : [xb, r.x1];
  const prof = r.y1 - r.y0;
  const sobra = prof - PROF_BANHO;
  // Closet comprido demais vira corredor: o que passa disso fica no banheiro.
  const profBanho = sobra >= 1.1 ? Math.max(PROF_BANHO, r4(prof - CLOSET_MAXIMO)) : prof;
  const chave = `banho_${i.chave}`;
  const banho = m.add(chave, nomeDoBanho(i.nome), 'banho', fachadaEmBaixo ? ret(bx0, r.y0, bx1, r.y0 + profBanho) : ret(bx0, r.y1 - profBanho, bx1, r.y1));
  banho.suite = true;
  if (profBanho < prof) {
    const chaveCloset = `closet_${i.chave}`;
    const closet = m.add(chaveCloset, i.chave === 'quarto_1' ? 'Closet' : `Closet ${i.chave.slice(-1)}`, 'closet', fachadaEmBaixo ? ret(bx0, r.y0 + profBanho, bx1, r.y1) : ret(bx0, r.y0, bx1, r.y1 - profBanho));
    closet.suite = true;
    m.liga(chaveCloset, i.chave, 'vao', 'centro');
    m.liga(chave, chaveCloset, 'banho');
  } else m.liga(chave, i.chave, 'banho');
}

/** Lado da escada sem cômodo pedido: estar íntimo aberto para o hall. */
function estarIntimo(m: Montagem, ...rets: Ret[]): void {
  m.add(m.tem('estar_intimo') ? 'estar_intimo_2' : 'estar_intimo', 'Estar Íntimo', 'sala', ...rets);
  m.liga(m.tem('estar_intimo_2') ? 'estar_intimo_2' : 'estar_intimo', 'circulacao', 'aberta');
}

function comodoSimples(m: Montagem, i: Item, r: Ret): void {
  const c = m.add(i.chave, i.nome, i.tipo === 'banho' ? 'banho' : i.tipo === 'escritorio' ? 'escritorio' : 'quarto', r);
  if (i.tipo === 'suite') c.suite = true;
}

const area = (rets: readonly Ret[]): number => rets.reduce((s, r) => s + (r.x1 - r.x0) * (r.y1 - r.y0), 0);

/** Nenhum quarto passa do teto nem fica bem maior que a suíte principal (o trecho do hall entra na conta). */
function quartosProporcionais(m: Montagem): boolean {
  const mestre = m.comodos.find((c) => c.chave === 'quarto_1' && c.suite);
  return m.comodos.every((c) => c.uso !== 'quarto' || (area(c.rets) <= AREA_MAX_QUARTO + 0.01 && (!mestre || c.suite || area(c.rets) <= area(mestre.rets) * PROPORCAO_DA_PRINCIPAL)));
}

/**
 * Quarto da frente grande demais (a baia da escada pede profundidade): a parte junto à fachada vira varanda dele.
 * Devolve `false` quando nem assim o quarto fica proporcional.
 */
function recuarQuartos(m: Montagem): boolean {
  const mestre = m.comodos.find((c) => c.chave === 'quarto_1' && c.suite);
  for (const c of [...m.comodos]) {
    if (c.uso !== 'quarto' || c.suite) continue;
    const limite = Math.min(AREA_MAX_QUARTO, mestre ? area(mestre.rets) * PROPORCAO_DA_PRINCIPAL : AREA_MAX_QUARTO);
    const sobra = area(c.rets) - limite;
    if (sobra <= 0.01) continue;
    const frente = c.rets.filter((r) => r.y0 < 0.01);
    const largura = frente.reduce((s, r) => s + r.x1 - r.x0, 0);
    if (largura < 0.05) return false;
    const corte = r4(Math.max(RECUO_MINIMO, Math.ceil((sobra / largura) * 20) / 20));
    const fundoRestante = Math.max(...c.rets.map((r) => r.y1)) - corte;
    if (fundoRestante < 2.75 || frente.some((r) => r.y1 - corte < 0.05) || area(c.rets) - corte * largura < AREA_MIN_QUARTO) return false;
    const chave = `varanda_${c.chave}`;
    // O nome não repete o do quarto: ela é área aberta, não dormitório.
    const sacada = m.add(chave, 'Varanda da Frente', 'varanda', ...frente.map((r) => ret(r.x0, 0, r.x1, corte)));
    // A sacada da frente que já abria para o quarto passa a fazer parte desta: recuado, ele não a alcançaria.
    for (const antiga of m.ligacoes.filter((l) => l.a === c.chave && (l.b === 'varanda_pe' || l.b === 'varanda_banho')).map((l) => l.b)) {
      sacada.rets.push(...m.comodos.find((x) => x.chave === antiga)!.rets);
      m.comodos = m.comodos.filter((x) => x.chave !== antiga);
      m.ligacoes = m.ligacoes.filter((l) => l.a !== antiga && l.b !== antiga);
    }
    c.rets = c.rets.map((r) => (r.y0 < 0.01 ? ret(r.x0, corte, r.x1, r.y1) : r));
    m.liga(c.chave, chave, 'correr');
    m.liga(chave, 'exterior', 'aberta');
  }
  const daFrente = m.comodos.filter((c) => c.nome === 'Varanda da Frente');
  if (daFrente.length > 1) daFrente.forEach((c, k) => (c.nome = `Varanda da Frente ${k + 1}`));
  return true;
}

interface Central {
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

/** Faixa dos fundos do térreo: serviço, cozinha, lavabo, quartos térreos, jantar e varanda. */
function fundosDoTerreo(p: Programa, m: Montagem, W: number, yh: number, yH: number, D: number, comLavabo: boolean): boolean {
  const fundo = D - yH;
  const quartos = p.quartosTerreo;
  let x = 0;
  if (p.lavanderia) {
    m.add('servico', 'Área de Serviço', 'servico', ret(0, yH, 1.7, D));
    x = 1.7;
  }
  // Sem sobra para despensa, o lavabo vai até o fundo e alarga para não virar um tubo.
  const larguraLavabo = fundo - 2.4 < 1.2 ? r4(Math.max(1.4, fundo / 1.85)) : 1.4;
  const reservado = (comLavabo ? larguraLavabo : 0) + (quartos > 0 ? quartos * 2.75 + 1.7 : 0);
  const paraCozinha = W - x - reservado;
  if (paraCozinha < 2.4) return false;
  // Com quartos no térreo a cozinha fica com a folga que não dá uma varanda usável.
  const larguraQuarto = quartos > 0 ? Math.max(2.75, Math.min(3.9, (W - x - 1.7 - 2.6) / quartos)) : 0;
  const folgaCozinha = W - x - (comLavabo ? larguraLavabo : 0) - 1.7 - quartos * larguraQuarto;
  const Wk = r4(quartos > 0 ? (folgaCozinha >= 3.6 + 1.6 ? 3.6 : folgaCozinha) : paraCozinha >= 6.8 ? 4.2 : paraCozinha >= 5.2 ? paraCozinha - 2.6 : paraCozinha);
  m.add('cozinha', 'Cozinha', 'cozinha', ret(x, yH, x + Wk, D));
  ligarServico(m);
  m.liga('cozinha', 'sala', p.cozinhaIntegrada ? 'aberta' : 'vao');
  x = r4(x + Wk);
  const prof = Math.min(fundo, 2.4);
  const comDespensa = comLavabo && fundo - prof >= 1.2;
  // Com despensa atrás, o lavabo só tem janela se ficar na ponta, contra a parede lateral.
  const lavaboNaPonta = comDespensa && quartos === 0 && W - x - larguraLavabo <= 6;
  const fim = lavaboNaPonta ? r4(W - larguraLavabo) : W;
  if (comLavabo) {
    const em = lavaboNaPonta ? fim : x;
    m.add('lavabo', 'Lavabo', 'lavabo', ret(em, yH, em + larguraLavabo, yH + prof));
    // Atrás do lavabo fica a despensa, não um braço da cozinha.
    if (comDespensa) m.add('despensa', 'Despensa', 'despensa', ret(em, yH + prof, em + larguraLavabo, D));
    else if (fundo - prof > 0.05) m.add('lavabo', 'Lavabo', 'lavabo', ret(x, yH + prof, x + larguraLavabo, D));
    if (comDespensa && !lavaboNaPonta) m.liga('despensa', 'cozinha', 'interna');
    if (!lavaboNaPonta) x = r4(x + larguraLavabo);
  }
  if (quartos > 0) {
    const inicio = x;
    const largura = larguraQuarto;
    for (let i = 1; i <= quartos; i++) {
      const chave = `quarto_t${i}`;
      // O banheiro vem antes do primeiro quarto: o último quarto fica livre para a varanda dos fundos.
      if (i === 1) {
        m.add('banho_t', 'Banheiro Térreo', 'banho', ret(x, yH, x + 1.7, D));
        m.liga('banho_t', 'circulacao_t', 'banho');
        x = r4(x + 1.7);
      }
      m.add(chave, quartos === 1 ? 'Quarto Térreo' : `Quarto Térreo ${i}`, 'quarto', ret(x, yH, x + largura, D));
      m.liga(chave, 'circulacao_t', 'interna');
      x = r4(x + largura);
    }
    if (W - x > 0.05) {
      if (W - x >= 1.6) {
        m.add('jardim_fundos', 'Varanda dos Fundos', 'varanda', ret(x, yH, W, D));
        m.liga(`quarto_t${quartos}`, 'jardim_fundos', 'correr');
        m.liga('jardim_fundos', 'exterior', 'aberta');
      } else return false;
    }
    // O hall vai só da primeira à última porta: o resto da faixa continua sala.
    const portas = m.comodos.filter((c) => c.chave === 'banho_t' || c.chave.startsWith('quarto_t')).map((c) => c.rets[0]!);
    const de = Math.max(inicio, Math.min(...portas.map((r) => r.x1)) - PASSO_PORTA);
    const ate = Math.min(W, Math.max(...portas.map((r) => r.x0)) + PASSO_PORTA);
    m.add('circulacao_t', 'Circulação Térreo', 'circulacao', ret(de, yh, ate, yH));
    m.liga('circulacao_t', 'sala', 'aberta');
    return true;
  }
  const resto = fim - x;
  if (resto <= 0.05 || resto < 2.4) {
    if (resto > 0.05) m.add('cozinha', 'Cozinha', 'cozinha', ret(x, yH, fim, D));
    if (lavaboNaPonta) m.liga('despensa', 'cozinha', 'interna');
    return true;
  }
  const larguraJantar = resto > 6 ? 4.4 : resto;
  m.add('jantar', 'Sala de Jantar', 'jantar', ret(x, yH, x + larguraJantar, D));
  m.liga('jantar', 'sala', 'aberta');
  if (lavaboNaPonta) m.liga('despensa', 'jantar', 'interna');
  if (resto - larguraJantar > 0.05) {
    m.add('gourmet_fundos', 'Varanda Gourmet', 'varanda', ret(x + larguraJantar, yH, fim, D));
    m.liga('jantar', 'gourmet_fundos', 'correr');
    m.liga('gourmet_fundos', 'exterior', 'aberta');
  }
  return true;
}

/** Entrada, garagem e varanda da frente. */
function ligarFrente(m: Montagem, p: Programa, vagas: number, xv0: number, xv1: number): void {
  if (p.lavabo) m.liga('lavabo', 'sala', 'banho');
  if (vagas > 0) {
    m.liga('sala', 'garagem', 'interna');
    m.liga('garagem', 'exterior', 'aberta');
  }
  if (p.varanda && xv1 - xv0 >= 1.5) {
    m.add('varanda', 'Varanda', 'varanda', ret(xv0, -PROF_PORCH, xv1, 0));
    m.liga('sala', 'varanda', 'entrada');
    m.liga('varanda', 'exterior', 'aberta');
  } else m.liga('sala', 'exterior', 'entrada');
}

function terreoCentral(p: Programa, vagas: number, c: Central): Montagem | null {
  const { W, yh, L, xs } = c;
  const yH = r4(yh + H);
  const D = r4(yH + c.fundo);
  const antes = r4(yh - L);
  const Wg = LARG_GARAGEM[vagas]!;
  // A garagem vai até a faixa dos fundos, para se entrar na cozinha ou no serviço sem passar pela sala. Com quartos
  // no térreo entre elas fica o corredor deles.
  const Gd = p.quartosTerreo > 0 ? yh : yH;
  let gx0 = 0;
  if (vagas > 0) {
    if (Gd < 4.85) return null;
    if (W - Wg >= xs + WS - 1e-6) gx0 = r4(W - Wg);
    else if (xs >= Wg - 1e-6) gx0 = 0;
    else return null;
  }
  const gx1 = r4(gx0 + Wg);
  const m = new Montagem();
  if (vagas > 0) m.add('garagem', vagas === 2 ? 'Garagem (2 vagas)' : 'Garagem', 'garagem', ret(gx0, 0, gx1, Gd));
  const lavaboNaFrente = p.lavabo && antes >= 1.5;
  let base: Ret[] = [ret(0, 0, W, yH)];
  const tirar = (r: Ret): void => {
    base = base.flatMap((q) => {
      if (q.x1 <= r.x0 || q.x0 >= r.x1 || q.y1 <= r.y0 || q.y0 >= r.y1) return [q];
      const x0 = Math.max(q.x0, r.x0);
      const x1 = Math.min(q.x1, r.x1);
      return [ret(q.x0, q.y0, x0, q.y1), ret(x1, q.y0, q.x1, q.y1), ret(x0, q.y0, x1, r.y0), ret(x0, r.y1, x1, q.y1)].filter((s) => s.x1 - s.x0 > 0.05 && s.y1 - s.y0 > 0.05);
    });
  };
  if (vagas > 0) tirar(ret(gx0, 0, gx1, Gd));
  if (lavaboNaFrente) {
    // Só o comprimento de um lavabo: o resto da baia continua sala.
    const prof = Math.min(antes, PROF_LAVABO);
    m.add('lavabo', 'Lavabo', 'lavabo', ret(xs, 0, xs + 1.5, prof));
    tirar(ret(xs, 0, xs + 1.5, prof));
  }
  // Retalho estreito entre a garagem e a parede vira parte da garagem.
  base = base.filter((q) => q.x1 - q.x0 > 0.3 || q.y0 >= Gd - 0.01);
  m.add('sala', p.quartosTerreo > 0 ? 'Sala de Estar e Jantar' : 'Sala de Estar', 'sala', ...base);
  if (!fundosDoTerreo(p, m, W, yh, yH, D, p.lavabo && !lavaboNaFrente)) return null;
  // Garagem à direita: a cozinha e o serviço ficam sobre ela e o jantar ou os quartos sobre a sala.
  if (vagas > 0 && gx0 > 0) {
    for (const x of m.comodos) if (x.chave === 'circulacao_t' || (x.rets.length > 0 && x.rets.every((r) => r.y0 >= yH - 0.01))) x.rets = x.rets.map((r) => ret(W - r.x1, r.y0, W - r.x0, r.y1));
  }
  // Sala sem espaço de estar fora da projeção da escada não serve: outra posição da escada é tentada.
  const sala = m.comodos.find((x) => x.chave === 'sala');
  const escada = ret(xs, yh - L, xs + WS, yh);
  if (!sala || !cabeQuadrado(sala.rets, [escada], SALA_LIVRE)) return null;
  const hallT = m.comodos.find((x) => x.chave === 'circulacao_t');
  const cozinha = m.comodos.find((x) => x.chave === 'cozinha')!;
  // O corredor dos quartos térreos se estende até a cozinha e até a garagem.
  if (hallT) {
    const porta = PASSO_PORTA + FRESTA;
    const alvos: [number, number][] = [[cozinha.rets[0]!.x0, cozinha.rets[0]!.x1], ...(vagas > 0 ? ([[gx0, gx1]] as [number, number][]) : [])];
    let { x0, x1 } = hallT.rets[0]!;
    for (const [de, ate] of alvos) {
      x1 = Math.max(x1, Math.min(W, de + porta));
      x0 = Math.min(x0, Math.max(0, ate - porta));
    }
    hallT.rets = [ret(x0, yh, x1, yH)];
  }
  // A garagem abre para o corredor dos quartos térreos; sem eles, para a cozinha ou o serviço.
  const sobre = (rets: readonly Ret[], linha: number): boolean => rets.some((r) => Math.abs(r.y0 - linha) < 0.01 && Math.min(r.x1, gx1) - Math.max(r.x0, gx0) >= PASSO_PORTA - 1e-6);
  const porta = vagas > 0 ? (hallT ? ['circulacao_t'] : ['cozinha', 'servico']).find((k) => m.comodos.some((c) => c.chave === k && sobre(c.rets, Gd))) : undefined;
  if (vagas > 0 && !porta) return null;
  if (hallT) {
    for (const r of hallT.rets) sala.rets = subtrair(sala.rets, r);
    // Pedaço de sala que o hall separou do resto passa a ser hall.
    const toca = (a: Ret, b: Ret): boolean => {
      const dx = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
      const dy = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
      return (dx >= -0.01 && dy >= 0.5) || (dy >= -0.01 && dx >= 0.5);
    };
    const principal = new Set<Ret>([...sala.rets].sort((a, b) => (b.x1 - b.x0) * (b.y1 - b.y0) - (a.x1 - a.x0) * (a.y1 - a.y0)).slice(0, 1));
    for (let volta = 0; volta < sala.rets.length; volta++) {
      for (const r of sala.rets) if ([...principal].some((q) => toca(r, q))) principal.add(r);
    }
    hallT.rets.push(...sala.rets.filter((r) => !principal.has(r)));
    sala.rets = sala.rets.filter((r) => principal.has(r));
  }
  // Cozinha que não encosta na sala (sobre a garagem, com quartos no térreo) abre para o corredor deles.
  const encosta = (rets: readonly Ret[]): boolean => rets.some((r) => Math.abs(r.y1 - yH) < 0.01 && cozinha.rets.some((c) => Math.abs(c.y0 - yH) < 0.01 && Math.min(r.x1, c.x1) - Math.max(r.x0, c.x0) >= PASSO_PORTA));
  if (hallT && !encosta(m.comodos.find((x) => x.chave === 'sala')!.rets) && encosta(hallT.rets)) {
    m.ligacoes = m.ligacoes.filter((l) => !(l.a === 'cozinha' && l.b === 'sala'));
    m.liga('cozinha', 'circulacao_t', 'vao');
  }
  dividirEstar(m, p, W, yH, xs);
  // Entrada pelo maior pano livre da frente.
  const livres: [number, number][] = vagas > 0 ? (gx0 > 0 ? [[0, gx0]] : [[gx1, W]]) : [[0, W]];
  const [f0, f1] = livres[0]!;
  const vx0 = Math.abs(f0 - xs) < 0.01 || f1 <= xs + WS ? f0 : Math.max(f0, xs + WS);
  // A varanda termina num canto de parede: é junto dele que fica a porta de entrada.
  const porch: [number, number] = f1 - vx0 >= 2 ? [r4(Math.max(vx0, f1 - 3.6)), f1] : [f0, f1];
  ligarFrente(m, p, vagas, porch[0], porch[1]);
  // A porta de entrada fica junto do canto em que a varanda termina.
  const entrada = m.ligacoes.find((l) => l.a === 'sala' && l.b === 'varanda' && l.tipo === 'entrada');
  if (entrada) entrada.alinhamento = 'fim';
  if (porta) {
    // Uma porta só entre casa e garagem, pela cozinha: na sala ela disputaria o canto da porta de entrada.
    m.ligacoes = m.ligacoes.filter((l) => !(l.a === 'sala' && l.b === 'garagem'));
    m.liga(porta, 'garagem', 'interna');
  }
  return m;
}

/**
 * Estar grande com a escada no meio: o lado junto da cozinha vira a sala de jantar, e a parede entre os dois
 * encosta a escada.
 */
function dividirEstar(m: Montagem, p: Programa, W: number, yH: number, xs: number): void {
  const sala = m.comodos.find((x) => x.chave === 'sala')!;
  const cozinha = m.comodos.find((x) => x.chave === 'cozinha');
  if (!cozinha || m.tem('jantar') || area(sala.rets) < SALA_QUE_SE_DIVIDE || xs < 3 || W - xs - WS < 1) return;
  const lado = sala.rets.flatMap((r) => (r.x0 < xs - 0.05 ? [ret(r.x0, r.y0, Math.min(r.x1, xs), r.y1)] : []));
  const resto = sala.rets.flatMap((r) => (r.x1 > xs + 0.05 ? [ret(Math.max(r.x0, xs), r.y0, r.x1, r.y1)] : []));
  const juntoDaCozinha = lado.some((r) => r.y1 >= yH - 0.01 && cozinha.rets.some((c) => Math.min(r.x1, c.x1) - Math.max(r.x0, c.x0) >= PASSO_PORTA + FRESTA));
  if (!juntoDaCozinha || !cabeQuadrado(resto, [], SALA_LIVRE) || !cabeQuadrado(lado, [], SALA_LIVRE)) return;
  sala.rets = resto;
  sala.nome = 'Sala de Estar';
  m.add('jantar', 'Sala de Jantar', 'jantar', ...lado);
  m.ligacoes = m.ligacoes.filter((l) => !(l.a === 'cozinha' && l.b === 'sala'));
  m.liga('cozinha', 'jantar', p.cozinhaIntegrada ? 'aberta' : 'vao');
  m.liga('jantar', 'sala', 'vao', 'fim');
}

/** Itens da frente (um de cada lado da escada) e a ordem dos fundos (quartos nas pontas, banheiros no meio). */
function* arranjos(itens: readonly Item[]): Generator<{ a: Item | null; b: Item | null; lado: Item | null; fundos: Item[] }> {
  const quartos = itens.filter(eQuarto);
  const banhos = itens.filter((i) => i.tipo === 'banho');
  for (const a of [...quartos, null]) {
    for (const b of [...quartos.filter((q) => q !== a), null]) {
      for (const lado of [null, ...banhos.slice(0, 1)]) {
        const resto = itens.filter((i) => i !== a && i !== b && i !== lado);
        if (resto.length === 0 || resto.length > 4) continue;
        const q = resto.filter(eQuarto);
        const outros = resto.filter((i) => !eQuarto(i));
        const meio = [...q.slice(0, Math.ceil(q.length / 2)), ...outros, ...q.slice(Math.ceil(q.length / 2))];
        yield { a, b, lado, fundos: meio };
        if (meio.length > 1) yield { a, b, lado, fundos: [...meio].reverse() };
      }
    }
  }
}

/** Recuar o quarto da frente é o último recurso: só quando nenhuma distribuição sai proporcional sem a sacada. */
function* central(p: Programa): Generator<Planta> {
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

/** Fim do corredor vertical da tipologia `meio`: a largura dos cômodos da esquerda. */
const XC = r4(WS + 1.1);

function* meio(p: Programa): Generator<Planta> {
  const itens = itensDoSuperior(p);
  const quartos = itens.filter(eQuarto);
  const banhos = itens.filter((i) => i.tipo === 'banho');
  if (quartos.length < 3 || quartos.length > 4 || p.escritorio || p.quartosTerreo > 0 || p.garagem > 1) return;
  const L = r4(p.comprimentoEscada + 0.25);
  const teto = Math.min(8.6, p.larguraMax);
  const larguras = [...new Set([6.6, 7, 7.6, r4(teto)])].filter((w) => w >= 6.55 && w <= teto + 1e-6);
  const suites = quartos.filter((q) => q.tipo === 'suite');
  const comuns = quartos.filter((q) => q.tipo === 'quarto');
  // Suítes à direita (a coluna de banheiros encosta nelas); os demais quartos à esquerda.
  const F2 = suites[0] ?? comuns[0] ?? null;
  const B2 = suites[1] ?? comuns.find((q) => q !== F2) ?? null;
  const restantes = quartos.filter((q) => q !== F2 && q !== B2);
  const F1 = restantes[0] ?? null;
  const B1 = restantes[1] ?? null;
  if (!F2 || !B2 || !F1) return;
  for (const W of larguras) {
    for (const f of [3.0, 3.5, 4.1, 4.5]) {
      for (const g of [0, 1.6, 2.6, 3.4]) {
        for (const fundo of [3.0, 3.5, 4.1, 4.5]) {
          const yh = r4(f + g + L);
          const yH = r4(yh + H);
          const D = r4(yH + fundo);
          const porch = p.varanda && D + PROF_PORCH <= p.profundidadeMax + 1e-6;
          if (D + (porch ? PROF_PORCH : 0) > p.profundidadeMax + 1e-6) continue;
          const Wr = r4(W - XC);
          if (Wr < Math.max(2.75, AREA_MIN_QUARTO / (f + 1))) continue;
          // ---- superior
          const sup = new Montagem();
          sup.add('circulacao', 'Circulação', 'circulacao', ret(0, yh - L, WS, yh), ret(0, yh, XC, yH), ret(WS, f, XC, yh));
          comodoSimples(sup, F1, ret(0, 0, XC, f));
          sup.liga(F1.chave, 'circulacao', 'interna');
          if (B1) {
            comodoSimples(sup, B1, ret(0, yH, XC, D));
            sup.liga(B1.chave, 'circulacao', 'interna');
          } else {
            sup.add('varanda_fundos', 'Varanda Íntima', 'varanda', ret(0, yH, XC, D));
            sup.liga('circulacao', 'varanda_fundos', 'correr');
            sup.liga('varanda_fundos', 'exterior', 'aberta');
          }
          comodoSimples(sup, F2, ret(XC, 0, W, f + PASSO_PORTA));
          comodoSimples(sup, B2, ret(XC, yH - PASSO_PORTA, W, D));
          sup.liga(F2.chave, 'circulacao', 'interna');
          sup.liga(B2.chave, 'circulacao', 'interna');
          // Frente da escada: banheiro da suíte da esquerda, ou nada.
          const banhoNoPe = F1.tipo === 'suite';
          if (banhoNoPe) {
            if (g < 1.5) continue;
            const b = sup.add(`banho_${F1.chave}`, nomeDoBanho(F1.nome), 'banho', ret(0, f, WS, yh - L));
            b.suite = true;
            sup.liga(`banho_${F1.chave}`, F1.chave, 'banho');
          } else if (g > 0.05) {
            // A baia antes da escada vira closet: somada ao quarto, ele sairia recortado.
            if (g < 1.2) continue;
            const k = sup.add(`closet_${F1.chave}`, `Closet ${F1.chave.slice(-1)}`, 'closet', ret(0, f, WS, yh - L));
            sup.liga(k.chave, F1.chave, 'vao', 'centro');
          }
          // Coluna de banheiros entre os dois quartos da direita.
          const coluna: { chave: string; nome: string; dono: string | null }[] = [
            ...(F2.tipo === 'suite' ? [{ chave: `banho_${F2.chave}`, nome: nomeDoBanho(F2.nome), dono: F2.chave }] : []),
            ...banhos.map((b) => ({ chave: b.chave, nome: b.nome, dono: null })),
            ...(B2.tipo === 'suite' ? [{ chave: `banho_${B2.chave}`, nome: nomeDoBanho(B2.nome), dono: B2.chave }] : []),
          ];
          const y0 = f + PASSO_PORTA;
          const altura = yH - PASSO_PORTA - y0;
          if (coluna.length === 0 || altura / coluna.length < 1.55 || altura / coluna.length > 2.9) continue;
          const passo = altura / coluna.length;
          const larguraBanho = Wr - 2.6 >= 1.3 ? 2.6 : Wr;
          coluna.forEach((u, k) => {
            const b = sup.add(u.chave, u.nome, 'banho', ret(XC, y0 + k * passo, XC + larguraBanho, y0 + (k + 1) * passo));
            if (u.dono) b.suite = true;
            sup.liga(u.chave, u.dono ?? 'circulacao', 'banho');
          });
          if (Wr - larguraBanho > 0.05) {
            const r = ret(XC + larguraBanho, y0, W, yH - PASSO_PORTA);
            const dono = F2;
            const closet = sup.add(`closet_${dono.chave}`, 'Closet', 'closet', r);
            closet.suite = dono.tipo === 'suite';
            sup.liga(closet.chave, dono.chave, 'vao', 'centro');
          }
          if (!quartosProporcionais(sup)) continue;
          // ---- térreo
          const inf = new Montagem();
          const vagas = p.garagem;
          const Wg = LARG_GARAGEM[vagas]!;
          // Fresta entre o corredor e a garagem não vira sala: entra na garagem.
          const gx0 = W - Wg - XC < 0.6 ? XC : r4(W - Wg);
          const Gd = vagas > 0 ? PROF_GARAGEM : 0;
          if (vagas > 0 && (W - Wg < XC - 0.01 || Gd > yH - 1.4)) continue;
          let yc = r4(Math.max(Gd, f + 1, yH - 2.2));
          if (vagas > 0 && yc - Gd < 0.6) yc = Gd;
          if (vagas > 0) inf.add('garagem', 'Garagem', 'garagem', ret(gx0, 0, W, Gd));
          // Ao pé da escada o lavabo encosta na parede lateral e ganha janela; sem ele, a sobra funda vira escritório.
          const lavaboNoPe = p.lavabo && g >= 1.2;
          const escritorio = g >= 2 && !p.lavabo;
          const yl = r4(Math.max(f, yh - L - PROF_LAVABO));
          const salaDoMeio = lavaboNoPe ? [ret(1.4, yl, XC, yh - L), ret(0, f, XC, yl), ret(0, yh - L, XC, yH)] : [ret(0, escritorio ? yh - L : f, XC, yH)];
          inf.add('sala', 'Sala de Estar', 'sala', ret(0, 0, vagas > 0 ? gx0 : W, f), ...salaDoMeio);
          if (lavaboNoPe) inf.add('lavabo', 'Lavabo', 'lavabo', ret(0, yl, 1.4, yh - L));
          if (escritorio) {
            inf.add('escritorio', 'Escritório', 'escritorio', ret(0, f, WS, yh - L));
            inf.add('sala', 'Sala de Estar', 'sala', ret(WS, f, XC, yh - L));
            inf.liga('escritorio', 'sala', 'interna');
          }
          if (vagas === 0) inf.add('sala', 'Sala de Estar', 'sala', ret(XC, f, W, yc));
          else {
            if (gx0 - XC > 0.05) inf.add('sala', 'Sala de Estar', 'sala', ret(XC, f, gx0, yc));
            if (yc - Gd > 0.05) inf.add('sala', 'Sala de Estar', 'sala', ret(gx0 > XC ? gx0 : XC, Gd, W, yc));
          }
          const comLavabo = p.lavabo && !lavaboNoPe;
          if (comLavabo) inf.add('lavabo', 'Lavabo', 'lavabo', ret(XC, yc, XC + 1.4, yH));
          const xsv = comLavabo ? XC + 1.4 : XC;
          if (p.lavanderia && W - xsv >= 1.5) inf.add('servico', 'Área de Serviço', 'servico', ret(xsv, yc, W, yH));
          else if (W - xsv > 0.05) inf.add('sala', 'Sala de Estar', 'sala', ret(xsv, yc, W, yH));
          const resto = W >= 5.6;
          const Wk = r4(resto ? Math.max(3.2, W - 3.6) : W);
          const xk = r4(W - Wk);
          inf.add('cozinha', 'Cozinha', 'cozinha', ret(xk, yH, W, D));
          if (xk > 0.05) {
            inf.add('jantar', 'Sala de Jantar', 'jantar', ret(0, yH, xk, D));
            inf.liga('jantar', 'sala', 'aberta');
            inf.liga('cozinha', 'jantar', p.cozinhaIntegrada ? 'aberta' : 'vao');
          } else inf.liga('cozinha', 'sala', p.cozinhaIntegrada ? 'aberta' : 'vao');
          ligarServico(inf);
          // A varanda para antes da parede da garagem: as portas das duas não podem disputar o mesmo canto.
          ligarFrente(inf, porch ? p : { ...p, varanda: false }, vagas, 0, Math.min(vagas > 0 ? gx0 - 1 : W, 3.6));
          yield { tipologia: 'sobrado-meio', pavimentos: [inf.pavimento(), sup.pavimento()], escada: { vao: ret(0, yh - L, WS, yh) } };
        }
      }
    }
  }
}

export function* sobradoNucleo(p: Programa): Generator<Planta> {
  if (p.pavimentos !== 2) return;
  yield* meio(p);
  yield* central(p);
}
