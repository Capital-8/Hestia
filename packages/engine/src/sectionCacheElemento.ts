import type { MultiPolygon, Polygon, Vec2 } from '@hestia/geom';
import { isComponent, isGeneric, type Component, type Generic, type Id, type Project } from '@hestia/model';
import type { SectionBeyond, SectionOrigin } from './section.ts';
import type { SectionLine } from './sectionGeom.ts';

/**
 * Índice por nível, poda por faixa `(t, w)` e cache LRU multi-vista por elemento
 * para cortes e fachadas. Evita varrer todos os elementos do projeto em cada nível
 * e elimina chamadas geométricas caras para itens totalmente fora ou totalmente
 * dentro da faixa de visão.
 */

export const TETO_PLANOS_POR_ELEMENTO = 16;
const EPS_FAIXA = 1e-6;
const EPS_W_DENTRO = 1e-6;

export interface StatsCacheSecaoElementos {
  componentesCalculados: number;
  componentesReaproveitados: number;
  estruturaisCalculados: number;
  estruturaisReaproveitados: number;
  genericosCalculados: number;
  genericosReaproveitados: number;
  intersecoesEvitadas: number;
  rejeicoesFora: number;
}

const stats: StatsCacheSecaoElementos = {
  componentesCalculados: 0,
  componentesReaproveitados: 0,
  estruturaisCalculados: 0,
  estruturaisReaproveitados: 0,
  genericosCalculados: 0,
  genericosReaproveitados: 0,
  intersecoesEvitadas: 0,
  rejeicoesFora: 0,
};

export function estatisticasCacheSecaoElementos(): StatsCacheSecaoElementos {
  return { ...stats };
}

export function zerarEstatisticasCacheSecaoElementos(): void {
  stats.componentesCalculados = 0;
  stats.componentesReaproveitados = 0;
  stats.estruturaisCalculados = 0;
  stats.estruturaisReaproveitados = 0;
  stats.genericosCalculados = 0;
  stats.genericosReaproveitados = 0;
  stats.intersecoesEvitadas = 0;
  stats.rejeicoesFora = 0;
}

export function registrarIntersecaoEvitada(): void {
  stats.intersecoesEvitadas++;
}

export function registrarRejeicaoFora(): void {
  stats.rejeicoesFora++;
}

export function registrarComponenteCache(hit: boolean): void {
  if (hit) stats.componentesReaproveitados++;
  else stats.componentesCalculados++;
}

export function registrarEstruturalCache(hit: boolean): void {
  if (hit) stats.estruturaisReaproveitados++;
  else stats.estruturaisCalculados++;
}

export function registrarGenericoCache(hit: boolean): void {
  if (hit) stats.genericosReaproveitados++;
  else stats.genericosCalculados++;
}

export interface IndiceNivelSecao {
  components: Component[];
  generics: Generic[];
}

const VAZIO_INDICE: IndiceNivelSecao = { components: [], generics: [] };
let indicePorElementos = new WeakMap<Project['elements'], Map<Id, IndiceNivelSecao>>();

/** Índice O(1) por nível de componentes e genéricos para um snapshot imutável de `p.elements`. */
export function obterIndiceSecaoDoNivel(p: Project, levelId: Id): IndiceNivelSecao {
  let porNivel = indicePorElementos.get(p.elements);
  if (!porNivel) {
    porNivel = new Map<Id, IndiceNivelSecao>();
    for (const e of Object.values(p.elements)) {
      if (isComponent(e)) {
        let entry = porNivel.get(e.levelId);
        if (!entry) {
          entry = { components: [], generics: [] };
          porNivel.set(e.levelId, entry);
        }
        entry.components.push(e);
      } else if (isGeneric(e)) {
        let entry = porNivel.get(e.levelId);
        if (!entry) {
          entry = { components: [], generics: [] };
          porNivel.set(e.levelId, entry);
        }
        entry.generics.push(e);
      }
    }
    for (const entry of porNivel.values()) {
      if (entry.components.length > 1) entry.components.sort((a, b) => a.order - b.order);
      if (entry.generics.length > 1) entry.generics.sort((a, b) => a.order - b.order);
    }
    indicePorElementos.set(p.elements, porNivel);
  }
  return porNivel.get(levelId) ?? VAZIO_INDICE;
}

