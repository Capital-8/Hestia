import * as THREE from 'three';
import { assinaturasDoProjeto, hashTexto, resolveLevel, type ResolvedLevel } from '@hestia/engine';
import { view3dOf, type Id, type Project, type SheetViewport } from '@hestia/model';
import { ModelScene, type VetoresDaCena } from '../model3d/scene3d.ts';
import type { CenaVetorial } from './vista3d.ts';
import { estimarBytesViewportParts } from './partsCache.ts';
import type { ViewportParts } from './types.ts';
import { assinaturaDasCaixas, cortarEixos, vetoresCortados } from '../caixaCorte/prancha.ts';
import { CATEGORIAS_DO_EDIFICIO, eixosDasRedes, ehDeRede, temInstalacoes } from './vista3dRedes.ts';

/**
 * Cache de assinatura 3D, cena vetorial preparada (BVH/handle Wasm), vetores por pavimento
 * e partes projetadas por viewport para a vista 3D vetorial na prancha.
 *
 * Edições que não alteram a geometria 3D (título, pranchas, anotações, vistas de planta)
 * preservam a mesma assinatura e reaproveitam a cena e os caminhos já calculados.
 */

const TETO_CENAS = 1;
const TETO_PARTES = 24;
export const TETO_PARTES_BYTES = 32 * 1024 * 1024;

export interface StatsCacheVista3d {
  hitsCena: number;
  missesCena: number;
  hitsPartes: number;
  missesPartes: number;
  niveisReconstruidos: number;
  niveisReaproveitados: number;
}

const stats: StatsCacheVista3d = {
  hitsCena: 0,
  missesCena: 0,
  hitsPartes: 0,
  missesPartes: 0,
  niveisReconstruidos: 0,
  niveisReaproveitados: 0,
};

export function estatisticasCacheVista3d(): StatsCacheVista3d {
  return { ...stats };
}

export function zerarEstatisticasCacheVista3d(): void {
  stats.hitsCena = 0;
  stats.missesCena = 0;
  stats.hitsPartes = 0;
  stats.missesPartes = 0;
  stats.niveisReconstruidos = 0;
  stats.niveisReaproveitados = 0;
}

export function registrarHitCena(hit: boolean): void {
  if (hit) stats.hitsCena++;
  else stats.missesCena++;
}

export function registrarHitPartes(hit: boolean): void {
  if (hit) stats.hitsPartes++;
  else stats.missesPartes++;
}

const sigMemo = new WeakMap<Project, Map<boolean, string>>();
const textoDoSitio = new WeakMap<object, string>();

/** Terreno, região e lote aparecem no 3D, mas ficam fora das assinaturas de nível (têm malha e chave próprias na cena). */
export function assinaturaDoSitio(p: Project): string {
  const linhas: string[] = [];
  for (const id of Object.keys(p.elements)) {
    const e = p.elements[id]!;
    if (e.kind !== 'terrain' && e.kind !== 'terrainRegion' && e.kind !== 'lot') continue;
    let texto = textoDoSitio.get(e);
    if (texto === undefined) textoDoSitio.set(e, (texto = hashTexto(JSON.stringify(e))));
    linhas.push(`${id}:${texto}`);
  }
  return linhas.join('|');
}

/** Assinatura determinística apenas do que altera a geometria 3D vetorial da prancha. */
export function assinaturaCenaVista3d(p: Project, isometrico: boolean): string {
  let porIso = sigMemo.get(p);
  const hit = porIso?.get(isometrico);
  if (hit !== undefined) return hit;

  const vista = view3dOf(p);
  const ocultas = Object.entries(vista.overrides ?? {})
    .filter(([, v]) => v?.visible === false)
    .map(([k]) => k)
    .sort()
    .join(',');
  const a = assinaturasDoProjeto(p);
  const niveis = a.ordem.map((id) => `${id}:${a.nivel.get(id) ?? '-'}`).join('|');
  const unifilar = isometrico && temInstalacoes(p);
  const sig = hashTexto(
    [
      isometrico ? 'iso' : '3d',
      unifilar ? 'uni' : 'full',
      ocultas,
      a.global,
      a.horizontais,
      niveis,
      assinaturaDoSitio(p),
      assinaturaDasCaixas(p),
    ].join('\u0001'),
  );

  if (!porIso) {
    porIso = new Map();
    sigMemo.set(p, porIso);
  }
  porIso.set(isometrico, sig);
  return sig;
}

