import { isDraft, original } from 'immer';
import type { Command } from './commands.ts';
import type { Element, Id, Project } from './types.ts';

/**
 * Índice preguiçoso de relações entre elementos, construído a partir do snapshot
 * imutável (`original(p.elements)` quando dentro de um draft do Immer) até um comando mudar as relações
 * (`marcarRelacoesMudaram`): os comandos seguintes do mesmo rascunho leem o estado vivo.
 *
 * Evita varrer todos os elementos através de Proxies do Immer durante comandos
 * de edição (`transform`, `updateElements`, `deleteElements`, `setWallEnds`, etc.).
 */

export interface IndiceElementos {
  readonly paredes: Id[];
  readonly paredesPorNivel: Map<Id, Id[]>;
  readonly cortinas: Id[];
  readonly cortinasEmbutidas: Id[];
  readonly pecasHospedadas: Id[];
  readonly pecasPorHospedeiro: Map<Id, Id[]>;
  readonly aberturasPorParede: Map<Id, Id[]>;
  readonly guardaCorpos: Id[];
  readonly guardaCorposPorHospedeiro: Map<Id, Id[]>;
  readonly sapatasPorPilar: Map<Id, Id[]>;
  readonly regioesPorTerreno: Map<Id, Id[]>;
  readonly trepadeirasPorParede: Map<Id, Id[]>;
  readonly vegetacaoPorHospedeiro: Map<Id, Id[]>;
}

const cacheIndices = new WeakMap<object, IndiceElementos>();
/** Rascunhos (ou objetos) cujas relações já mudaram: daí em diante vale o estado vivo, não o de antes do comando. */
const mudados = new WeakSet<object>();

/** Campos de um patch que mudam quem se relaciona com quem. */
const CAMPOS_DE_RELACAO = ['kind', 'levelId', 'hostId', 'hospedeiro', 'hospedeiroId', 'curtain', 'terrenoId', 'columnId'];

/** O comando mantém o índice válido (só move ou troca valores)? Num lote, cada filho responde por si. */
export function preservaRelacoes(c: Command): boolean {
  switch (c.type) {
    case 'batch':
    case 'setWallEnds':
      return true;
    case 'transform':
      return !c.copy;
    case 'updateElements':
    case 'updateComponent':
      return !CAMPOS_DE_RELACAO.some((k) => k in c.patch);
    default:
      return false;
  }
}

/** Depois de um comando que cria, apaga ou religa elementos: o próximo índice é montado do estado vivo. */
export function marcarRelacoesMudaram(p: Project): void {
  mudados.add(p.elements);
  cacheIndices.delete(p.elements);
}

function adicionar(mapa: Map<Id, Id[]>, chave: Id, valor: Id): void {
  let lista = mapa.get(chave);
  if (!lista) {
    lista = [];
    mapa.set(chave, lista);
  }
  lista.push(valor);
}

/** Rascunhos que já receberam um comando: os valores de antes do comando atual não são mais os originais. */
const usados = new WeakSet<object>();

export function marcarRascunhoUsado(p: Project): void {
  usados.add(p.elements);
}

function originalDe(els: Project['elements']): Project['elements'] {
  if (!isDraft(els)) return els;
  return original(els) ?? els;
}

/** Elementos como estavam antes do comando atual: o original do rascunho só enquanto nenhum comando anterior o alterou. */
export function lerOriginalElements(p: Project): Project['elements'] {
  const els = p.elements;
  return mudados.has(els) || usados.has(els) ? els : originalDe(els);
}

/** Devolve o índice de relações para `p.elements` sem criar proxies de leitura no Immer. */
export function obterIndiceElementos(p: Project): IndiceElementos {
  // As relações só mudam com `marcarRelacoesMudaram`: até lá o original vale, mesmo com outros valores já alterados.
  const orig = mudados.has(p.elements) ? p.elements : originalDe(p.elements);
  const hit = cacheIndices.get(orig);
  if (hit) return hit;

  const paredes: Id[] = [];
  const paredesPorNivel = new Map<Id, Id[]>();
  const cortinas: Id[] = [];
  const cortinasEmbutidas: Id[] = [];
  const pecasHospedadas: Id[] = [];
  const pecasPorHospedeiro = new Map<Id, Id[]>();
  const aberturasPorParede = new Map<Id, Id[]>();
  const guardaCorpos: Id[] = [];
  const guardaCorposPorHospedeiro = new Map<Id, Id[]>();
  const sapatasPorPilar = new Map<Id, Id[]>();
  const regioesPorTerreno = new Map<Id, Id[]>();
  const trepadeirasPorParede = new Map<Id, Id[]>();
  const vegetacaoPorHospedeiro = new Map<Id, Id[]>();

  const keys = Object.keys(orig);
  for (let i = 0; i < keys.length; i++) {
    const e: Element | undefined = orig[keys[i]!];
    if (!e) continue;
    switch (e.kind) {
      case 'wall':
        paredes.push(e.id);
        adicionar(paredesPorNivel, e.levelId, e.id);
        if (e.curtain) {
          cortinas.push(e.id);
          if (e.curtain.host) cortinasEmbutidas.push(e.id);
        }
        break;
      case 'door':
      case 'window':
        adicionar(aberturasPorParede, e.hostId, e.id);
        break;
      case 'component':
        if (e.hospedeiro) {
          pecasHospedadas.push(e.id);
          adicionar(pecasPorHospedeiro, e.hospedeiro.id, e.id);
        }
        break;
      case 'railing':
        guardaCorpos.push(e.id);
        if (e.hospedeiro.tipo === 'escada') adicionar(guardaCorposPorHospedeiro, e.hospedeiro.escadaId, e.id);
        else if (e.hospedeiro.tipo === 'rampa') adicionar(guardaCorposPorHospedeiro, e.hospedeiro.rampaId, e.id);
        break;
      case 'footing':
        if (e.columnId) adicionar(sapatasPorPilar, e.columnId, e.id);
        break;
      case 'terrainRegion':
        adicionar(regioesPorTerreno, e.terrenoId, e.id);
        break;
      case 'trepadeira':
        adicionar(trepadeirasPorParede, e.hostId, e.id);
        break;
      case 'planta':
      case 'espalhamento':
        if (e.hospedeiroId) adicionar(vegetacaoPorHospedeiro, e.hospedeiroId, e.id);
        break;
      default:
        break;
    }
  }

  const idx: IndiceElementos = {
    paredes,
    paredesPorNivel,
    cortinas,
    cortinasEmbutidas,
    pecasHospedadas,
    pecasPorHospedeiro,
    aberturasPorParede,
    guardaCorpos,
    guardaCorposPorHospedeiro,
    sapatasPorPilar,
    regioesPorTerreno,
    trepadeirasPorParede,
    vegetacaoPorHospedeiro,
  };
  cacheIndices.set(orig, idx);
  return idx;
}

/** Coleta recursivamente todos os ids de peças hospedadas direta ou indiretamente em `base`. */
export function coletarPecasDependentes(p: Project, base: Iterable<Id>): Set<Id> {
  const idx = obterIndiceElementos(p);
  const res = new Set<Id>();
  const fila: Id[] = [];
  for (const id of base) {
    res.add(id);
    fila.push(id);
  }
  while (fila.length > 0) {
    const atual = fila.pop()!;
    const filhas = idx.pecasPorHospedeiro.get(atual);
    if (!filhas) continue;
    for (let i = 0; i < filhas.length; i++) {
      const f = filhas[i]!;
      if (!res.has(f)) {
        res.add(f);
        fila.push(f);
      }
    }
  }
  return res;
}
