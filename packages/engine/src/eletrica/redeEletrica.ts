import { circuitoDoComponente, ehQuadro, isComponent, notaDe, type Component, type Id, type Project } from '@hestia/model';
import { classeDoPonto, classeEletrica } from './classeEletrica.ts';
import { caminhosDoQuadro, comprimentoDaPeca, vizinhosDaRede } from './comprimentoCircuito.ts';

/*
 * Rede elétrica como GRAFO FÍSICO (ficha M59): quadro, eletrodutos e eletrocalhas, caixas e dispositivos. O circuito é só um
 * agrupamento lógico: uma caixa pode ter dispositivos de circuitos diferentes (tomada e interruptor no mesmo espelho), uma caixa
 * de passagem serve vários circuitos e um eletroduto leva vários circuitos. As funções são puras (não alteram o projeto, não
 * lançam) e todos os limites vêm das notas de projeto (`notaDe`): são AVISOS, nunca bloqueios.
 */

export type TipoNoRede = 'quadro' | 'eletroduto' | 'eletrocalha' | 'caixa' | 'dispositivo' | 'luminaria' | 'outro';

export interface NoRede {
  id: Id;
  tipo: TipoNoRede;
  /** Caixa onde o dispositivo está (`Component.caixaId`), quando existe. */
  caixaId?: Id;
  /** Circuitos que passam por este nó (no dispositivo, o circuito dele). */
  circuitoIds: Id[];
}

export interface RedeEletrica {
  nos: Record<Id, NoRede>;
  /** Pares de ids, cada um uma vez, em ordem de id. */
  arestas: [Id, Id][];
  /** Dispositivos de cada caixa (inclui as caixas sem nenhum). */
  dispositivosDaCaixa: Record<Id, Id[]>;
}

export type CodigoAvisoRede =
  | 'dispositivo_sem_caixa'
  | 'caixa_vazia'
  | 'caixa_acima_do_limite'
  | 'eletroduto_acima_do_limite'
  | 'caixa_passagem_acima_do_limite'
  | 'trecho_sem_caixa_longo'
  | 'curvas_entre_caixas'
  | 'circuito_sem_quadro'
  | 'ponto_sem_caminho'
  | 'caixa_sem_eletroduto';

export interface AvisoRede {
  codigo: CodigoAvisoRede;
  elementId: Id;
  circuitoId?: Id;
  valor?: number;
  limite?: number;
}

/** Tipo do nó de um componente (`outro` = não é da rede elétrica). */
export function tipoDoNoEletrico(p: Project, c: Component): TipoNoRede {
  if (ehQuadro(c as unknown)) return 'quadro';
  const categoria = p.componentFamilies?.[c.familyId]?.categoria;
  if (categoria === 'eletroduto' && /calha/.test(c.familyId)) return 'eletrocalha';
  const k = classeEletrica(p, c);
  if (k === 'quadro') return 'quadro';
  if (k === 'eletroduto' || k === 'corrugado' || k === 'curva' || k === 'luva') return 'eletroduto';
  if (k === 'caixa') return 'caixa';
  if (classeDoPonto(p, c) === 'luminaria') return 'luminaria';
  if (k === 'tomada' || k === 'interruptor') return 'dispositivo';
  if (k === 'outros' && categoria === 'dispositivo_eletrico') return 'dispositivo';
  return 'outro';
}

const ehTrecho = (t: TipoNoRede): boolean => t === 'eletroduto' || t === 'eletrocalha';
const ehPonto = (t: TipoNoRede): boolean => t === 'dispositivo' || t === 'luminaria';

