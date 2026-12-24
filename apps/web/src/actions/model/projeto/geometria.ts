/**
 * Geometria de um pavimento planejado: a partir das células dos ambientes saem as paredes (já divididas nas junções),
 * as linhas de separação dos vãos abertos, a posição de portas e janelas e a caixa do contorno.
 * Varanda e garagem são ambientes abertos: para fora não têm parede, só a linha de separação.
 */

import type { UsoAmbiente } from '@hestia/model';
import { areaComodo, r4, type Comodo, type Ligacao, type PavimentoPlano, type Ret, type TipoPorta } from './tipos.ts';

export interface Trecho {
  readonly chave: string;
  readonly a: { x: number; y: number };
  readonly b: { x: number; y: number };
  /** Ambientes dos dois lados (ou `exterior`). */
  readonly entre: readonly [string, string];
  readonly tipo: 'externa' | 'interna' | 'aberta';
}

export interface PortaNoTrecho {
  readonly trecho: Trecho;
  readonly destino: string;
  readonly tipo: Exclude<TipoPorta, 'aberta'>;
  readonly largura: number;
  readonly alinhamento: 'inicio' | 'fim' | 'centro';
  /** Centro do vão medido a partir de `a` (m). */
  readonly posicao: number;
}

export interface JanelaNoTrecho {
  readonly trecho: Trecho;
  readonly ambiente: string;
  readonly tipoId: string;
  readonly largura: number;
  readonly area: number;
  readonly posicao: number;
}

export interface GeometriaPavimento {
  readonly trechos: readonly Trecho[];
  readonly portas: readonly PortaNoTrecho[];
  readonly janelas: readonly JanelaNoTrecho[];
  /** Portas que não couberam em nenhuma parede comum (planta inviável se houver). */
  readonly falhas: readonly Ligacao[];
}

const ABERTOS: ReadonlySet<UsoAmbiente> = new Set(['varanda', 'garagem']);
export const ehAberto = (uso: UsoAmbiente): boolean => ABERTOS.has(uso);

export const LARGURA_PORTA: Record<Exclude<TipoPorta, 'aberta'>, number> = {
  entrada: 0.9,
  interna: 0.8,
  banho: 0.7,
  vao: 0.9,
  correr: 1.6,
};

export interface TipoJanela {
  readonly id: string;
  readonly largura: number;
  readonly area: number;
}

const J = (id: string, largura: number, alturaJ: number): TipoJanela => ({ id, largura, area: largura * alturaJ });
export const JANELAS_SALA = [J('ot_j240', 2.4, 1.2), J('ot_j200', 2.0, 1.2), J('ot_j150', 1.5, 1.0), J('ot_j120', 1.2, 1.2), J('ot_j60', 0.6, 0.6)];
export const JANELAS_QUARTO = [J('ot_j200', 2.0, 1.2), J('ot_j150', 1.5, 1.0), J('ot_j120', 1.2, 1.2), J('ot_j60', 0.6, 0.6)];
export const JANELAS_MENOR = [J('ot_j120', 1.2, 1.2), J('ot_j60', 0.6, 0.6)];
export const JANELAS_BANHO = [J('ot_jb80', 0.8, 0.5), J('ot_j60', 0.6, 0.6)];

const EPS = 1e-4;
const FOLGA_CANTO = 0.14;
const LIVRE_DIANTE_DA_ESCADA = 0.85;

const unicos = (v: number[]): number[] => [...v].sort((a, b) => a - b).filter((n, i, t) => i === 0 || n - t[i - 1]! > EPS);

