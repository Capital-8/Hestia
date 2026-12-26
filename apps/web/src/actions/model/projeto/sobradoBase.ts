/**
 * Base dos sobrados de hall curto: medidas, cômodos do superior e regras comuns às duas tipologias.
 */

import { LARGURA_VAO_ESCADA } from './bloco.ts';
import { Montagem } from './montagem.ts';
import { r4, ret, type Programa, type Ret } from './tipos.ts';

export const WS = LARGURA_VAO_ESCADA;
export const BANHO_AO_LADO = 1.75;
export const PROF_BANHO = 2.5;
/** Comprimento de um closet de largura de banheiro antes de virar um tubo. */
export const CLOSET_MAXIMO = 3.1;
/** Área (m²) a partir da qual o estar ao redor da escada se divide em estar e jantar. */ // units-ok: comentário do código, não é texto de interface
export const SALA_QUE_SE_DIVIDE = 40;
export const PROF_GARAGEM = 5.2;
export const PROF_PORCH = 1.6;
export const DENTE = 0.35;
export const PROF_LAVABO = 2.4;
/** Parede comum que uma porta pede, com os cantos. */
export const PASSO_PORTA = 1.3;
export const FRESTA = 0.1;
/** Folga que um cômodo dos fundos aceita além do máximo para não sobrar retalho. */
export const FOLGA_EXTRA = 0.6;
/** Retalho atrás da escada até este comprimento fica na própria baia. */
export const RETALHO_DA_BAIA = 0.8;
export const AREA_MIN_QUARTO = 9.9;
export const AREA_MAX_QUARTO = 25;
export const PROPORCAO_DA_PRINCIPAL = 1.35;
export const RECUO_MINIMO = 1.2;

export interface Item {
  chave: string;
  nome: string;
  tipo: 'suite' | 'quarto' | 'banho' | 'escritorio';
}

export function itensDoSuperior(p: Programa): Item[] {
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

export const nomeDoBanho = (nome: string): string => nome.replace(/^Suíte/, 'Banheiro Suíte');
export const eQuarto = (i: Item): boolean => i.tipo === 'suite' || i.tipo === 'quarto';

/** Largura mínima e máxima de um cômodo numa faixa de profundidade `prof` (suíte com banho ao lado). */
export function limites(i: Item, prof: number): [number, number] {
  // Banheiro fundo pede mais largura, para não virar um tubo.
  if (i.tipo === 'banho') return [r4(Math.max(1.6, prof / 1.85)), r4(Math.max(2.1, prof / 1.85 + 0.3))];
  if (i.tipo === 'escritorio') return [2.4, 3.6];
  const quarto = Math.max(2.75, AREA_MIN_QUARTO / prof, prof / 1.85);
  const teto = Math.max(quarto, Math.min(4.6, prof * 1.85, AREA_MAX_QUARTO / prof));
  return i.tipo === 'suite' ? [r4(quarto + BANHO_AO_LADO), r4(teto + BANHO_AO_LADO)] : [r4(quarto), r4(teto)];
}

/** Banheiro de suíte na lateral do retângulo, com closet no que sobrar da profundidade. */
export function suiteComBanhoAoLado(m: Montagem, i: Item, r: Ret, banhoNaEsquerda: boolean, fachadaEmBaixo: boolean): void {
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
export function estarIntimo(m: Montagem, ...rets: Ret[]): void {
  m.add(m.tem('estar_intimo') ? 'estar_intimo_2' : 'estar_intimo', 'Estar Íntimo', 'sala', ...rets);
  m.liga(m.tem('estar_intimo_2') ? 'estar_intimo_2' : 'estar_intimo', 'circulacao', 'aberta');
}

export function comodoSimples(m: Montagem, i: Item, r: Ret): void {
  const c = m.add(i.chave, i.nome, i.tipo === 'banho' ? 'banho' : i.tipo === 'escritorio' ? 'escritorio' : 'quarto', r);
  if (i.tipo === 'suite') c.suite = true;
}

export const area = (rets: readonly Ret[]): number => rets.reduce((s, r) => s + (r.x1 - r.x0) * (r.y1 - r.y0), 0);

/** Nenhum quarto passa do teto nem fica bem maior que a suíte principal (o trecho do hall entra na conta). */
export function quartosProporcionais(m: Montagem): boolean {
  const mestre = m.comodos.find((c) => c.chave === 'quarto_1' && c.suite);
  return m.comodos.every((c) => c.uso !== 'quarto' || (area(c.rets) <= AREA_MAX_QUARTO + 0.01 && (!mestre || c.suite || area(c.rets) <= area(mestre.rets) * PROPORCAO_DA_PRINCIPAL)));
}

/**
 * Quarto da frente grande demais (a baia da escada pede profundidade): a parte junto à fachada vira varanda dele.
 * Devolve `false` quando nem assim o quarto fica proporcional.
 */
export function recuarQuartos(m: Montagem): boolean {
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

/** Entrada, garagem e varanda da frente. */
export function ligarFrente(m: Montagem, p: Programa, vagas: number, xv0: number, xv1: number): void {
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

/** Itens da frente (um de cada lado da escada) e a ordem dos fundos (quartos nas pontas, banheiros no meio). */
export function* arranjos(itens: readonly Item[]): Generator<{ a: Item | null; b: Item | null; lado: Item | null; fundos: Item[] }> {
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