/** Chave estável de câmera/enquadramento/tamanho de uma viewport 3D na prancha. */
export function chaveViewportVista3d(vp: SheetViewport): string {
  return JSON.stringify([vp.id, vp.view, vp.at.x, vp.at.y, vp.size.w, vp.size.h, vp.scale]);
}

const cacheCenas = new Map<string, CenaVetorial | null>();
const cachePartes = new Map<string, { partes: ViewportParts; bytes: number }>();
let bytesCachePartes = 0;

export function obterCenaVista3dCache(
  sig: string,
): { hit: true; cena: CenaVetorial | null } | { hit: false } {
  if (!cacheCenas.has(sig)) return { hit: false };
  const cena = cacheCenas.get(sig) ?? null;
  cacheCenas.delete(sig);
  cacheCenas.set(sig, cena);
  return { hit: true, cena };
}

export function guardarCenaVista3dCache(
  sig: string,
  cena: CenaVetorial | null,
  aoExpulsar: (c: CenaVetorial | null) => void,
): void {
  cacheCenas.delete(sig);
  cacheCenas.set(sig, cena);
  while (cacheCenas.size > TETO_CENAS) {
    const first = cacheCenas.keys().next().value;
    if (first === undefined) break;
    const antiga = cacheCenas.get(first) ?? null;
    cacheCenas.delete(first);
    aoExpulsar(antiga);
  }
}

export function obterPartesVista3dCache(chave: string): ViewportParts | undefined {
  const hit = cachePartes.get(chave);
  if (!hit) return undefined;
  cachePartes.delete(chave);
  cachePartes.set(chave, hit);
  return hit.partes;
}

export function guardarPartesVista3dCache(chave: string, partes: ViewportParts): void {
  const prev = cachePartes.get(chave);
  if (prev) {
    bytesCachePartes -= prev.bytes;
    cachePartes.delete(chave);
  }
  const bytes = estimarBytesViewportParts(partes);
  cachePartes.set(chave, { partes, bytes });
  bytesCachePartes += bytes;
  while (cachePartes.size > TETO_PARTES || (cachePartes.size > 1 && bytesCachePartes > TETO_PARTES_BYTES)) {
    const first = cachePartes.keys().next().value;
    if (first === undefined) break;
    const rem = cachePartes.get(first);
    if (rem) bytesCachePartes -= rem.bytes;
    cachePartes.delete(first);
  }
}

function chavesPorNivelVista3d(p: Project, isometrico: boolean): Map<Id, string> {
  const vista = view3dOf(p);
  const ocultas = Object.entries(vista.overrides ?? {})
    .filter(([, v]) => v?.visible === false)
    .map(([k]) => k)
    .sort()
    .join(',');
  const a = assinaturasDoProjeto(p);
  const unifilar = isometrico && temInstalacoes(p);
  const telhados = a.comTelhado.map((id) => a.nivel.get(id) ?? '-').join('|');
  const out = new Map<Id, string>();
  a.ordem.forEach((id, i) => {
    const abaixo = i > 0 ? (a.nivel.get(a.ordem[i - 1]!) ?? '-') : '-';
    const atual = a.nivel.get(id) ?? '-';
    const acima = i < a.ordem.length - 1 ? (a.nivel.get(a.ordem[i + 1]!) ?? '-') : '-';
    const deTelhado = a.anexadosAoTelhado.has(id) ? telhados : '-';
    out.set(id, hashTexto([isometrico ? 'iso' : '3d', unifilar ? 'uni' : 'full', ocultas, a.global, abaixo, atual, acima, deTelhado].join('\u0001')));
  });
  return out;
}

