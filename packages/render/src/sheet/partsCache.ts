import { computeSection, kernelPendente, type SectionLine, type SectionResult } from '@hestia/engine';
import { elementosDoDetalheArmadura, projectSheets, viewportAnchor, type Element, type Id, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { assinaturaDoKernelDoDesenho, kernelDoDesenhoPronto } from '../kernelPronto.ts';
import { modelSig, SigCache, type Sig } from './cache.ts';
import type { SheetPoint, ViewportParts } from './types.ts';
import { configuracaoEscalasDaPeca, escalasDetalhamentoDaPeca } from '../detalhamento/escalasDetalhamento.ts';

/** Um `SectionResult` sem nenhum desenho (só níveis/cotas): pode ser vista vazia legítima ou corte pendente do kernel. */
export function resultadoDeCorteVazio(valor: unknown): boolean {
  if (!valor || typeof valor !== 'object') return true;
  const r = valor as { cut?: unknown; beyond?: unknown; openings?: unknown; silhouette?: unknown };
  if (!Array.isArray(r.cut)) return false;
  const semItens = (x: unknown): boolean => !Array.isArray(x) || x.length === 0;
  return semItens(r.cut) && semItens(r.beyond) && semItens(r.openings) && semItens(r.silhouette);
}

/**
 * Cache do desenho de cada vista da prancha (desempenho 0.2.5).
 *
 * Chave: idioma + fonte da vista (com o `planId` da planta de disciplina, então duas plantas do mesmo nível nunca
 * dividem partes) + escala + tamanho da caixa + âncora RELATIVA à caixa. Validade: assinatura do modelo
 * (`modelSig`: todos os campos do projeto menos `sheets`). A posição da caixa (`at`) NÃO entra na chave: o desenho é só
 * transladado por (at - at do cache), o que torna mover uma vista (e inserir outra) livres de recálculo. Vistas 3D não
 * entram no cache (a câmera ao vivo não faz parte do projeto).
 */
export interface CachedParts {
  /** Partes na coordenada de papel do cache (a caixa do cache estava em `at`). */
  parts: ViewportParts;
  /** `at` com que o desenho foi calculado. */
  at: SheetPoint;
}

/** Estimativa leve de memória (bytes) das geometrias vetoriais de uma vista da prancha. */
export function estimarBytesViewportParts(parts: ViewportParts): number {
  let bytes = 0;
  for (let i = 0; i < parts.fills.length; i++) {
    const polys = parts.fills[i]!.polygons;
    for (let j = 0; j < polys.length; j++) {
      const rings = polys[j]!;
      for (let k = 0; k < rings.length; k++) bytes += rings[k]!.length * 16;
    }
  }
  for (let i = 0; i < parts.paths.length; i++) bytes += parts.paths[i]!.pts.length * 16;
  bytes += parts.texts.length * 128;
  bytes += (parts.images?.length ?? 0) * 512;
  return bytes;
}

function estimarBytesMultiPoly(mp: readonly (readonly (readonly unknown[])[])[]): number {
  let n = 0;
  for (let i = 0; i < mp.length; i++) {
    const poly = mp[i]!;
    for (let j = 0; j < poly.length; j++) n += poly[j]!.length;
  }
  return n * 16;
}

function estimarBytesSectionResult(res: SectionResult): number {
  let bytes = 0;
  for (const c of res.cut ?? []) bytes += estimarBytesMultiPoly(c.polygons);
  for (const b of res.beyond ?? []) bytes += estimarBytesMultiPoly(b.polygons);
  for (const o of res.openings ?? []) bytes += estimarBytesMultiPoly(o.polygons);
  if (res.silhouette) bytes += estimarBytesMultiPoly(res.silhouette);
  return bytes;
}

const TETO_PARTS_BYTES = 64 * 1024 * 1024;
const TETO_SECTIONS_BYTES = 48 * 1024 * 1024;
const partsCache = new SigCache<CachedParts>(48, TETO_PARTS_BYTES, (c) => estimarBytesViewportParts(c.parts));
/** Assinatura fixa das vistas que não dependem do modelo. */
const SEM_MODELO: Sig = [];
const sectionCache = new SigCache<SectionResult>(24, TETO_SECTIONS_BYTES, estimarBytesSectionResult);

/** Contadores para testes e medição. */
export const sheetCacheStats = {
  parts: () => ({ hits: partsCache.hits, misses: partsCache.misses, size: partsCache.size }),
  sections: () => ({ hits: sectionCache.hits, misses: sectionCache.misses, size: sectionCache.size }),
  /** Bytes estimados retidos (desenhos das vistas e cortes). */
  bytes: () => ({ parts: partsCache.bytes, sections: sectionCache.bytes }),
  clear: (): void => {
    partsCache.clear();
    sectionCache.clear();
  },
};

const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** A vista está numa prancha da disciplina Arquitetura? Só nessas a planta esconde os itens das outras disciplinas. */
export function emPranchaDeArquitetura(p: Project, viewportId: Id): boolean {
  const s = projectSheets(p).find((x) => x.viewports.some((v) => v.id === viewportId));
  return /^(arquitetura|arquitectura|architecture)$/i.test(s?.discipline?.trim() ?? '');
}

/** Chave do desenho de uma vista: tudo que muda o desenho, menos a posição absoluta da caixa. */
export function viewportPartsKey(v: SheetViewport, lang: Lang, contexto = ''): string {
  const a = viewportAnchor(v);
  const am = v.anchorModel;
  return JSON.stringify([
    lang,
    v.view,
    v.estiloDetalhamento ?? null,
    v.showSectionMarks ?? null,
    v.scale,
    r6(v.size.w),
    r6(v.size.h),
    r6(a.x - v.at.x),
    r6(a.y - v.at.y),
    am === undefined ? null : [r6(am.x), r6(am.y)],
    contexto,
  ]);
}

function chaveSecao(line: SectionLine): string {
  return JSON.stringify([line.a, line.b, line.depth, line.vertices ?? []]);
}

function assinaturaSecao(p: Project): Sig {
  return [...modelSig(p), '|kernel|', assinaturaDoKernelDoDesenho()];
}

/** Indica se o corte/elevação já está em cache para a versão atual do modelo e do kernel. */
export function temSectionCached(p: Project, line: SectionLine): boolean {
  return sectionCache.get(chaveSecao(line), assinaturaSecao(p)) !== undefined;
}

/** Alimenta o cache de cortes da prancha com um resultado já calculado em segundo plano. */
export function semearSectionCache(p: Project, line: SectionLine, value: SectionResult): void {
  if (resultadoDeCorteVazio(value) && (kernelPendente() || !kernelDoDesenhoPronto())) return;
  sectionCache.set(chaveSecao(line), assinaturaSecao(p), value);
}

/** Corte/elevação em cache: o motor só depende do modelo, da linha e da prontidão do kernel (a escala da vista não entra). */
export function computeSectionCached(p: Project, line: SectionLine): SectionResult {
  const key = chaveSecao(line);
  const sig = assinaturaSecao(p);
  const hit = sectionCache.get(key, sig);
  if (hit !== undefined) return hit;
  const value = computeSection(p, line);
  // Corte vazio pedido com o kernel ainda carregando é resultado pendente: não vira cache (o próximo pedido recalcula).
  if (!(resultadoDeCorteVazio(value) && (kernelPendente() || !kernelDoDesenhoPronto()))) sectionCache.set(key, sig, value);
  return value;
}

export function cacheable(view: SheetViewSource): boolean {
  return view.kind !== '3d' && view.kind !== 'freeText' && view.kind !== 'freeImage' && view.kind !== 'sheetList';
}

function tipoDoElemento(p: Project, e: Element): unknown {
  switch (e.kind) {
    case 'column': return p.columnTypes?.[e.typeId];
    case 'beam': return p.beamTypes?.[e.typeId];
    case 'footing': return p.footingTypes?.[e.typeId];
    case 'pile': return p.pileTypes?.[e.typeId];
    case 'wall': return p.wallTypes[e.typeId];
    case 'slab': return p.slabTypes[e.typeId];
    case 'floor': return p.floorTypes[e.typeId];
    default: return undefined;
  }
}

function cotasDosNiveis(p: Project): string {
  return (p.levels ?? []).map((l) => `${l.id}:${l.elevation}`).join('|');
}

function idsDoEscopo(p: Project, view: Extract<SheetViewSource, { kind: 'scheduleTable' }>): Id[] | null {
  if (Array.isArray(view.elementoIds) && view.elementoIds.length > 0) return view.elementoIds;
  if (view.elementId !== undefined) return [view.elementId];
  if (typeof view.marca === 'string' && view.marca.trim() !== '') {
    return elementosDoDetalheArmadura(p, { marca: view.marca, ...(view.elementKind !== undefined ? { elementKind: view.elementKind } : {}) }).map((e) => e.id);
  }
  return null;
}

function elementosDoDetalhe(p: Project, view: Extract<SheetViewSource, { kind: 'armaduraDetail' }>): Element[] {
  if (view.elementId !== undefined) {
    const e = p.elements[view.elementId];
    return e ? [e] : [];
  }
  return elementosDoDetalheArmadura(p, view);
}

/**
 * Assinatura da armadura de um elemento/marca (não do projeto inteiro): mover ou editar outro elemento não refaz o
 * detalhe nem a tabela de ferros/resumo de aço deste. Leva o elemento (que carrega regras próprias e posições), o
 * tipo, as cotas dos níveis e os tipos de estaca.
 */
function sigDaArmadura(p: Project, elementos: readonly Element[], extra: readonly unknown[]): Sig {
  const deps: unknown[] = [...extra];
  for (const e of elementos) {
    deps.push(e, tipoDoElemento(p, e));
    if (e.kind === 'footing' && e.columnId) {
      const c = p.elements[e.columnId];
      if (c) deps.push(c, tipoDoElemento(p, c));
    }
  }
  deps.push(cotasDosNiveis(p), p.pileTypes ?? null);
  return deps;
}

/** Chave da entrada no cache: a mesma vista de planta desenha diferente numa prancha de arquitetura. */
function chaveDaVista(p: Project, v: SheetViewport, lang: Lang, contexto: string): string {
  return viewportPartsKey(v, lang, contexto) + (v.view.kind === 'plan' && emPranchaDeArquitetura(p, v.id) ? '|arq' : '');
}

/** Assinatura de validade da vista no cache: só inclui o que o desenho daquela vista realmente lê. */
function sigDaViewport(p: Project, v: SheetViewport, baseSig: Sig, manterPreventivo = false): Sig {
  // Assinatura por vista: o que a vista lê do projeto, sem invalidar as demais tabelas/vistas irmãs.
  let sig: Sig = baseSig;
  if (v.view.kind === 'detalhePreventivo') {
    // O detalhe construtivo do preventivo é desenho puro (valores da própria vista): editar o modelo não o invalida.
    sig = SEM_MODELO;
  } else if (v.view.kind === 'preventivoTable') {
    // Só a especificação do equipamento dessa tabela importa (editar outra tabela não a refaz).
    sig = [p.preventivoEspecificacoes?.[v.view.equipamento] ?? null];
  } else if (v.view.kind === 'preventivoNotes') {
    // Só as notas gerais importam (editar o modelo ou uma especificação não refaz as notas).
    sig = [p.preventivoNotasGerais ?? null];
  } else if (v.view.kind === 'armaduraDetail') {
    // Detalhe de armadura: só depende do elemento/marca desenhado (e das cotas de nível/tipos de estaca).
    const elId = v.view.elementId;
    const escalas = elId !== undefined
      ? [JSON.stringify(escalasDetalhamentoDaPeca(p, elId)), JSON.stringify(configuracaoEscalasDaPeca(p, elId).desenhos ?? null)]
      : [];
    sig = sigDaArmadura(p, elementosDoDetalhe(p, v.view), [v.view.elementId ?? null, v.view.marca ?? null, v.view.elementKind ?? null, v.view.part ?? null, v.view.desenho ?? null, ...escalas]);
  } else if (v.view.kind === 'scheduleTable' && (v.view.table === 'ferros' || v.view.table === 'resumoAco' || v.view.table === 'tabelaPesos')) {
    // Tabela de ferros/resumo/tabela dos pesos: com escopo (elemento, marca ou ids) depende só desses elementos; sem escopo, do projeto.
    const ids = idsDoEscopo(p, v.view);
    if (ids !== null) {
      const elementos = ids.map((id) => p.elements[id]).filter((e): e is Element => !!e);
      sig = sigDaArmadura(p, elementos, [v.view.table, ids.length, ...ids, v.view.perdaPct ?? 0]);
    }
  }
  // O desenho lê o kernel (corte, terreno, massa, guarda-corpo, cortina): a prontidão dele faz parte da assinatura.
  const out = [...sig, '|kernel|', assinaturaDoKernelDoDesenho()];
  // Planta em folha preventiva preserva equipamentos preventivos e não deve dividir cache com folha de arquitetura.
  if (manterPreventivo && v.view.kind === 'plan') out.push('|prev|');
  return out;
}

/** Indica se a vista já está em cache para a assinatura atual do modelo e do kernel (sem alterar LRU nem contadores). */
export function temViewportPartsCached(p: Project, v: SheetViewport, lang: Lang, baseSig: Sig = modelSig(p), manterPreventivo = false, contexto = ''): boolean {
  if (!cacheable(v.view)) return false;
  return partsCache.has(chaveDaVista(p, v, lang, contexto), sigDaViewport(p, v, baseSig, manterPreventivo));
}

/** Motivo pelo qual um resultado do worker não foi guardado no cache. */
export type MotivoRecusaSemear = 'nao-guardavel' | 'assinatura' | 'vazio';

/**
 * Alimenta o cache de partes de uma vista já calculada fora da thread principal. Recusa resultados gerados com outro estado
 * do kernel (evita envenenar o cache sem terreno/massa/guarda-corpo/cortina) e diz o motivo da recusa: `nao-guardavel`
 * (vista fora do cache), `assinatura` (resultado de outro estado do kernel) ou `vazio` (nada desenhado com o kernel
 * ainda não pronto, que pode ser só o kernel carregando).
 */
export function semearViewportParts(
  p: Project,
  v: SheetViewport,
  lang: Lang,
  parts: ViewportParts,
  baseSig: Sig = modelSig(p),
  manterPreventivo = false,
  kernelSigOrigem?: string,
  contexto = '',
): true | MotivoRecusaSemear {
  if (!cacheable(v.view)) return 'nao-guardavel';
  if (kernelSigOrigem !== undefined && kernelSigOrigem !== assinaturaDoKernelDoDesenho()) return 'assinatura';
  const vazio = parts.fills.length === 0 && parts.paths.length === 0 && parts.texts.length === 0;
  if (vazio && !kernelDoDesenhoPronto()) return 'vazio';
  partsCache.set(chaveDaVista(p, v, lang, contexto), sigDaViewport(p, v, baseSig, manterPreventivo), { parts, at: { x: v.at.x, y: v.at.y } });
  return true;
}

/**
 * Partes da vista com o cache. `compute` calcula do zero (com a vista como está). `exact` = só aceita acerto com a
 * mesma posição (sem translação), para o PDF/DXF saírem bit a bit como o cálculo direto. Devolve o desenho e o
 * deslocamento a somar (zero quando a posição é a mesma do cache).
 */
export function cachedViewportParts(
  p: Project,
  v: SheetViewport,
  lang: Lang,
  compute: () => ViewportParts,
  sig: Sig = modelSig(p),
  exact = false,
  contexto = '',
  manterPreventivo = false,
): { parts: ViewportParts; shift: SheetPoint } {
  if (!cacheable(v.view)) return { parts: compute(), shift: { x: 0, y: 0 } };
  const key = chaveDaVista(p, v, lang, contexto);
  // Assinatura por vista: o que a vista lê do projeto, sem invalidar as demais tabelas/vistas irmãs; inclui prontidão do kernel.
  sig = sigDaViewport(p, v, sig, manterPreventivo);
  const hit = partsCache.get(key, sig);
  if (hit) {
    const shift = { x: v.at.x - hit.at.x, y: v.at.y - hit.at.y };
    if (!exact || (shift.x === 0 && shift.y === 0)) return { parts: hit.parts, shift };
  }
  const parts = compute();
  // A prontidão do kernel faz parte da validade do desenho: ao ficar pronto, o que foi montado antes (mesmo vazio) é refeito.
  const vazio = parts.fills.length === 0 && parts.paths.length === 0 && parts.texts.length === 0;
  if (!(vazio && !kernelDoDesenhoPronto())) partsCache.set(key, sig, { parts, at: { x: v.at.x, y: v.at.y } });
  return { parts, shift: { x: 0, y: 0 } };
}
