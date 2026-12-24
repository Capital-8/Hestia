/**
 * Bloco íntimo: um corredor curto com duas fileiras de módulos (quarto, suíte com closet e banho, banho,
 * escritório, escada). Resolvido em coordenadas locais — `u` ao longo do corredor, a partir da área social, e `v`
 * atravessado — e mapeado na vertical (corredor no eixo y) ou na horizontal (corredor no eixo x). O corredor termina
 * na última porta; o que sobra dele vira parte do quarto vizinho.
 */

import { ret, type Comodo, type Ligacao, type Ret } from './tipos.ts';

export type TipoModulo = 'quarto' | 'suite' | 'banho' | 'escritorio' | 'escada';

export interface Modulo {
  tipo: TipoModulo;
  /** Chave do ambiente principal (quarto, banho, escritório). */
  chave: string;
  nome: string;
  /** Profundidade ao longo do corredor (m); na suíte, só a do quarto. */
  prof: number;
  /** Só na suíte: profundidade da faixa de closet e banho, e de que lado do quarto ela fica. */
  faixa?: number;
  faixaPrimeiro?: boolean;
  closet?: boolean;
  nomeBanho?: string;
}

export interface OpcoesBloco {
  x0: number;
  y0: number;
  /** Largura de cada fileira (atravessada ao corredor). */
  c: number;
  /** Largura do corredor. */
  h: number;
  horizontal: boolean;
  a: readonly Modulo[];
  b: readonly Modulo[];
  /** `frente`: fileiras começam na área social e a sobra fica no fim; `fundos`: alinhadas no fim, sobra no começo. */
  alinhar: 'frente' | 'fundos';
}

export interface Sobra {
  ret: Ret;
  fileira: 0 | 1;
  onde: 'inicio' | 'fim';
  vizinho?: string;
}

export interface Bloco {
  comodos: Comodo[];
  ligacoes: Ligacao[];
  /** Comprimento do bloco ao longo do corredor. */
  comprimento: number;
  /** Retângulos sem dono no começo ou no fim de uma fileira; `vizinho` é o ambiente encostado nele. */
  sobras: Sobra[];
  /** Vão da escada em coordenadas do projeto, quando há módulo de escada. */
  vaoEscada?: Ret;
}

export const FAIXA_SUITE = 2.25;
export const PATAMAR_ESCADA = 1.15;
export const LARGURA_VAO_ESCADA = 2.35;
/** Eixo a eixo, dá os 1,20 m úteis de um closet. */
const LARGURA_MINIMA_CLOSET = 1.35;

export const profundidadeModulo = (m: Modulo): number => m.prof + (m.tipo === 'suite' ? (m.faixa ?? FAIXA_SUITE) : 0) + (m.tipo === 'escada' ? PATAMAR_ESCADA : 0);

interface Colocado {
  m: Modulo;
  col: 0 | 1;
  u0: number;
  u1: number;
}

