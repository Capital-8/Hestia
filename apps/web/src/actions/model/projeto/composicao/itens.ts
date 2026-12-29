/**
 * Cômodos íntimos como peças de uma fileira ao longo do corredor. Em coordenadas locais, `u` corre ao longo do
 * corredor e `v` se afasta dele (0 na face do corredor, `c` na fachada). Cada peça tem largura mínima, ideal e máxima
 * tiradas dos móveis que recebe: suíte com cama de casal e banho próprio, quarto com cama de casal e armário.
 */

import { r4, type Programa, type Ret } from '../tipos.ts';
import type { Montagem } from '../montagem.ts';

export type TipoItem = 'suite' | 'quarto' | 'banho' | 'escritorio';

export interface Item {
  readonly tipo: TipoItem;
  readonly chave: string;
  readonly nome: string;
  /** Suíte principal: a maior da casa. */
  readonly mestre?: boolean;
  /** Banho social de casa com suíte: menor que o da suíte. */
  readonly contido?: boolean;
}

/** Largura do corredor de eixo a eixo: 1,20 m livres. */
export const CORREDOR = 1.32;
/** Fileira em que a faixa da suíte leva closet e banho (m). */
export const FUNDO_COM_CLOSET = 3.95;
/** Até aqui um banheiro que ocupa todo o fundo da fileira ainda tem boa proporção (m). */
export const FUNDO_BANHO_INTEIRO = 3.5;
export const COMPRIMENTO_BANHO = 2.5;
/** Comprimento máximo do banho de suíte quando o closet ainda guarda 1,65 m (m). */
const BANHO_DA_SUITE = 3.1;
/** Trecho de corredor que uma porta com batente e canto pede. */
export const PASSO_DA_PORTA = 1.1;

export const faixaDaSuite = (c: number): number => (c >= FUNDO_COM_CLOSET ? 1.8 : 1.65);

export interface Medida {
  readonly min: number;
  readonly ideal: number;
  readonly max: number;
}

/** Medida da peça ao longo do corredor numa fileira de fundo `c`; `null` quando não se resolve bem nesse fundo. */
export function medidaDe(i: Item, c: number): Medida | null {
  const comCloset = c >= FUNDO_COM_CLOSET;
  if (i.tipo === 'suite') {
    if (!comCloset && c > FUNDO_BANHO_INTEIRO) return null;
    const f = faixaDaSuite(c);
    // Sem closet na faixa, o armário fica diante da cama: 1,94 + 0,60 de passagem + 0,52.
    const semCloset = comCloset ? 0 : 3.24;
    const min = Math.max(semCloset, i.mestre ? Math.max(3.05, 11.5 / c) : Math.max(2.9, 9.7 / c));
    const ideal = Math.max(semCloset, i.mestre ? Math.max(3.6, 15 / c) : Math.max(3.1, 11.5 / c));
    const max = i.mestre ? Math.max(4.4, 18 / c) : Math.max(3.4, 13.5 / c);
    return { min: r4(min + f), ideal: r4(ideal + f), max: r4(max + f) };
  }
  if (i.tipo === 'quarto') return { min: r4(Math.max(3.0, 10.4 / c)), ideal: r4(Math.max(3.24, 11 / c)), max: r4(Math.max(3.5, 13 / c)) };
  if (i.tipo === 'escritorio') return { min: 2.4, ideal: 2.7, max: 3.3 };
  if (!comCloset && c > FUNDO_BANHO_INTEIRO) return null;
  return i.contido ? { min: 1.5, ideal: 1.6, max: 1.65 } : { min: 1.7, ideal: 1.85, max: 2.1 };
}

/** Reparte `total` entre as peças, das mínimas para as ideais e destas para as máximas; a sobra volta em `resto`. */
export function repartir(medidas: readonly Medida[], total: number): { larguras: number[]; resto: number } | null {
  const larguras = medidas.map((m) => m.min);
  let sobra = total - larguras.reduce((s, v) => s + v, 0);
  if (sobra < -1e-6) return null;
  for (const alvo of ['ideal', 'max'] as const) {
    const folgas = medidas.map((m, k) => Math.max(0, m[alvo] - larguras[k]!));
    const soma = folgas.reduce((s, v) => s + v, 0);
    if (soma <= 1e-6 || sobra <= 1e-6) continue;
    const parte = Math.min(1, sobra / soma);
    folgas.forEach((f, k) => (larguras[k] = larguras[k]! + f * parte));
    sobra -= soma * parte;
  }
  return { larguras: larguras.map(r4), resto: sobra < 0.02 ? 0 : r4(sobra) };
}

