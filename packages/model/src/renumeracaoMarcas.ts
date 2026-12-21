import type { Vec2 } from '@hestia/geom';
import {
  isElementoEstrutural,
  prefixoMarcaEstrutural,
  type ElementoEstrutural,
  type TipoElementoEstrutural,
} from './camposEstruturais.ts';
import {
  isBeam,
  isColumn,
  isFloor,
  isFooting,
  isPile,
  isSlab,
  isWall,
  type Column,
  type Footing,
  type Id,
  type Project,
  type Slab,
} from './types.ts';
import { type Beam } from './beam.ts';

/** Formato da numeração: simples (P1, V2…) ou por pavimento para vigas e lajes (V101, LJ202…). */
export type FormatoRenumeracaoMarcas = 'simples' | 'por-pavimento' | 'porPavimento';
/** Ordem de leitura em planta: horizontal (varre a linha da esquerda para a direita e desce) ou vertical (varre a coluna de cima para baixo). */
export type OrdemRenumeracaoMarcas = 'horizontal' | 'vertical';
/** Sentido de cada eixo na leitura em planta. */
export type DirecaoEixoRenumeracao = 'crescente' | 'decrescente';
/** Escopo da renumeração. Aceita também os nomes longos em português. */
export type EscopoRenumeracaoMarcas =
  | 'selecao'
  | 'columns'
  | 'beams'
  | 'footings'
  | 'piles'
  | 'walls'
  | 'floors'
  | 'slabs'
  | 'todaEstrutura'
  | 'todosPilares'
  | 'todasVigas'
  | 'todasSapatas'
  | 'todasEstacas'
  | 'todasParedes'
  | 'todosPisos'
  | 'todasLajes'
  | 'toda-a-estrutura';

export interface OpcoesRenumeracaoMarcas {
  escopo?: EscopoRenumeracaoMarcas;
  /** Ids selecionados quando o escopo é `selecao`. */
  selecao?: readonly Id[];
  /** Alias de `selecao`. */
  ids?: readonly Id[];
  formato?: FormatoRenumeracaoMarcas;
  ordem?: OrdemRenumeracaoMarcas;
  direcaoX?: DirecaoEixoRenumeracao;
  direcaoY?: DirecaoEixoRenumeracao;
  /** Fundação e estaca sob um pilar ocupam o número do pilar (S1 sob P1, B2 sob P2). Padrão: ligado. */
  fundacaoSeguePilar?: boolean;
  /** Mantida por compatibilidade: marcas fixas nunca são alteradas e seu número é sempre reservado. */
  respeitarMarcasFixas?: boolean;
}

export interface RenumeracaoMarcaAtribuicao {
  id: Id;
  marcaAtual: string;
  marcaNova: string;
}

const EPS = 1e-6;

const MARCA_VAZIA = '';

const marcaAtualDe = (e: { marca?: string }): string => (typeof e.marca === 'string' ? e.marca.trim() : MARCA_VAZIA);

const chaveCategoria = (e: ElementoEstrutural, project: Project): string =>
  `${e.kind}:${prefixoMarcaEstrutural(e, project)}`;