function componentes(p: Project): Component[] {
  return Object.values(p.elements).filter(isComponent).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** Limite de uma nota de projeto, ou `undefined` quando a chave não existe (nunca lança). */
function limite(p: Project, chave: string): number | undefined {
  const v = notaDe(p, chave);
  return Number.isFinite(v) ? v : undefined;
}

// --- Caminhos dos circuitos até o quadro (um Dijkstra por quadro, guardado por projeto) -----------------------------------

type Caminhos = ReturnType<typeof caminhosDoQuadro>;
const CAMINHOS = new WeakMap<Project, Map<Id, Caminhos>>();

function caminhosDoProjeto(p: Project, quadroId: Id): Caminhos {
  let porQuadro = CAMINHOS.get(p);
  if (!porQuadro) {
    porQuadro = new Map();
    CAMINHOS.set(p, porQuadro);
  }
  let c = porQuadro.get(quadroId);
  if (!c) {
    c = caminhosDoQuadro(p, quadroId);
    porQuadro.set(quadroId, c);
  }
  return c;
}

/** Nós do caminho do ponto até o quadro (o ponto incluído, o quadro de fora); `[]` quando a rede não o alcança. */
function caminhoDoPonto(p: Project, quadroId: Id, pontoId: Id): Id[] {
  const { dist, anterior } = caminhosDoProjeto(p, quadroId);
  if (!dist.has(pontoId)) return [];
  const out: Id[] = [];
  for (let no: Id | undefined = pontoId; no !== undefined && no !== quadroId; no = anterior.get(no)) out.push(no);
  return out;
}

const PASSAGENS = new WeakMap<Project, Map<Id, Set<Id>>>();

/** Circuitos que passam por cada nó, pelos caminhos mais curtos dos pontos até o quadro do circuito. */
function circuitosPorNo(p: Project): Map<Id, Set<Id>> {
  const guardado = PASSAGENS.get(p);
  if (guardado) return guardado;
  const marcas = new Map<Id, Set<Id>>();
  for (const circuito of Object.values(p.circuitosEletricos ?? {})) {
    if (circuito.quadroId === undefined || !isComponent(p.elements[circuito.quadroId])) continue;
    for (const ponto of circuito.pontos) {
      for (const no of caminhoDoPonto(p, circuito.quadroId, ponto.componenteId)) {
        const s = marcas.get(no) ?? new Set<Id>();
        s.add(circuito.id);
        marcas.set(no, s);
      }
    }
  }
  PASSAGENS.set(p, marcas);
  return marcas;
}

const ordenados = (s: Iterable<Id>): Id[] => [...s].sort();

// --- Grafo -------------------------------------------------------------------------------------------------------------

/** Monta o grafo físico: nós, arestas (ligações gravadas mais o dispositivo dentro da caixa) e dispositivos de cada caixa. */
export function montarRedeEletrica(p: Project): RedeEletrica {
  const nos: Record<Id, NoRede> = {};
  const passam = circuitosPorNo(p);
  for (const c of componentes(p)) {
    const tipo = tipoDoNoEletrico(p, c);
    if (tipo === 'outro') continue;
    const circuitoIds = ehPonto(tipo)
      ? [circuitoDoComponente(p.circuitosEletricos ?? {}, c.id)?.id].filter((x): x is Id => x !== undefined)
      : tipo === 'quadro'
        ? Object.values(p.circuitosEletricos ?? {}).filter((x) => x.quadroId === c.id).map((x) => x.id).sort()
        : ordenados(passam.get(c.id) ?? []);
    nos[c.id] = { id: c.id, tipo, ...(c.caixaId !== undefined ? { caixaId: c.caixaId } : {}), circuitoIds };
  }
  const arestas: [Id, Id][] = [];
  const dispositivosDaCaixa: Record<Id, Id[]> = {};
  for (const [id, no] of Object.entries(nos)) if (no.tipo === 'caixa') dispositivosDaCaixa[id] = [];
  const viz = vizinhosDaRede(p);
  for (const a of Object.keys(nos).sort()) {
    for (const b of ordenados(viz.get(a) ?? [])) {
      if (!nos[b] || a >= b) continue;
      arestas.push([a, b]);
      const [na, nb] = [nos[a]!, nos[b]!];
      const [caixa, ponto] = na.tipo === 'caixa' ? [na, nb] : nb.tipo === 'caixa' ? [nb, na] : [undefined, undefined];
      if (caixa && ponto && ehPonto(ponto.tipo)) dispositivosDaCaixa[caixa.id]!.push(ponto.id);
    }
  }
  for (const lista of Object.values(dispositivosDaCaixa)) lista.sort();
  return { nos, arestas, dispositivosDaCaixa };
}

/** Circuitos que passam por cada eletroduto e eletrocalha (os circuitos dos pontos "à jusante", pelo caminho até o quadro). */
export function circuitosPorTrecho(p: Project): Record<Id, Id[]> {
  const out: Record<Id, Id[]> = {};
  const passam = circuitosPorNo(p);
  for (const c of componentes(p)) {
    if (!ehTrecho(tipoDoNoEletrico(p, c))) continue;
    out[c.id] = ordenados(passam.get(c.id) ?? []);
  }
  return out;
}

/** Maior número de circuitos num mesmo eletroduto do trajeto do circuito até o quadro (1 quando não há trajeto). Contrato da M65. */
export function circuitosAgrupadosDoCircuito(p: Project, circuitoId: Id): number {
  const circuito = p.circuitosEletricos?.[circuitoId];
  if (!circuito || circuito.quadroId === undefined || !isComponent(p.elements[circuito.quadroId])) return 1;
  const passam = circuitosPorNo(p);
  let maior = 1;
  for (const ponto of circuito.pontos) {
    for (const no of caminhoDoPonto(p, circuito.quadroId, ponto.componenteId)) {
      const e = p.elements[no];
      if (!isComponent(e) || !ehTrecho(tipoDoNoEletrico(p, e))) continue;
      maior = Math.max(maior, passam.get(no)?.size ?? 1);
    }
  }
  return maior;
}

// --- Verificações ------------------------------------------------------------------------------------------------------

/** Chave da nota do limite de dispositivos da caixa, pelo id da família; `undefined` para a caixa de passagem e as desconhecidas. */
function chaveDoLimiteDaCaixa(familyId: string): string | undefined {
  if (/4x2/.test(familyId)) return 'eletrica.maxDispositivosCaixa4x2';
  if (/4x4/.test(familyId)) return 'eletrica.maxDispositivosCaixa4x4';
  if (/octogonal/.test(familyId)) return 'eletrica.maxDispositivosCaixaOctogonal';
  return undefined;
}

/**
 * Corridas de eletroduto rígido entre caixas, quadros e dispositivos: componentes conexos de peças `eletroduto`, `luva` e `curva`
 * (o corrugado, flexível, não entra). Cada corrida traz as peças e, na ordem do projeto, quais são curvas.
 */
function corridas(p: Project, nos: Record<Id, NoRede>, viz: Map<Id, Set<Id>>): { pecas: Id[]; curvas: Id[] }[] {
  const rigido = (id: Id): boolean => {
    const c = p.elements[id];
    if (!isComponent(c) || nos[id]?.tipo !== 'eletroduto') return false;
    const k = classeEletrica(p, c);
    return k === 'eletroduto' || k === 'luva' || k === 'curva';
  };
  const visto = new Set<Id>();
  const saida: { pecas: Id[]; curvas: Id[] }[] = [];
  for (const inicio of Object.keys(nos).sort()) {
    if (visto.has(inicio) || !rigido(inicio)) continue;
    const pecas: Id[] = [];
    const fila = [inicio];
    visto.add(inicio);
    while (fila.length > 0) {
      const id = fila.pop()!;
      pecas.push(id);
      for (const v of viz.get(id) ?? []) {
        if (!visto.has(v) && rigido(v)) {
          visto.add(v);
          fila.push(v);
        }
      }
    }
    pecas.sort();
    saida.push({ pecas, curvas: pecas.filter((id) => classeEletrica(p, p.elements[id] as Component) === 'curva') });
  }
  return saida;
}

/** Trechos retos de uma corrida: o que sobra das peças depois de tirar as curvas, em componentes conexos, com o comprimento (mm). */
function trechosRetos(p: Project, corrida: { pecas: Id[]; curvas: Id[] }, viz: Map<Id, Set<Id>>): { pecas: Id[]; mm: number }[] {
  const curvas = new Set(corrida.curvas);
  const retas = corrida.pecas.filter((id) => !curvas.has(id));
  const conjunto = new Set(retas);
  const visto = new Set<Id>();
  const saida: { pecas: Id[]; mm: number }[] = [];
  for (const inicio of retas) {
    if (visto.has(inicio)) continue;
    const pecas: Id[] = [];
    const fila = [inicio];
    visto.add(inicio);
    while (fila.length > 0) {
      const id = fila.pop()!;
      pecas.push(id);
      for (const v of viz.get(id) ?? []) {
        if (!visto.has(v) && conjunto.has(v)) {
          visto.add(v);
          fila.push(v);
        }
      }
    }
    const mm = pecas.reduce((s, id) => s + comprimentoDaPeca(p, p.elements[id] as Component) * 1000, 0);
    saida.push({ pecas: pecas.sort(), mm });
  }
  return saida;
}

/**
 * Avisos da rede física, todos configuráveis pelas notas de projeto (nunca bloqueiam). `circuito_sem_quadro` e `ponto_sem_caminho`
 * continuam sendo do `diagnosticarEletrica`: a lista única da M58 junta as duas fontes sem duplicar.
 */
export function verificarRedeEletrica(p: Project): AvisoRede[] {
  const avisos: AvisoRede[] = [];
  const rede = montarRedeEletrica(p);
  const viz = vizinhosDaRede(p);
  const ids = Object.keys(rede.nos).sort();
  const maxEletroduto = limite(p, 'eletrica.maxCircuitosPorEletroduto');
  const maxPassagem = limite(p, 'eletrica.maxCircuitosPorCaixaPassagem');

  for (const id of ids) {
    const no = rede.nos[id]!;
    const c = p.elements[id] as Component;
    if (no.tipo === 'dispositivo' && p.componentFamilies?.[c.familyId]?.hospedagem === 'parede') {
      const dentro = c.caixaId !== undefined && isComponent(p.elements[c.caixaId]);
      const ligadoACaixa = [...(viz.get(id) ?? [])].some((v) => rede.nos[v]?.tipo === 'caixa');
      const proprioConjunto = c.caixaEmbutida === true && p.componentFamilies?.[c.familyId]?.caixaEmbutida !== undefined;
      if (!dentro && !ligadoACaixa && !proprioConjunto) avisos.push({ codigo: 'dispositivo_sem_caixa', elementId: id });
    }
    if (no.tipo === 'caixa') {
      const dispositivos = rede.dispositivosDaCaixa[id] ?? [];
      const vizinhosRede = [...(viz.get(id) ?? [])].filter((v) => rede.nos[v] !== undefined);
      if (dispositivos.length === 0 && vizinhosRede.length === 0) avisos.push({ codigo: 'caixa_vazia', elementId: id });
      const chave = chaveDoLimiteDaCaixa(c.familyId);
      const max = chave === undefined ? undefined : limite(p, chave);
      if (max !== undefined && dispositivos.length > max) avisos.push({ codigo: 'caixa_acima_do_limite', elementId: id, valor: dispositivos.length, limite: max });
      if (/passagem/.test(c.familyId) && maxPassagem !== undefined && no.circuitoIds.length > maxPassagem) {
        avisos.push({ codigo: 'caixa_passagem_acima_do_limite', elementId: id, valor: no.circuitoIds.length, limite: maxPassagem });
      }
      const temEletroduto = vizinhosRede.some((v) => ehTrecho(rede.nos[v]!.tipo));
      if (dispositivos.length > 0 && !temEletroduto) avisos.push({ codigo: 'caixa_sem_eletroduto', elementId: id });
    }
    if (no.tipo === 'eletroduto' && maxEletroduto !== undefined) {
      const k = classeEletrica(p, c);
      if ((k === 'eletroduto' || k === 'corrugado') && no.circuitoIds.length > maxEletroduto) {
        avisos.push({ codigo: 'eletroduto_acima_do_limite', elementId: id, valor: no.circuitoIds.length, limite: maxEletroduto });
      }
    }
  }

  const maxSemCaixa = limite(p, 'eletroduto.maxTrechoSemCaixa');
  const maxCurvas = limite(p, 'eletroduto.maxCurvasEntreCaixas');
  for (const corrida of corridas(p, rede.nos, viz)) {
    if (maxCurvas !== undefined && corrida.curvas.length > maxCurvas) {
      avisos.push({ codigo: 'curvas_entre_caixas', elementId: corrida.curvas[0]!, valor: corrida.curvas.length, limite: maxCurvas });
    }
    if (maxSemCaixa === undefined) continue;
    for (const reto of trechosRetos(p, corrida, viz)) {
      if (reto.mm <= maxSemCaixa) continue;
      const maior = [...reto.pecas].sort((a, b) => comprimentoDaPeca(p, p.elements[b] as Component) - comprimentoDaPeca(p, p.elements[a] as Component))[0]!;
      avisos.push({ codigo: 'trecho_sem_caixa_longo', elementId: maior, valor: Math.round(reto.mm), limite: maxSemCaixa });
    }
  }
  return avisos;
}