export type ClassificacaoFaixa = 'fora' | 'dentro' | 'cruza';

export interface ResultadoClassificacaoFaixa {
  classe: ClassificacaoFaixa;
  tMin: number;
  tMax: number;
  wMin: number;
  wMax: number;
}

/**
 * Mesma grade de 1e-7 m das operações booleanas (`intersection`). Sem ela a profundidade do atalho "dentro" difere da do
 * recorte em 1e-15 e a oclusão desempata em outra ordem.
 */
const naGrade = (n: number): number => Math.round(n * 1e7) / 1e7;

/**
 * Classifica um anel em planta em relação à faixa convexa `[0, length] × [0, depth]`
 * do plano de corte `(a, d, n)`:
 * - `'fora'`: caixa `(t, w)` disjunta da faixa e do plano `w = 0`.
 * - `'dentro'`: caixa `(t, w)` estritamente dentro de `[0, length] × (0, depth]`.
 * - `'cruza'`: pode cruzar o plano de corte ou a borda da faixa.
 */
export function classificarAnelNaFaixa(
  ring: readonly Vec2[],
  a: Vec2,
  d: Vec2,
  n: Vec2,
  length: number,
  depth: number,
): ResultadoClassificacaoFaixa {
  let tMin = Infinity;
  let tMax = -Infinity;
  let wMin = Infinity;
  let wMax = -Infinity;
  for (let i = 0; i < ring.length; i++) {
    const v = ring[i]!;
    const dx = naGrade(v.x) - a.x;
    const dy = naGrade(v.y) - a.y;
    const t = dx * d.x + dy * d.y;
    const w = dx * n.x + dy * n.y;
    if (t < tMin) tMin = t;
    if (t > tMax) tMax = t;
    if (w < wMin) wMin = w;
    if (w > wMax) wMax = w;
  }
  if (!Number.isFinite(tMin) || tMax < -EPS_FAIXA || tMin > length + EPS_FAIXA || wMax < -EPS_FAIXA || wMin > depth + EPS_FAIXA) {
    return { classe: 'fora', tMin, tMax, wMin, wMax };
  }
  if (tMin >= 0 && tMax <= length && wMin > EPS_W_DENTRO && wMax <= depth) {
    return { classe: 'dentro', tMin, tMax, wMin, wMax };
  }
  return { classe: 'cruza', tMin, tMax, wMin, wMax };
}

/** Classificação conservadora da envoltória `(t, w)` de um `MultiPolygon`. */
export function classificarMultiPoligonoNaFaixa(
  mp: MultiPolygon,
  a: Vec2,
  d: Vec2,
  n: Vec2,
  length: number,
  depth: number,
): ResultadoClassificacaoFaixa {
  let tMin = Infinity;
  let tMax = -Infinity;
  let wMin = Infinity;
  let wMax = -Infinity;
  for (let p = 0; p < mp.length; p++) {
    const poly = mp[p]!;
    for (let r = 0; r < poly.length; r++) {
      const ring = poly[r]!;
      for (let i = 0; i < ring.length; i++) {
        const v = ring[i]!;
        const dx = naGrade(v.x) - a.x;
        const dy = naGrade(v.y) - a.y;
        const t = dx * d.x + dy * d.y;
        const w = dx * n.x + dy * n.y;
        if (t < tMin) tMin = t;
        if (t > tMax) tMax = t;
        if (w < wMin) wMin = w;
        if (w > wMax) wMax = w;
      }
    }
  }
  if (!Number.isFinite(tMin) || tMax < -EPS_FAIXA || tMin > length + EPS_FAIXA || wMax < -EPS_FAIXA || wMin > depth + EPS_FAIXA) {
    return { classe: 'fora', tMin, tMax, wMin, wMax };
  }
  if (tMin >= 0 && tMax <= length && wMin > EPS_W_DENTRO && wMax <= depth) {
    return { classe: 'dentro', tMin, tMax, wMin, wMax };
  }
  return { classe: 'cruza', tMin, tMax, wMin, wMax };
}

export function chaveDaLinhaDeCorte(line: SectionLine): string {
  return `${line.a.x},${line.a.y},${line.b.x},${line.b.y},${line.depth}`;
}