export function montarBloco(o: OpcoesBloco): Bloco {
  const { c, h } = o;
  const comodos: Comodo[] = [];
  const ligacoes: Ligacao[] = [];
  const porChave = new Map<string, Comodo>();
  const mapa = (u0: number, u1: number, v0: number, v1: number): Ret =>
    o.horizontal ? ret(o.x0 + u0, o.y0 + v0, o.x0 + u1, o.y0 + v1) : ret(o.x0 + v0, o.y0 + u0, o.x0 + v1, o.y0 + u1);
  const comodo = (chave: string, nome: string, uso: Comodo['uso'], r: Ret, suite?: boolean): Comodo => {
    let atual = porChave.get(chave);
    if (!atual) {
      atual = { chave, nome, uso, rets: [], ...(suite ? { suite: true } : {}) };
      porChave.set(chave, atual);
      comodos.push(atual);
    }
    atual.rets.push(r);
    return atual;
  };

  const alturaDe = (mods: readonly Modulo[]): number => mods.reduce((s, m) => s + profundidadeModulo(m), 0);
  const alturas = [alturaDe(o.a), alturaDe(o.b)] as const;
  const comp = Math.max(...alturas);
  const colocados: Colocado[] = [];
  const sobras: Sobra[] = [];
  const faixaV = [
    [0, c],
    [c + h, 2 * c + h],
  ] as const;

  [o.a, o.b].forEach((mods, i) => {
    const col = i as 0 | 1;
    const sobra = comp - alturas[col]!;
    const [v0, v1] = faixaV[col];
    let u = o.alinhar === 'fundos' ? sobra : 0;
    if (o.alinhar === 'fundos' && sobra > 0.01) sobras.push({ ret: mapa(0, sobra, v0, v1), fileira: col, onde: 'inicio', ...(mods[0] ? { vizinho: mods[0].chave } : {}) });
    mods.forEach((m, j) => {
      // Alinhado na frente, o último módulo da fileira mais curta absorve a sobra.
      const extra = o.alinhar === 'frente' && j === mods.length - 1 && sobra > 0.01 && sobra <= 1.2 ? sobra : 0;
      const d = profundidadeModulo(m) + extra;
      colocados.push({ m: extra && m.tipo !== 'escada' ? { ...m, prof: m.prof + extra } : m, col, u0: u, u1: u + d });
      u += d;
    });
    const ultimo = mods[mods.length - 1];
    if (o.alinhar === 'frente' && (sobra > 1.2 || (sobra > 0.01 && !ultimo))) {
      sobras.push({ ret: mapa(comp - sobra, comp, v0, v1), fileira: col, onde: 'fim', ...(ultimo ? { vizinho: ultimo.chave } : {}) });
    }
  });

  let fimCorredor = 0;
  const circulacao: Ret[] = [];
  let vaoEscada: Ret | undefined;
  const faixasDeQuarto: { chave: string; col: 0 | 1; u0: number; u1: number }[] = [];

  for (const { m, col, u0, u1 } of colocados) {
    const [v0, v1] = faixaV[col];
    // Lado do corredor e lado de fora, em `v`.
    const vDentro = col === 0 ? v1 : v0;
    const vFora = col === 0 ? v0 : v1;
    const entre = (p: number, q: number): [number, number] => (p < q ? [p, q] : [q, p]);
    if (m.tipo === 'escada') {
      const vMeio = col === 0 ? v0 + LARGURA_VAO_ESCADA : v1 - LARGURA_VAO_ESCADA;
      const fimVao = u1 - PATAMAR_ESCADA;
      vaoEscada = mapa(u0, fimVao, ...entre(vFora, vMeio));
      circulacao.push(vaoEscada);
      if (Math.abs(vDentro - vMeio) > 0.01) circulacao.push(mapa(u0, fimVao, ...entre(vMeio, vDentro)));
      circulacao.push(mapa(fimVao, u1, v0, v1));
      fimCorredor = Math.max(fimCorredor, fimVao + 0.9);
      continue;
    }
    if (m.tipo === 'suite') {
      const faixa = m.faixa ?? FAIXA_SUITE;
      const quartoU: [number, number] = m.faixaPrimeiro ? [u0 + faixa, u1] : [u0, u1 - faixa];
      const faixaU: [number, number] = m.faixaPrimeiro ? [u0, u0 + faixa] : [u1 - faixa, u1];
      const quarto = comodo(m.chave, m.nome, 'quarto', mapa(...quartoU, v0, v1), true);
      ligacoes.push({ a: m.chave, b: 'circulacao', tipo: 'interna' });
      // Closet estreito não serve: nesse caso o banheiro ocupa toda a largura.
      const desejada = Math.min(2.3, Math.max(1.8, c - (m.closet ? 1.6 : 1.1)));
      const largBanho = c - desejada >= LARGURA_MINIMA_CLOSET ? desejada : c;
      // Na fileira da frente (bloco horizontal), o banheiro da suíte fica no lado do corredor: a rua recebe o quarto/closet.
      const frente = o.horizontal && col === 0;
      const vBanho = col === 0 ? v0 + largBanho : v1 - largBanho;
      const chaveBanho = `banho_${m.chave}`;
      const semCloset = largBanho >= c;
      const profBanho = frente && semCloset ? Math.min(c, 2.4) : largBanho;
      const faixaBanho = frente ? entre(v1 - profBanho, v1) : entre(vFora, vBanho);
      const faixaCloset = frente ? entre(v0, v1 - largBanho) : entre(vBanho, vDentro);
      comodo(chaveBanho, m.nomeBanho ?? 'Banheiro Suíte', 'banho', mapa(...faixaU, ...faixaBanho), true);
      if (semCloset) {
        ligacoes.push({ a: chaveBanho, b: m.chave, tipo: 'banho' });
        // Sem closet, a sobra atrás do banheiro fica com o quarto: a frente recebe o quarto, não o banho.
        if (frente && c - profBanho > 0.05) quarto.rets.push(mapa(...faixaU, ...entre(v0, v1 - profBanho)));
      } else {
        // A sobra ao lado do banheiro é sempre closet: somada ao quarto, ele sairia em L.
        const chaveCloset = `closet_${m.chave}`;
        comodo(chaveCloset, 'Closet', 'closet', mapa(...faixaU, ...faixaCloset), true);
        ligacoes.push({ a: chaveCloset, b: m.chave, tipo: 'vao' });
        ligacoes.push({ a: chaveBanho, b: chaveCloset, tipo: 'banho' });
      }
      faixasDeQuarto.push({ chave: m.chave, col, u0: quartoU[0], u1: quartoU[1] });
      fimCorredor = Math.max(fimCorredor, quartoU[0] + Math.min(1.15, quartoU[1] - quartoU[0]));
      continue;
    }
    const uso = m.tipo === 'quarto' ? 'quarto' : m.tipo === 'banho' ? 'banho' : 'escritorio';
    comodo(m.chave, m.nome, uso, mapa(u0, u1, v0, v1));
    ligacoes.push({ a: m.chave, b: 'circulacao', tipo: m.tipo === 'banho' ? 'banho' : 'interna' });
    if (m.tipo !== 'banho') faixasDeQuarto.push({ chave: m.chave, col, u0, u1 });
    fimCorredor = Math.max(fimCorredor, u0 + Math.min(1.15, u1 - u0));
  }

  fimCorredor = Math.min(comp, fimCorredor);
  if (comp - fimCorredor > 0.6) {
    // O fim do corredor, sem porta nenhuma, vira parte do quarto que mais o acompanha.
    const vizinho = faixasDeQuarto
      .map((q) => ({ q, sobre: Math.min(q.u1, comp) - Math.max(q.u0, fimCorredor) }))
      .sort((x, y) => y.sobre - x.sobre)[0];
    if (vizinho && vizinho.sobre > comp - fimCorredor - 0.05) porChave.get(vizinho.q.chave)!.rets.push(mapa(fimCorredor, comp, c, c + h));
    else fimCorredor = comp;
  } else fimCorredor = comp;
  circulacao.push(mapa(0, fimCorredor, c, c + h));
  comodos.push({ chave: 'circulacao', nome: 'Circulação', uso: 'circulacao', rets: circulacao });

  return { comodos, ligacoes, comprimento: comp, sobras, ...(vaoEscada ? { vaoEscada } : {}) };
}