const ordenarBase = (a: ElementoEstrutural, b: ElementoEstrutural): number =>
  (a.order ?? 0) - (b.order ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Centro do elemento em planta (m); a leitura da renumeração usa só esse ponto. */
export function centroEmPlanta(e: ElementoEstrutural): Vec2 {
  if (isColumn(e)) return { x: e.at.x, y: e.at.y };
  if (isFooting(e)) return { x: e.at.x, y: e.at.y };
  if (isPile(e)) return { x: e.at.x, y: e.at.y };
  if (isBeam(e)) {
    const sag = e.sag ?? 0;
    if (!sag) return { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
    const dx = e.b.x - e.a.x;
    const dy = e.b.y - e.a.y;
    const len = Math.hypot(dx, dy) || 1;
    // Aproximação barata do ápice do arco: a corda deslocada pela flecha no sentido normal.
    return { x: (e.a.x + e.b.x) / 2 - (dy / len) * sag, y: (e.a.y + e.b.y) / 2 + (dx / len) * sag };
  }
  if (isWall(e)) return { x: (e.a.x + e.b.x) / 2, y: (e.a.y + e.b.y) / 2 };
  const boundary = e.boundary;
  if (boundary.length === 0) return { x: 0, y: 0 };
  let sx = 0;
  let sy = 0;
  for (const p of boundary) { sx += p.x; sy += p.y; }
  return { x: sx / boundary.length, y: sy / boundary.length };
}

const normalizarEscopo = (escopo: EscopoRenumeracaoMarcas | undefined): { tipo: 'selecao' | 'tudo' | TipoElementoEstrutural } => {
  switch (escopo) {
    case 'selecao': return { tipo: 'selecao' };
    case 'columns': case 'todosPilares': return { tipo: 'column' };
    case 'beams': case 'todasVigas': return { tipo: 'beam' };
    case 'footings': case 'todasSapatas': return { tipo: 'footing' };
    case 'piles': case 'todasEstacas': return { tipo: 'pile' };
    case 'walls': case 'todasParedes': return { tipo: 'wall' };
    case 'floors': case 'todosPisos': return { tipo: 'floor' };
    case 'slabs': case 'todasLajes': return { tipo: 'slab' };
    case 'todaEstrutura': case 'toda-a-estrutura': case undefined: return { tipo: 'tudo' };
    default: return { tipo: 'tudo' };
  }
};

const normalizarFormato = (formato: FormatoRenumeracaoMarcas | undefined): 'simples' | 'por-pavimento' =>
  formato === 'por-pavimento' || formato === 'porPavimento' ? 'por-pavimento' : 'simples';

const chavePosicao = (p: Vec2): string => `${Math.round(p.x * 1e4)}|${Math.round(p.y * 1e4)}`;

const numeroNaMarca = (marca: string, prefixo: string): number | null => {
  const m = new RegExp(`^${prefixo}(\\d+)$`).exec(marca.trim().replace(/\s+/g, ''));
  return m ? Number(m[1]) : null;
};

const pad2 = (n: number): string => String(n).padStart(2, '0');

const indiceDoNivel = (project: Project, levelId: Id): number => {
  const i = project.levels.findIndex((l) => l.id === levelId);
  return i >= 0 ? i : 0;
};

/**
 * Calcula a renumeração das marcas estruturais sem alterar o projeto. Devolve uma atribuição para cada elemento
 * dentro do escopo, com a marca atual e a nova (igual à atual quando nada muda). Marcas com `marcaFixa` nunca são
 * alteradas e reservam o próprio número; elementos fora do escopo também reservam as marcas que já usam.
 */
export function renumerarMarcasEstruturais(project: Project, opts: OpcoesRenumeracaoMarcas = {}): RenumeracaoMarcaAtribuicao[] {
  const todos = Object.values(project.elements)
    .filter(isElementoEstrutural)
    .sort(ordenarBase);
  const escopo = normalizarEscopo(opts.escopo);
  const selecionados = new Set<Id>(opts.selecao ?? opts.ids ?? []);
  const noEscopo = (e: ElementoEstrutural): boolean => {
    if (escopo.tipo === 'tudo') return true;
    if (escopo.tipo === 'selecao') return selecionados.has(e.id);
    return e.kind === escopo.tipo;
  };
  const formato = normalizarFormato(opts.formato);
  const ordem: OrdemRenumeracaoMarcas = opts.ordem === 'vertical' ? 'vertical' : 'horizontal';
  const dirX = opts.direcaoX === 'decrescente' ? -1 : 1;
  const dirY = opts.direcaoY === 'crescente' ? 1 : -1;
  const fundacaoSeguePilar = opts.fundacaoSeguePilar !== false;

  const compararLeitura = (a: ElementoEstrutural, b: ElementoEstrutural): number => {
    const ca = centroEmPlanta(a);
    const cb = centroEmPlanta(b);
    const cmpX = Math.abs(ca.x - cb.x) > EPS ? (ca.x - cb.x) * dirX : 0;
    const cmpY = Math.abs(ca.y - cb.y) > EPS ? (ca.y - cb.y) * dirY : 0;
    if (ordem === 'horizontal') {
      if (cmpY !== 0) return cmpY;
      if (cmpX !== 0) return cmpX;
    } else {
      if (cmpX !== 0) return cmpX;
      if (cmpY !== 0) return cmpY;
    }
    return ordenarBase(a, b);
  };

  // Marcas reservadas por categoria: tudo o que está fora do escopo e tudo o que está fixo.
  const usadas = new Map<string, Set<string>>();
  const reservar = (cat: string, marca: string): void => {
    if (!marca) return;
    let set = usadas.get(cat);
    if (!set) { set = new Set<string>(); usadas.set(cat, set); }
    set.add(marca);
  };
  for (const e of todos) {
    const cat = chaveCategoria(e, project);
    if (!noEscopo(e) || e.marcaFixa === true) reservar(cat, marcaAtualDe(e));
  }

  const atribuidas = new Map<Id, string>();

  const alocarSimples = (cat: string, pref: string): string => {
    let set = usadas.get(cat);
    if (!set) { set = new Set<string>(); usadas.set(cat, set); }
    let n = 1;
    let marca = `${pref}${n}`;
    while (set.has(marca)) { n += 1; marca = `${pref}${n}`; }
    set.add(marca);
    return marca;
  };

  const alocarSeguindo = (cat: string, pref: string, inicio: number): string => {
    let set = usadas.get(cat);
    if (!set) { set = new Set<string>(); usadas.set(cat, set); }
    let n = Math.max(1, inicio);
    let marca = `${pref}${n}`;
    while (set.has(marca)) { n += 1; marca = `${pref}${n}`; }
    set.add(marca);
    return marca;
  };

  const alocarPorPavimento = (cat: string, pref: string, pavimento: number): string => {
    let set = usadas.get(cat);
    if (!set) { set = new Set<string>(); usadas.set(cat, set); }
    let seq = 1;
    let marca = `${pref}${pavimento}${pad2(seq)}`;
    while (set.has(marca)) { seq += 1; marca = `${pref}${pavimento}${pad2(seq)}`; }
    set.add(marca);
    return marca;
  };

  // Pilares: a pilha (mesma posição x,y, níveis consecutivos) recebe uma marca só, ordenada por nível.
  const colunas = todos.filter(isColumn);
  const porPosicao = new Map<string, Column[]>();
  for (const c of colunas) {
    const k = chavePosicao(c.at);
    const lista = porPosicao.get(k) ?? [];
    lista.push(c);
    porPosicao.set(k, lista);
  }
  interface Pilha { cols: Column[]; centro: Vec2; base: Column }
  const pilhas: Pilha[] = [];
  for (const lista of porPosicao.values()) {
    const ordenadas = [...lista].sort((a, b) => indiceDoNivel(project, a.levelId) - indiceDoNivel(project, b.levelId) || ordenarBase(a, b));
    let atual: Column[] = [];
    let ultimoNivel = Number.NaN;
    for (const c of ordenadas) {
      const nivel = indiceDoNivel(project, c.levelId);
      if (atual.length > 0 && nivel !== ultimoNivel + 1) {
        pilhas.push({ cols: atual, centro: centroEmPlanta(atual[0]!), base: atual[0]! });
        atual = [];
      }
      atual.push(c);
      ultimoNivel = nivel;
    }
    if (atual.length > 0) pilhas.push({ cols: atual, centro: centroEmPlanta(atual[0]!), base: atual[0]! });
  }
  pilhas.sort((a, b) => compararLeitura(a.base, b.base));
  for (const pilha of pilhas) {
    const cat = chaveCategoria(pilha.base, project);
    const pref = prefixoMarcaEstrutural(pilha.base, project);
    const fixa = pilha.cols.find((c) => c.marcaFixa === true && marcaAtualDe(c) !== '');
    let marcaPilha = '';
    if (fixa) {
      marcaPilha = marcaAtualDe(fixa);
    } else if (!pilha.cols.every((c) => c.marcaFixa === true)) {
      marcaPilha = alocarSimples(cat, pref);
    }
    for (const c of pilha.cols) {
      if (c.marcaFixa === true) {
        atribuidas.set(c.id, typeof c.marca === 'string' ? c.marca : MARCA_VAZIA);
      } else if (noEscopo(c)) {
        atribuidas.set(c.id, marcaPilha);
      }
    }
  }

  const marcaDaColuna = (c: Column): string => {
    if (atribuidas.has(c.id)) return atribuidas.get(c.id)!;
    return marcaAtualDe(c);
  };
  const numeroDoPilar = (c: Column): number | null => numeroNaMarca(marcaDaColuna(c), prefixoMarcaEstrutural(c, project));

  const colunasPorPosicao = new Map<string, Column[]>();
  for (const c of colunas) {
    const k = chavePosicao(c.at);
    const lista = colunasPorPosicao.get(k) ?? [];
    lista.push(c);
    colunasPorPosicao.set(k, lista);
  }
  const pilarDaPosicao = (p: Vec2): Column | null => {
    const lista = colunasPorPosicao.get(chavePosicao(p));
    if (!lista || lista.length === 0) return null;
    return [...lista].sort((a, b) => indiceDoNivel(project, a.levelId) - indiceDoNivel(project, b.levelId) || ordenarBase(a, b))[0]!;
  };

  // Fundações: seguem o pilar vinculado (ou na mesma posição) quando a opção está ligada; senão sequência própria.
  const sapatas = todos.filter(isFooting).sort(compararLeitura);
  const sapataPorPosicao = new Map<string, Footing[]>();
  for (const f of sapatas) {
    const k = chavePosicao(f.at);
    const lista = sapataPorPosicao.get(k) ?? [];
    lista.push(f);
    sapataPorPosicao.set(k, lista);
  }
  for (const f of sapatas) {
    const cat = chaveCategoria(f, project);
    const pref = prefixoMarcaEstrutural(f, project);
    if (f.marcaFixa === true) { atribuidas.set(f.id, typeof f.marca === 'string' ? f.marca : MARCA_VAZIA); continue; }
    if (!noEscopo(f)) continue;
    let numeroPilar: number | null = null;
    if (fundacaoSeguePilar) {
      const vinculado = f.columnId ? project.elements[f.columnId] : undefined;
      const pilar = vinculado && isColumn(vinculado) ? vinculado : pilarDaPosicao(f.at);
      if (pilar) numeroPilar = numeroDoPilar(pilar);
    }
    atribuidas.set(f.id, numeroPilar !== null ? alocarSeguindo(cat, pref, numeroPilar) : alocarSimples(cat, pref));
  }

  // Estacas: seguem o pilar da mesma posição (ou o pilar da sapata sob elas) quando a opção está ligada.
  const estacas = todos.filter(isPile).sort(compararLeitura);
  for (const p of estacas) {
    const cat = chaveCategoria(p, project);
    const pref = prefixoMarcaEstrutural(p, project);
    if (p.marcaFixa === true) { atribuidas.set(p.id, typeof p.marca === 'string' ? p.marca : MARCA_VAZIA); continue; }
    if (!noEscopo(p)) continue;
    let numeroPilar: number | null = null;
    if (fundacaoSeguePilar) {
      const pilarDireto = pilarDaPosicao(p.at);
      if (pilarDireto) numeroPilar = numeroDoPilar(pilarDireto);
      if (numeroPilar === null) {
        const sapata = (sapataPorPosicao.get(chavePosicao(p.at)) ?? []).find((f) => !!f.columnId);
        const col = sapata?.columnId ? project.elements[sapata.columnId] : undefined;
        if (col && isColumn(col)) numeroPilar = numeroDoPilar(col);
      }
    }
    atribuidas.set(p.id, numeroPilar !== null ? alocarSeguindo(cat, pref, numeroPilar) : alocarSimples(cat, pref));
  }

  // Vigas e lajes: no formato por pavimento o dígito do nível entra antes da sequência de dois dígitos.
  const processarLinha = (elementos: ElementoEstrutural[], porPavimento: boolean): void => {
    const lista = elementos.filter((e) => e.marcaFixa !== true && noEscopo(e));
    const ordenadas = [...lista].sort((a, b) => {
      if (porPavimento) {
        const la = indiceDoNivel(project, (a as Beam | Slab).levelId);
        const lb = indiceDoNivel(project, (b as Beam | Slab).levelId);
        if (la !== lb) return la - lb;
      }
      return compararLeitura(a, b);
    });
    for (const e of ordenadas) {
      const cat = chaveCategoria(e, project);
      const pref = prefixoMarcaEstrutural(e, project);
      if (porPavimento && formato === 'por-pavimento') {
        const nivel = indiceDoNivel(project, (e as Beam | Slab).levelId) + 1;
        atribuidas.set(e.id, alocarPorPavimento(cat, pref, nivel));
      } else {
        atribuidas.set(e.id, alocarSimples(cat, pref));
      }
    }
  };
  processarLinha(todos.filter(isBeam), true);
  processarLinha(todos.filter(isSlab), true);
  processarLinha(todos.filter(isWall), false);
  processarLinha(todos.filter(isFloor), false);

  // Séries fixas: preservam o valor exato (inclusive vazio/ausente).
  for (const e of todos) {
    if (e.marcaFixa === true) atribuidas.set(e.id, typeof e.marca === 'string' ? e.marca : MARCA_VAZIA);
  }

  const out: RenumeracaoMarcaAtribuicao[] = [];
  for (const e of todos) {
    if (!noEscopo(e)) continue;
    const marcaAtual = marcaAtualDe(e);
    const marcaNova = atribuidas.has(e.id) ? atribuidas.get(e.id)! : marcaAtual;
    out.push({ id: e.id, marcaAtual, marcaNova });
  }
  return out;
}

/** Alias descritivo da função pura de cálculo da renumeração. */
export const atribuicoesDeRenumeracaoDeMarcas = renumerarMarcasEstruturais;

/** Outro elemento estrutural da mesma categoria (tipo + prefixo) usando a marca informada. */
export function elementoComMarcaEstrutural(
  project: Project,
  elemento: ElementoEstrutural,
  marca: string,
  ignorar: ReadonlySet<Id> = new Set(),
): ElementoEstrutural | null {
  const alvo = marca.trim();
  if (alvo === '') return null;
  const cat = chaveCategoria(elemento, project);
  for (const e of Object.values(project.elements)) {
    if (!isElementoEstrutural(e) || e.id === elemento.id || ignorar.has(e.id)) continue;
    if (chaveCategoria(e, project) !== cat) continue;
    if (marcaAtualDe(e) === alvo) return e;
  }
  return null;
}

/** Próxima marca simples livre para o elemento (menor sequência positiva ainda não usada na categoria). */
export function proximaMarcaLivreEstrutural(
  project: Project,
  elemento: ElementoEstrutural,
  ignorar: ReadonlySet<Id> = new Set(),
): string {
  const cat = chaveCategoria(elemento, project);
  const pref = prefixoMarcaEstrutural(elemento, project);
  const usadas = new Set<string>();
  for (const e of Object.values(project.elements)) {
    if (!isElementoEstrutural(e) || ignorar.has(e.id)) continue;
    if (chaveCategoria(e, project) !== cat) continue;
    const m = marcaAtualDe(e);
    if (m !== '') usadas.add(m);
  }
  let n = 1;
  let marca = `${pref}${n}`;
  while (usadas.has(marca)) { n += 1; marca = `${pref}${n}`; }
  return marca;
}

/** Ids cuja marca atual se repete na mesma categoria (tipo + prefixo). Marcas vazias não contam. */
export function idsComMarcasEstruturaisDuplicadas(project: Project): Set<Id> {
  const vistos = new Map<string, Id[]>();
  for (const e of Object.values(project.elements)) {
    if (!isElementoEstrutural(e)) continue;
    const marca = marcaAtualDe(e);
    if (marca === '') continue;
    const k = `${chaveCategoria(e, project)}|${marca}`;
    const lista = vistos.get(k) ?? [];
    lista.push(e.id);
    vistos.set(k, lista);
  }
  const out = new Set<Id>();
  for (const ids of vistos.values()) {
    if (ids.length < 2) continue;
    // Pilhas de pilares (mesma posição x,y em níveis consecutivos) compartilham a marca de propósito.
    const elementos = ids.map((id) => project.elements[id]).filter(isColumn);
    if (elementos.length === ids.length) {
      const pos = chavePosicao(elementos[0]!.at);
      if (elementos.every((c) => chavePosicao(c.at) === pos)) continue;
    }
    for (const id of ids) out.add(id);
  }
  return out;
}

/** Mesma categoria (tipo + prefixo) para troca de marcas entre dois elementos. */
export function mesmaCategoriaEstrutural(
  project: Project,
  a: ElementoEstrutural,
  b: ElementoEstrutural,
): boolean {
  return chaveCategoria(a, project) === chaveCategoria(b, project);
}