export interface ResComponenteSecao {
  cut: Array<{ materialId: Id; polygon: Polygon; origin: SectionOrigin }>;
  beyond: SectionBeyond[];
  zMin: number;
  zMax: number;
}

interface EntradaComponenteCache {
  /** Resolução da família (ou a própria família, na placa): identidade trocada = geometria trocada. */
  origem: unknown;
  materiais: unknown;
  baseZ: number;
  res: ResComponenteSecao;
}

let cacheComponentes = new WeakMap<Component, Map<string, EntradaComponenteCache>>();

export function lerCacheComponenteSecao(
  c: Component,
  planoKey: string,
  origem: unknown,
  materiais: unknown,
  baseZ: number,
): ResComponenteSecao | undefined {
  const porPlano = cacheComponentes.get(c);
  const hit = porPlano?.get(planoKey);
  if (!hit || hit.origem !== origem || hit.materiais !== materiais || hit.baseZ !== baseZ) return undefined;
  porPlano!.delete(planoKey);
  porPlano!.set(planoKey, hit);
  return hit.res;
}

export function gravarCacheComponenteSecao(
  c: Component,
  planoKey: string,
  origem: unknown,
  materiais: unknown,
  baseZ: number,
  res: ResComponenteSecao,
): void {
  let porPlano = cacheComponentes.get(c);
  if (!porPlano) {
    porPlano = new Map();
    cacheComponentes.set(c, porPlano);
  }
  porPlano.delete(planoKey);
  porPlano.set(planoKey, { origem, materiais, baseZ, res });
  while (porPlano.size > TETO_PLANOS_POR_ELEMENTO) {
    const first = porPlano.keys().next().value;
    if (first === undefined) break;
    porPlano.delete(first);
  }
}

export interface CachePlanoGenerico<T> {
  get(key: string): T | undefined;
  set(key: string, value: T): void;
  has(key: string): boolean;
}

let cachesGenerico = new WeakMap<Generic, Map<string, unknown>>();

export function lerCacheGenericoSecao<T>(g: Generic, planoKey: string): { hit: true; value: T } | { hit: false } {
  const porPlano = cachesGenerico.get(g);
  if (!porPlano || !porPlano.has(planoKey)) return { hit: false };
  const value = porPlano.get(planoKey) as T;
  porPlano.delete(planoKey);
  porPlano.set(planoKey, value);
  return { hit: true, value };
}

export function gravarCacheGenericoSecao<T>(g: Generic, planoKey: string, value: T): void {
  let porPlano = cachesGenerico.get(g);
  if (!porPlano) {
    porPlano = new Map();
    cachesGenerico.set(g, porPlano);
  }
  porPlano.delete(planoKey);
  porPlano.set(planoKey, value);
  while (porPlano.size > TETO_PLANOS_POR_ELEMENTO) {
    const first = porPlano.keys().next().value;
    if (first === undefined) break;
    porPlano.delete(first);
  }
}

let cachesEstrutural = new WeakMap<object, Map<string, unknown>>();

export function lerCacheEstruturalSecao<T>(el: object, planoKey: string): T | undefined {
  const porPlano = cachesEstrutural.get(el);
  if (!porPlano) return undefined;
  const hit = porPlano.get(planoKey) as T | undefined;
  if (hit === undefined) return undefined;
  porPlano.delete(planoKey);
  porPlano.set(planoKey, hit);
  return hit;
}

export function gravarCacheEstruturalSecao<T>(el: object, planoKey: string, value: T): void {
  let porPlano = cachesEstrutural.get(el);
  if (!porPlano) {
    porPlano = new Map();
    cachesEstrutural.set(el, porPlano);
  }
  porPlano.delete(planoKey);
  porPlano.set(planoKey, value);
  while (porPlano.size > TETO_PLANOS_POR_ELEMENTO) {
    const first = porPlano.keys().next().value;
    if (first === undefined) break;
    porPlano.delete(first);
  }
}

/** Esvazia todos os índices e caches por elemento dos cortes (testes e troca de projeto). */
export function limparCacheSecaoElementos(): void {
  indicePorElementos = new WeakMap();
  cacheComponentes = new WeakMap();
  cachesGenerico = new WeakMap();
  cachesEstrutural = new WeakMap();
}