/** Peça com lugar na fileira. */
export interface Posto {
  readonly item: Item;
  u0: number;
  u1: number;
  /** Ponta em que fica a faixa de banho da suíte. */
  faixa: 'inicio' | 'fim';
}

/** Trecho de corredor em que a porta da peça pode ficar. */
export function frenteParaPorta(p: Posto, c: number): [number, number] {
  if (p.item.tipo !== 'suite') return [p.u0, p.u1];
  const f = faixaDaSuite(c);
  return p.faixa === 'fim' ? [p.u0, r4(p.u1 - f)] : [r4(p.u0 + f), p.u1];
}

export type Mapa = (u0: number, u1: number, v0: number, v1: number) => Ret;

const nomeDoBanho = (i: Item): string => {
  const n = i.nome.replace(/ \(Master\)$/, '');
  return n === 'Suíte' || n === 'Suíte Master' ? 'Banheiro Suíte' : n.startsWith('Suíte') ? n.replace('Suíte', 'Banheiro Suíte') : `Banheiro ${n}`;
};
const nomeDoCloset = (i: Item): string => {
  const n = i.nome.match(/\d+/)?.[0];
  return n ? `Closet ${n}` : 'Closet';
};

/**
 * Constrói a peça. `ext` é o trecho do corredor (em `u`) que sobrou diante dela e passa a ser dela, com `h` de fundo.
 * Devolve `false` quando a peça não aceita a sobra.
 */
