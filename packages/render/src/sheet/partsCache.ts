import { computeSection, kernelPendente, type SectionLine, type SectionResult } from '@hestia/engine';
import { viewportAnchor, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { assinaturaDoKernelDoDesenho, kernelDoDesenhoPronto } from '../kernelPronto.ts';
import { modelSig, SigCache, type Sig } from './cache.ts';
import type { SheetPoint, ViewportParts } from './types.ts';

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

const partsCache = new SigCache<CachedParts>(48);
/** Assinatura fixa das vistas que não dependem do modelo. */
const SEM_MODELO: Sig = [];
const sectionCache = new SigCache<SectionResult>(24);

/** Contadores para testes e medição. */
export const sheetCacheStats = {
  parts: () => ({ hits: partsCache.hits, misses: partsCache.misses, size: partsCache.size }),
  sections: () => ({ hits: sectionCache.hits, misses: sectionCache.misses, size: sectionCache.size }),
  clear: (): void => {
    partsCache.clear();
    sectionCache.clear();
  },
};

const r6 = (n: number): number => Math.round(n * 1e6) / 1e6;

/** Chave do desenho de uma vista: tudo que muda o desenho, menos a posição absoluta da caixa. */
export function viewportPartsKey(v: SheetViewport, lang: Lang): string {
  const a = viewportAnchor(v);
  return JSON.stringify([lang, v.view, v.estiloDetalhamento ?? null, v.scale, r6(v.size.w), r6(v.size.h), r6(a.x - v.at.x), r6(a.y - v.at.y)]);
}

/** Corte/elevação em cache: o motor só depende do modelo, da linha e da prontidão do kernel (a escala da vista não entra). */
export function computeSectionCached(p: Project, line: SectionLine): SectionResult {
  const key = JSON.stringify([line.a, line.b, line.depth, line.vertices ?? []]);
  const sig = [...modelSig(p), '|kernel|', assinaturaDoKernelDoDesenho()];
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
): { parts: ViewportParts; shift: SheetPoint } {
  if (!cacheable(v.view)) return { parts: compute(), shift: { x: 0, y: 0 } };
  const key = viewportPartsKey(v, lang);
  // Assinatura por vista: o que a vista lê do projeto, sem invalidar as demais tabelas/vistas irmãs.
  if (v.view.kind === 'detalhePreventivo') {
    // O detalhe construtivo do preventivo é desenho puro (valores da própria vista): editar o modelo não o invalida.
    sig = SEM_MODELO;
  } else if (v.view.kind === 'preventivoTable') {
    // Só a especificação do equipamento dessa tabela importa (editar outra tabela não a refaz).
    sig = [p.preventivoEspecificacoes?.[v.view.equipamento] ?? null];
  } else if (v.view.kind === 'preventivoNotes') {
    // Só as notas gerais importam (editar o modelo ou uma especificação não refaz as notas).
    sig = [p.preventivoNotasGerais ?? null];
  }
  // O desenho lê o kernel (corte, terreno, massa, guarda-corpo, cortina): a prontidão dele faz parte da assinatura.
  sig = [...sig, '|kernel|', assinaturaDoKernelDoDesenho()];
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