function donoEm(comodos: readonly Comodo[], x: number, y: number): Comodo | undefined {
  return comodos.find((c) => c.rets.some((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1));
}

export function trechosDe(pav: PavimentoPlano, vaoEscada?: Ret): Trecho[] {
  const comodos = pav.comodos;
  const rets = comodos.flatMap((c) => c.rets);
  const xs = unicos(rets.flatMap((r) => [r.x0, r.x1]));
  const ys = unicos(rets.flatMap((r) => [r.y0, r.y1]));
  const abertas = new Set(pav.ligacoes.filter((l) => l.tipo === 'aberta').flatMap((l) => [`${l.a}|${l.b}`, `${l.b}|${l.a}`]));
  // Varanda com dono: a ligação que a abre para um cômodo interno diz de que suíte ou sala ela é.
  const donosDasVarandas = new Map<string, string>();
  const porChave = new Map(comodos.map((c) => [c.chave, c] as const));
  for (const l of pav.ligacoes) {
    const a = porChave.get(l.a);
    const b = porChave.get(l.b);
    if (!a || !b) continue;
    const aAberto = a.uso === 'varanda';
    const bAberto = b.uso === 'varanda';
    if (aAberto === bAberto) continue;
    if (aAberto && b.uso !== 'garagem') donosDasVarandas.set(a.chave, b.chave);
    if (bAberto && a.uso !== 'garagem') donosDasVarandas.set(b.chave, a.chave);
  }

  interface Atomo {
    h: boolean;
    fixo: number;
    de: number;
    ate: number;
    entre: [string, string];
    tipo: Trecho['tipo'];
  }
  const atomos: Atomo[] = [];
  const classificar = (p: Comodo | undefined, q: Comodo | undefined): Trecho['tipo'] | null => {
    if (p === q) return null;
    if (!p || !q) return ehAberto((p ?? q)!.uso) ? 'aberta' : 'externa';
    const pAberto = ehAberto(p.uso);
    const qAberto = ehAberto(q.uso);
    if (pAberto && qAberto) {
      // Varandas de suítes diferentes não se comunicam: levam parede divisória.
      if (p.uso === 'varanda' && q.uso === 'varanda') {
        const donoP = donosDasVarandas.get(p.chave);
        const donoQ = donosDasVarandas.get(q.chave);
        if (donoP !== undefined && donoQ !== undefined && donoP !== donoQ) return 'externa';
      }
      return 'aberta';
    }
    // Limite entre ambiente interno e varanda, sacada ou área externa nunca fica aberto: é parede, com porta ou
    // janela quando houver ligação prevista.
    if (pAberto || qAberto) return 'externa';
    if (abertas.has(`${p.chave}|${q.chave}`)) return 'aberta';
    return 'interna';
  };
  // Escada solta entre o hall e a sala ganha parede do lado da sala: ela encosta ali, e o sofá do outro lado também.
  const fechaEscada = (p: Comodo | undefined, q: Comodo | undefined, x: number, y: number): boolean => {
    const v = vaoEscada;
    if (!v || !p || !q || y < v.y0 || y > v.y1 || (Math.abs(x - v.x0) > 0.02 && Math.abs(x - v.x1) > 0.02)) return false;
    const [dona, outra] = donoEm(comodos, (v.x0 + v.x1) / 2, y) === p ? [p, q] : [q, p];
    if (dona.uso !== 'circulacao' || outra.uso !== 'sala') return false;
    const oposto = donoEm(comodos, Math.abs(x - v.x0) <= 0.02 ? v.x1 + 0.02 : v.x0 - 0.02, y);
    return oposto === dona || (oposto !== undefined && abertas.has(`${dona.chave}|${oposto.chave}`));
  };
  // Atrás do patamar da escada também há parede: aberto, ele daria num desnível de meio pé-direito.
  const fechaPatamar = (p: Comodo | undefined, q: Comodo | undefined, x: number, y: number): boolean =>
    vaoEscada !== undefined && p !== undefined && q !== undefined && Math.abs(y - vaoEscada.y0) <= 0.02 && x > vaoEscada.x0 && x < vaoEscada.x1 && [p, q].every((c) => c.uso === 'sala' || c.uso === 'circulacao');
  const varrer = (h: boolean, fixos: number[], cortes: number[]): void => {
    for (const fixo of fixos) {
      for (let i = 0; i < cortes.length - 1; i++) {
        const meio = (cortes[i]! + cortes[i + 1]!) / 2;
        const p = h ? donoEm(comodos, meio, fixo - 0.01) : donoEm(comodos, fixo - 0.01, meio);
        const q = h ? donoEm(comodos, meio, fixo + 0.01) : donoEm(comodos, fixo + 0.01, meio);
        let tipo = classificar(p, q);
        if (!tipo) continue;
        if (tipo === 'aberta' && (h ? fechaPatamar(p, q, meio, fixo) : fechaEscada(p, q, fixo, meio))) tipo = 'interna';
        atomos.push({ h, fixo, de: cortes[i]!, ate: cortes[i + 1]!, entre: [p?.chave ?? 'exterior', q?.chave ?? 'exterior'], tipo });
      }
    }
  };
  varrer(true, ys, xs);
  varrer(false, xs, ys);

  // Junta átomos colineares vizinhos, parando onde outra parede encosta.
  const cruza = (h: boolean, fixo: number, em: number): boolean =>
    atomos.some((o) => o.h !== h && Math.abs(o.fixo - em) < EPS && (Math.abs(o.de - fixo) < EPS || Math.abs(o.ate - fixo) < EPS));
  const trechos: Trecho[] = [];
  let seq = 0;
  const emitir = (a: Atomo): void => {
    trechos.push({
      chave: `t${++seq}`,
      a: a.h ? { x: a.de, y: a.fixo } : { x: a.fixo, y: a.de },
      b: a.h ? { x: a.ate, y: a.fixo } : { x: a.fixo, y: a.ate },
      entre: a.entre,
      tipo: a.tipo,
    });
  };
  let atual: Atomo | null = null;
  for (const a of atomos) {
    if (
      atual &&
      atual.h === a.h &&
      Math.abs(atual.fixo - a.fixo) < EPS &&
      Math.abs(atual.ate - a.de) < EPS &&
      atual.tipo === a.tipo &&
      atual.entre[0] === a.entre[0] &&
      atual.entre[1] === a.entre[1] &&
      !cruza(a.h, a.fixo, a.de)
    ) {
      atual.ate = a.ate;
      continue;
    }
    if (atual) emitir(atual);
    atual = { ...a };
  }
  if (atual) emitir(atual);
  return trechos;
}

export const comprimento = (t: Trecho): number => Math.abs(t.b.x - t.a.x) + Math.abs(t.b.y - t.a.y);

interface Ocupado {
  de: number;
  ate: number;
}

/** Maior vão livre de um trecho, descontados os cantos e o que já foi ocupado (mais `extra`, se houver). */
function livre(t: Trecho, ocupados: ReadonlyMap<string, Ocupado[]>, extra?: ReadonlyMap<string, Ocupado[]>): { de: number; ate: number } {
  const L = comprimento(t);
  const lista = ocupados.get(t.chave);
  const outros = extra?.get(t.chave);
  const usados = (outros ? [...(lista ?? []), ...outros] : [...(lista ?? [])]).sort((a, b) => a.de - b.de);
  let melhor = { de: 0, ate: 0 };
  let cursor = FOLGA_CANTO;
  for (const o of [...usados, { de: L - FOLGA_CANTO, ate: L }]) {
    if (o.de - cursor > melhor.ate - melhor.de) melhor = { de: cursor, ate: o.de };
    cursor = Math.max(cursor, o.ate);
  }
  return melhor;
}

function ocupar(ocupados: Map<string, Ocupado[]>, t: Trecho, centro: number, larguraVao: number): void {
  const lista = ocupados.get(t.chave) ?? [];
  lista.push({ de: centro - larguraVao / 2 - 0.12, ate: centro + larguraVao / 2 + 0.12 });
  ocupados.set(t.chave, lista);
}

const SOCIAL_DE_FRENTE: ReadonlySet<UsoAmbiente> = new Set(['sala', 'quarto']);

/** Área de janela recomendada e tipos candidatos por uso. */
export function regraJanela(uso: UsoAmbiente, area: number): { alvo: number; tipos: readonly TipoJanela[]; max: number } | null {
  if (uso === 'sala' || uso === 'jantar') return { alvo: area / 7, tipos: JANELAS_SALA, max: 3 };
  if (uso === 'quarto' || uso === 'escritorio') return { alvo: area / 8, tipos: JANELAS_QUARTO, max: 2 };
  if (uso === 'cozinha') return { alvo: area / 9, tipos: JANELAS_QUARTO.slice(1), max: 2 };
  if (uso === 'servico') return { alvo: 0.3, tipos: JANELAS_MENOR, max: 1 };
  if (uso === 'banho' || uso === 'lavabo') return { alvo: 0.3, tipos: JANELAS_BANHO, max: 1 };
  // Só o corredor comprido pede janela; o hall pequeno não é cômodo.
  if (uso === 'circulacao') return area >= 5 ? { alvo: 0.5, tipos: JANELAS_MENOR, max: 1 } : null;
  return null;
}

/** Do ponto sai uma parede perpendicular ao trecho para o lado em que a folha gira (há onde ela encostar). */
function temCanto(trechos: readonly Trecho[], t: Trecho, q: { x: number; y: number }, sentido: number): boolean {
  const deitado = Math.abs(t.a.y - t.b.y) < EPS;
  const lado = { x: q.x + (deitado ? 0 : sentido * 0.1), y: q.y + (deitado ? sentido * 0.1 : 0) };
  return trechos.some((o) => {
    if (o.tipo === 'aberta' || Math.abs(o.a.y - o.b.y) < EPS === deitado) return false;
    return deitado
      ? Math.abs(o.a.x - q.x) < EPS && lado.y >= o.a.y - EPS && lado.y <= o.b.y + EPS
      : Math.abs(o.a.y - q.y) < EPS && lado.x >= o.a.x - EPS && lado.x <= o.b.x + EPS;
  });
}

/** Para que lado do trecho (+1: y ou x crescente) a folha gira: para a rua nas portas externas, senão para dentro de casa. */
function sentidoDaFolha(comodos: readonly Comodo[], t: Trecho, destino: string): number {
  const outro = t.entre[0] === destino ? t.entre[1] : t.entre[0];
  const aberto = (chave: string): boolean => ehAberto(comodos.find((c) => c.chave === chave)?.uso ?? 'sala');
  const gira = outro === 'exterior' ? outro : aberto(destino) ? outro : destino;
  const deitado = Math.abs(t.a.y - t.b.y) < EPS;
  const x = (t.a.x + t.b.x) / 2 + (deitado ? 0 : 0.05);
  const y = (t.a.y + t.b.y) / 2 + (deitado ? 0.05 : 0);
  return (donoEm(comodos, x, y)?.chave ?? 'exterior') === gira ? 1 : -1;
}

/** Quadrado varrido pela folha: a largura da porta ao longo da parede e outro tanto para o lado do giro. */
function areaDoGiro(t: Trecho, posicao: number, largura: number, sentido: number): Ret {
  const deitado = Math.abs(t.a.y - t.b.y) < EPS;
  const inicio = (deitado ? t.a.x : t.a.y) + posicao - largura / 2;
  const fixo = deitado ? t.a.y : t.a.x;
  const [de, ate] = sentido > 0 ? [fixo, fixo + largura] : [fixo - largura, fixo];
  return deitado ? { x0: inicio, y0: de, x1: inicio + largura, y1: ate } : { x0: de, y0: inicio, x1: ate, y1: inicio + largura };
}

/** Marca como ocupado o que um trecho tem encostado no vão da escada: porta ali daria no vazio ou nos degraus. */
function bloquearPelaEscada(trechos: readonly Trecho[], vao: Ret, ocupados: Map<string, Ocupado[]>): void {
  for (const t of trechos) {
    const deitado = Math.abs(t.a.y - t.b.y) < EPS;
    const fixo = deitado ? t.a.y : t.a.x;
    const bordas = deitado ? [vao.y0, vao.y1] : [vao.x0, vao.x1];
    // Porta a menos de um passo da escada daria nos degraus.
    if (!bordas.some((b) => Math.abs(b - fixo) < LIVRE_DIANTE_DA_ESCADA)) continue;
    const inicio = deitado ? t.a.x : t.a.y;
    const de = (deitado ? vao.x0 : vao.y0) - inicio;
    const ate = (deitado ? vao.x1 : vao.y1) - inicio;
    if (ate <= 0.05 || de >= comprimento(t) - 0.05) continue;
    ocupados.set(t.chave, [...(ocupados.get(t.chave) ?? []), { de: de - 0.05, ate: ate + 0.05 }]);
  }
}

/** Folga entre a projeção da escada e um vão de janela na parede em que ela encosta (m). */
const FOLGA_ESCADA_JANELA = 0.1;

function bloquearJanelasNaEscada(trechos: readonly Trecho[], vao: Ret, ocupados: Map<string, Ocupado[]>): void {
  for (const t of trechos) {
    const deitado = Math.abs(t.a.y - t.b.y) < EPS;
    const fixo = deitado ? t.a.y : t.a.x;
    if (!(deitado ? [vao.y0, vao.y1] : [vao.x0, vao.x1]).some((b) => Math.abs(b - fixo) < 0.25)) continue;
    const inicio = deitado ? t.a.x : t.a.y;
    const de = (deitado ? vao.x0 : vao.y0) - inicio - FOLGA_ESCADA_JANELA;
    const ate = (deitado ? vao.x1 : vao.y1) - inicio + FOLGA_ESCADA_JANELA;
    if (ate <= 0 || de >= comprimento(t)) continue;
    ocupados.set(t.chave, [...(ocupados.get(t.chave) ?? []), { de, ate }]);
  }
}

/** Sobreposição tolerada entre os giros de duas portas (m): negativa = pede folga entre eles. */
const FOLGA_DE_GIRO = -0.02;

interface PortasPostas {
  readonly ocupados: Map<string, Ocupado[]>;
  readonly portas: PortaNoTrecho[];
  readonly falhas: Ligacao[];
  /** Portas cuja folha bate na de outra. */
  readonly choques: Ligacao[];
}

/** Coloca as portas na ordem dada: cada uma toma o melhor canto que as anteriores deixaram. */
function colocarPortas(pav: PavimentoPlano, trechos: readonly Trecho[], ligacoes: readonly Ligacao[], vaoEscada?: Ret): PortasPostas {
  const ocupados = new Map<string, Ocupado[]>();
  const portas: PortaNoTrecho[] = [];
  const falhas: Ligacao[] = [];
  const giros: Ret[] = [];
  const choques: Ligacao[] = [];
  // Portas mantêm um passo da escada; as janelas só a parede encostada (abaixo).
  const daEscada = new Map<string, Ocupado[]>();
  if (vaoEscada) bloquearPelaEscada(trechos, vaoEscada, daEscada);

  const frente = Math.min(...pav.comodos.flatMap((c) => c.rets.map((r) => r.y0)));
  const fundos = Math.max(...pav.comodos.flatMap((c) => c.rets.map((r) => r.y1)));
  for (const l of ligacoes) {
    // A entrada pela sala quer a fachada da frente; a saída de serviço pela cozinha, os lados e os fundos.
    const peso = l.b !== 'exterior' || l.tipo !== 'entrada' ? 0 : l.a === 'sala' ? 1 : -1;
    const daFrente = (t: Trecho): number => (Math.abs(t.a.y - frente) < EPS && Math.abs(t.b.y - frente) < EPS ? peso : 0);
    // A porta de correr para o quintal vai na parede dos fundos, nunca na frente.
    const quintal = l.tipo === 'correr' && l.b === 'exterior';
    const aosFundos = (t: Trecho): number => (quintal && Math.abs(t.a.y - t.b.y) < EPS ? (Math.abs(t.a.y - fundos) < EPS ? 2 : Math.abs(t.a.y - frente) < EPS ? -2 : 1) : 0);
    if (l.tipo === 'aberta') {
      // Passagem aberta pede lado comum: sem ele o ambiente fica sem acesso.
      const junta = trechos.some((t) => comprimento(t) >= 0.6 && ((t.entre[0] === l.a && t.entre[1] === l.b) || (t.entre[0] === l.b && t.entre[1] === l.a)));
      if (l.b !== 'exterior' && !junta) falhas.push(l);
      continue;
    }
    const larguraVao = LARGURA_PORTA[l.tipo];
    const entrada = l.tipo === 'entrada' && l.a !== 'cozinha' && l.a !== 'servico';
    const paralelaARua = (c: { t: Trecho; noInicio: boolean; noFim: boolean }): number =>
      entrada && Math.abs(c.t.a.y - c.t.b.y) < EPS && (c.noInicio || c.noFim) ? 1 : 0;
    const candidatos = trechos
      .filter((t) => t.tipo !== 'aberta' && ((t.entre[0] === l.a && t.entre[1] === l.b) || (t.entre[0] === l.b && t.entre[1] === l.a)))
      .map((t) => {
        const vao = livre(t, ocupados, daEscada);
        const sentido = sentidoDaFolha(pav.comodos, t, l.a);
        // Cantos alcançáveis: parede perpendicular na ponta e o vão livre chegando até ela.
        return {
          t,
          vao,
          sentido,
          noInicio: vao.de <= FOLGA_CANTO + EPS && temCanto(trechos, t, t.a, sentido),
          noFim: vao.ate >= comprimento(t) - FOLGA_CANTO - EPS && temCanto(trechos, t, t.b, sentido),
        };
      })
      .filter((c) => c.vao.ate - c.vao.de >= larguraVao + 0.02)
      .sort(
        (x, y) =>
          paralelaARua(y) - paralelaARua(x) ||
          aosFundos(y.t) - aosFundos(x.t) || daFrente(y.t) - daFrente(x.t) || Number(y.noInicio || y.noFim) - Number(x.noInicio || x.noFim) || y.vao.ate - y.vao.de - (x.vao.ate - x.vao.de),
      );
    if (!candidatos[0]) {
      if (!l.opcional) falhas.push(l);
      continue;
    }
    // Vale a primeira posição que encosta num canto sem cruzar o giro de outra porta; o cruzamento pesa mais.
    const gira = l.tipo !== 'correr' && l.tipo !== 'vao';
    let escolhida: { c: (typeof candidatos)[number]; alinhamento: PortaNoTrecho['alinhamento']; posicao: number; giro: Ret | null; custo: number } | undefined;
    busca: for (const c of candidatos) {
      const preferido = l.alinhamento ?? (!gira ? 'centro' : c.noInicio || !c.noFim ? 'inicio' : 'fim');
      for (const alinhamento of l.alinhamento ? [preferido] : [preferido, ...(['inicio', 'fim', 'centro'] as const).filter((a) => a !== preferido)]) {
        const { de, ate } = c.vao;
        const boneca = Math.min(0.12, (ate - de - larguraVao) / 2);
        const posicao =
          alinhamento === 'centro' ? (de + ate) / 2 : alinhamento === 'inicio' ? de + boneca + larguraVao / 2 : ate - boneca - larguraVao / 2;
        const giro = gira ? areaDoGiro(c.t, posicao, larguraVao, c.sentido) : null;
        const livreDeGiro = !giro || giros.every((g) => Math.min(g.x1, giro.x1) - Math.max(g.x0, giro.x0) < FOLGA_DE_GIRO || Math.min(g.y1, giro.y1) - Math.max(g.y0, giro.y0) < FOLGA_DE_GIRO);
        const noCanto = !gira || (alinhamento === 'inicio' && c.noInicio) || (alinhamento === 'fim' && c.noFim);
        const custo = (livreDeGiro ? 0 : 2) + (noCanto ? 0 : 1);
        if (!escolhida || custo < escolhida.custo) escolhida = { c, alinhamento, posicao, giro, custo };
        if (custo === 0) break busca;
      }
    }
    const { c: escolhido, alinhamento, posicao, giro } = escolhida!;
    if (escolhida!.custo >= 2) choques.push(l);
    if (giro) giros.push(giro);
    ocupar(ocupados, escolhido.t, posicao, larguraVao);
    portas.push({ trecho: escolhido.t, destino: l.a, tipo: l.tipo, largura: larguraVao, alinhamento, posicao: r4(posicao) });
  }
  return { ocupados, portas, falhas, choques };
}

export function geometriaDe(pav: PavimentoPlano, vaoEscada?: Ret): GeometriaPavimento {
  const trechos = trechosDe(pav, vaoEscada);
  const usoDe = new Map(pav.comodos.map((c) => [c.chave, c.uso] as const));
  // Sem parede comum no tamanho mínimo a porta não cabe em ordem nenhuma: dispensa o resto da geometria.
  for (const l of pav.ligacoes) {
    const comum = (t: Trecho): boolean => (t.entre[0] === l.a && t.entre[1] === l.b) || (t.entre[0] === l.b && t.entre[1] === l.a);
    const tipo = l.tipo;
    if (tipo === 'aberta') {
      if (l.b !== 'exterior' && !trechos.some((t) => comprimento(t) >= 0.6 && comum(t))) return { trechos, portas: [], janelas: [], falhas: [l] };
    } else if (!l.opcional && !trechos.some((t) => t.tipo !== 'aberta' && comprimento(t) >= LARGURA_PORTA[tipo] && comum(t))) {
      return { trechos, portas: [], janelas: [], falhas: [l] };
    }
  }
  let postas = colocarPortas(pav, trechos, pav.ligacoes, vaoEscada);
  // Folhas que se chocam: a porta prejudicada escolhe primeiro e a outra se acomoda.
  let ordem = pav.ligacoes;
  for (let vez = 0; vez < 3 && postas.choques.length > 0; vez++) {
    const primeiro = postas.choques;
    ordem = [...primeiro, ...ordem.filter((l) => !primeiro.includes(l))];
    const outra = colocarPortas(pav, trechos, ordem, vaoEscada);
    if (outra.falhas.length <= postas.falhas.length && outra.choques.length < postas.choques.length) postas = outra;
  }
  const { ocupados, portas, falhas } = postas;
  // Planta com porta que não coube é descartada antes de abrir janelas.
  if (falhas.length > 0) return { trechos, portas, janelas: [], falhas };

  // A escada não passa na frente de janela: o trecho de parede encostado nela fica cego.
  if (vaoEscada) bloquearJanelasNaEscada(trechos, vaoEscada, ocupados);
  const janelas: JanelaNoTrecho[] = [];
  const frente = Math.min(...pav.comodos.flatMap((c) => c.rets.map((r) => r.y0)));
  const ladoDeFora = (t: Trecho, chave: string): number => {
    const outro = t.entre[0] === chave ? t.entre[1] : t.entre[0];
    if (outro === 'exterior') return 0;
    const uso = usoDe.get(outro);
    return uso === 'varanda' ? 1 : uso === 'garagem' ? 2 : -1;
  };
  const naFrente = (t: Trecho): boolean => Math.abs(t.a.y - frente) < EPS && Math.abs(t.b.y - frente) < EPS;
  for (const c of pav.comodos) {
    const regra = regraJanela(c.uso, areaComodo(c));
    if (!regra) continue;
    const externos = trechos.filter((t) => t.tipo === 'externa' && (t.entre[0] === c.chave || t.entre[1] === c.chave) && ladoDeFora(t, c.chave) >= 0);
    let area = 0;
    for (let n = 0; n < regra.max && area < regra.alvo - 0.01; n++) {
      // Preferência: fachada livre antes da varanda e da garagem; depois o maior vão.
      const vagas = externos
        .map((t) => ({ t, vao: livre(t, ocupados), peso: ladoDeFora(t, c.chave) }))
        .map((v) => ({ ...v, cabe: v.vao.ate - v.vao.de }))
        .filter((v) => v.cabe >= regra.tipos[regra.tipos.length - 1]!.largura + 0.1)
        // A primeira janela de sala e quarto compõe a fachada da frente, quando há parede livre ali.
        .sort((x, y) => x.peso - y.peso || (n === 0 && SOCIAL_DE_FRENTE.has(c.uso) ? Number(naFrente(y.t)) - Number(naFrente(x.t)) : 0) || y.cabe - x.cabe);
      const vaga = vagas[0];
      if (!vaga) break;
      const falta = regra.alvo - area;
      const cabem = regra.tipos.filter((t) => t.largura + 0.1 <= vaga.cabe);
      // O menor tipo que já completa a área; se nenhum completa, o maior que couber.
      const tipo = [...cabem].reverse().find((t) => t.area >= falta - 0.01) ?? cabem[0]!;
      const posicao = (vaga.vao.de + vaga.vao.ate) / 2;
      ocupar(ocupados, vaga.t, posicao, tipo.largura);
      janelas.push({ trecho: vaga.t, ambiente: c.chave, tipoId: tipo.id, largura: tipo.largura, area: tipo.area, posicao: r4(posicao) });
      area += tipo.area;
    }
  }
  return { trechos, portas, janelas, falhas };
}

export function caixaDe(comodos: readonly Comodo[]): Ret {
  const rets = comodos.flatMap((c) => c.rets);
  return {
    x0: Math.min(...rets.map((r) => r.x0)),
    y0: Math.min(...rets.map((r) => r.y0)),
    x1: Math.max(...rets.map((r) => r.x1)),
    y1: Math.max(...rets.map((r) => r.y1)),
  };
}