export function construir(m: Montagem, p: Posto, c: number, mapa: Mapa, circulacao: string, ext?: { de: number; ate: number; h: number }, frente = false): boolean {
  const { item } = p;
  const ligar = (chave: string, tipo: 'interna' | 'banho'): void => m.liga(chave, circulacao, tipo);
  const fundoExt = ext && ext.ate - ext.de > 0.05 ? ext.h : 0;
  if (item.tipo === 'suite') {
    const f = faixaDaSuite(c);
    const [qa, qb] = frenteParaPorta(p, c);
    const [fa, fb] = p.faixa === 'fim' ? [r4(p.u1 - f), p.u1] : [p.u0, r4(p.u0 + f)];
    const q = m.add(item.chave, item.nome, 'quarto', mapa(qa, qb, 0, c));
    q.suite = true;
    let vCloset = 0;
    if (fundoExt > 0) {
      const de = Math.max(ext!.de, qa);
      const ate = Math.min(ext!.ate, qb);
      if (ate - de > 0.05) q.rets.push(mapa(de, ate, -fundoExt, 0));
      if (Math.min(ext!.ate, fb) - Math.max(ext!.de, fa) > 0.05) {
        if (ext!.de > fa + 0.05 || ext!.ate < fb - 0.05) return false;
        vCloset = -fundoExt;
      }
    }
    const comCloset = c - vCloset >= FUNDO_COM_CLOSET;
    const vBanho = comCloset ? r4(Math.max(c - BANHO_DA_SUITE, Math.min(vCloset + 1.65, c - COMPRIMENTO_BANHO + 0.2))) : 0;
    const chaveBanho = `banho_${item.chave}`;
    // Na frente o banho fica atrás do closet/quarto (sem parede para a rua); nos fundos ele ocupa o lado de fora, com luz.
    const profBanho = frente
      ? comCloset
        ? r4(Math.max(COMPRIMENTO_BANHO, c - vBanho))
        : r4(Math.min(c, 2.4))
      : Math.max(0, c - vBanho);
    // `vBanho` é a posição da parede closet × banho (não a fundura do closet): com a sobra do hall, `vCloset` é negativo.
    const fimCloset = comCloset ? vBanho : vCloset;
    const vB0 = frente ? vCloset : fimCloset;
    const vB1 = frente ? r4(vCloset + profBanho) : c;
    const banho = m.add(chaveBanho, nomeDoBanho(item), 'banho', mapa(fa, fb, vB0, vB1));
    banho.suite = true;
    const [k0, k1] = frente ? [vB1, c] : [vCloset, fimCloset];
    if (k1 - k0 > 0.05) {
      const chaveCloset = `closet_${item.chave}`;
      const closet = m.add(chaveCloset, nomeDoCloset(item), 'closet', mapa(fa, fb, k0, k1));
      closet.suite = true;
      m.liga(chaveCloset, item.chave, 'vao');
      m.liga(chaveBanho, chaveCloset, 'banho');
      // A porta do banho fica do lado do quarto: a parede do fundo do closet sobra inteira para o armário.
      const [k, b, d] = [closet, banho, q].map((o) => o.rets[0]!) as [Ret, Ret, Ret];
      const eixo = Math.min(k.x1, b.x1) - Math.max(k.x0, b.x0) > 0.05 ? 'x' : 'y';
      const meio = (r: Ret): number => (eixo === 'x' ? r.x0 + r.x1 : r.y0 + r.y1);
      m.ligacoes[m.ligacoes.length - 1]!.alinhamento = meio(d) > meio(k) ? 'fim' : 'inicio';
    } else {
      m.liga(chaveBanho, item.chave, 'banho');
      if (frente && c - profBanho > 0.05) q.rets.push(mapa(fa, fb, r4(vCloset + profBanho), c));
    }
    ligar(item.chave, 'interna');
    return true;
  }
  if (item.tipo === 'banho') {
    if (fundoExt > 0) return false;
    if (c >= FUNDO_COM_CLOSET) {
      // Fileira funda: o banheiro fica na fachada e um recuo do corredor dá a ele uma antecâmara.
      const v = r4(c - COMPRIMENTO_BANHO);
      m.add(item.chave, item.nome, 'banho', mapa(p.u0, p.u1, v, c));
      m.add(circulacao, 'Circulação', 'circulacao', mapa(p.u0, p.u1, 0, v));
    } else m.add(item.chave, item.nome, 'banho', mapa(p.u0, p.u1, 0, c));
    ligar(item.chave, 'banho');
    return true;
  }
  const comodo = m.add(item.chave, item.nome, item.tipo === 'quarto' ? 'quarto' : 'escritorio', mapa(p.u0, p.u1, 0, c));
  if (fundoExt > 0) {
    const de = Math.max(ext!.de, p.u0);
    const ate = Math.min(ext!.ate, p.u1);
    if (ate - de > 0.05) comodo.rets.push(mapa(de, ate, -fundoExt, 0));
  }
  ligar(item.chave, 'interna');
  return true;
}

export interface Programado {
  readonly quartos: Item[];
  readonly banhos: Item[];
  readonly escritorio: Item | null;
}

/** Peças íntimas do programa (térrea: todas; sobrado: as do superior). */
export function itensDoPrograma(p: Programa): Programado {
  const sobrado = p.pavimentos === 2;
  const quartos: Item[] = [];
  for (let i = 1; i <= p.quartos; i++) {
    const suite = i <= p.suites;
    const nome = suite
      ? p.suites === 1
        ? sobrado
          ? 'Suíte Master'
          : 'Suíte'
        : i === 1
          ? 'Suíte 1 (Master)'
          : `Suíte ${i}`
      : p.quartos === 1
        ? 'Quarto'
        : `Quarto ${i}`;
    quartos.push({ tipo: suite ? 'suite' : 'quarto', chave: `quarto_${i}`, nome, ...(suite && i === 1 ? { mestre: true } : {}) });
  }
  const sociais = Math.max(p.quartos > p.suites ? 1 : 0, p.banheiros - p.suites);
  const banhos: Item[] = Array.from({ length: sociais }, (_, k) => ({ tipo: 'banho', chave: `banho_${k + 1}`, nome: sociais === 1 ? 'Banheiro Social' : `Banheiro ${k + 1}`, ...(p.suites > 0 ? { contido: true } : {}) }));
  return { quartos, banhos, escritorio: p.escritorio ? { tipo: 'escritorio', chave: 'escritorio', nome: 'Escritório' } : null };
}