let cenaPersistente: { isometrico: boolean; cena: ModelScene } | null = null;
const chavesUltimas = new Map<Id, string>();

/**
 * Constrói os vetores da vista 3D reutilizando a `ModelScene` interna (sem vegetação).
 * O cache interno da `ModelScene` remonta apenas os pavimentos cuja chave mudou e mantém
 * terreno, massa, guarda-corpo e cortina sem duplicação entre pavimentos.
 */
export function construirVetoresPorNivel(
  p: Project,
  isometrico: boolean,
  resolvidos?: ReadonlyMap<Id, ResolvedLevel>,
): VetoresDaCena | null {
  const vista = view3dOf(p);
  let overrides = vista.overrides;
  if (isometrico && temInstalacoes(p)) {
    overrides = { ...overrides };
    for (const cat of CATEGORIAS_DO_EDIFICIO) overrides[cat] = { ...overrides[cat], visible: false };
  }
  const unifilar = isometrico && temInstalacoes(p);
  const elementos = unifilar
    ? Object.fromEntries(Object.entries(p.elements).filter(([, e]) => !ehDeRede(p, e)))
    : p.elements;
  const projetoDeLinhas: Project = {
    ...p,
    elements: elementos,
    view3d: { ...vista, style: 'hiddenLine', edges: true, overrides },
  };
  const resolver = (): ResolvedLevel[] => p.levels.map((l) => resolvidos?.get(l.id) ?? resolveLevel(projetoDeLinhas, l.id));
  const caixa = vista.caixaCorte?.ativa ? vista.caixaCorte : null;
  if (caixa) {
    const cortados = vetoresCortados(projetoDeLinhas, resolver(), caixa);
    if (unifilar) cortados.eixos = cortarEixos(eixosDasRedes(p), caixa);
    return cortados;
  }

  const chaves = chavesPorNivelVista3d(p, isometrico);
  for (const l of p.levels) {
    const k = chaves.get(l.id) ?? l.id;
    if (chavesUltimas.get(l.id) === k && cenaPersistente?.isometrico === isometrico) stats.niveisReaproveitados++;
    else stats.niveisReconstruidos++;
  }
  if (!cenaPersistente || cenaPersistente.isometrico !== isometrico) {
    cenaPersistente?.cena.dispose();
    cenaPersistente = { isometrico, cena: new ModelScene({ semVegetacao: true, somenteVetores: true }) };
    chavesUltimas.clear();
  }
  const levels = resolver();
  cenaPersistente.cena.update(projetoDeLinhas, levels, { dark: false, edges: true, shadows: false });
  chavesUltimas.clear();
  for (const l of p.levels) chavesUltimas.set(l.id, chaves.get(l.id) ?? l.id);

  const vetores = cenaPersistente.cena.exportarVetores();
  if (unifilar) {
    vetores.eixos = eixosDasRedes(p);
    const q = new THREE.Vector3();
    for (const e of vetores.eixos) {
      vetores.box.expandByPoint(q.fromArray(e.a)).expandByPoint(q.fromArray(e.b));
      vetores.boxEdificacao?.expandByPoint(q.fromArray(e.a)).expandByPoint(q.fromArray(e.b));
    }
  }
  return vetores;
}

/** Esvazia todos os caches da vista 3D vetorial, liberando handles Wasm via callback. */
export function limparCacheVista3d(aoExpulsar?: (c: CenaVetorial | null) => void): void {
  if (aoExpulsar) {
    for (const c of cacheCenas.values()) aoExpulsar(c);
  }
  cacheCenas.clear();
  cachePartes.clear();
  bytesCachePartes = 0;
  chavesUltimas.clear();
  cenaPersistente?.cena.dispose();
  cenaPersistente = null;
}
