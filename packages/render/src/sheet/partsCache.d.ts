import { type SectionLine, type SectionResult } from '@hestia/engine';
import { type Id, type Project, type SheetViewport, type SheetViewSource } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import { type Sig } from './cache.ts';
import type { SheetPoint, ViewportParts } from './types.ts';
/** Um `SectionResult` sem nenhum desenho (só níveis/cotas): pode ser vista vazia legítima ou corte pendente do kernel. */
export declare function resultadoDeCorteVazio(valor: unknown): boolean;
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
/** Contadores para testes e medição. */
export declare const sheetCacheStats: {
    parts: () => {
        hits: number;
        misses: number;
        size: number;
    };
    sections: () => {
        hits: number;
        misses: number;
        size: number;
    };
    clear: () => void;
};
/** A vista está numa prancha da disciplina Arquitetura? Só nessas a planta esconde os itens das outras disciplinas. */
export declare function emPranchaDeArquitetura(p: Project, viewportId: Id): boolean;
/** Chave do desenho de uma vista: tudo que muda o desenho, menos a posição absoluta da caixa. */
export declare function viewportPartsKey(v: SheetViewport, lang: Lang, contexto?: string): string;
/** Indica se o corte/elevação já está em cache para a versão atual do modelo e do kernel. */
export declare function temSectionCached(p: Project, line: SectionLine): boolean;
/** Alimenta o cache de cortes da prancha com um resultado já calculado em segundo plano. */
export declare function semearSectionCache(p: Project, line: SectionLine, value: SectionResult): void;
/** Corte/elevação em cache: o motor só depende do modelo, da linha e da prontidão do kernel (a escala da vista não entra). */
export declare function computeSectionCached(p: Project, line: SectionLine): SectionResult;
export declare function cacheable(view: SheetViewSource): boolean;
/** Indica se a vista já está em cache para a assinatura atual do modelo e do kernel (sem alterar LRU nem contadores). */
export declare function temViewportPartsCached(p: Project, v: SheetViewport, lang: Lang, baseSig?: Sig, manterPreventivo?: boolean, contexto?: string): boolean;
/** Motivo pelo qual um resultado do worker não foi guardado no cache. */
export type MotivoRecusaSemear = 'nao-guardavel' | 'assinatura' | 'vazio';
/**
 * Alimenta o cache de partes de uma vista já calculada fora da thread principal. Recusa resultados gerados com outro estado
 * do kernel (evita envenenar o cache sem terreno/massa/guarda-corpo/cortina) e diz o motivo da recusa: `nao-guardavel`
 * (vista fora do cache), `assinatura` (resultado de outro estado do kernel) ou `vazio` (nada desenhado com o kernel
 * ainda não pronto, que pode ser só o kernel carregando).
 */
export declare function semearViewportParts(p: Project, v: SheetViewport, lang: Lang, parts: ViewportParts, baseSig?: Sig, manterPreventivo?: boolean, kernelSigOrigem?: string, contexto?: string): true | MotivoRecusaSemear;
/**
 * Partes da vista com o cache. `compute` calcula do zero (com a vista como está). `exact` = só aceita acerto com a
 * mesma posição (sem translação), para o PDF/DXF saírem bit a bit como o cálculo direto. Devolve o desenho e o
 * deslocamento a somar (zero quando a posição é a mesma do cache).
 */
export declare function cachedViewportParts(p: Project, v: SheetViewport, lang: Lang, compute: () => ViewportParts, sig?: Sig, exact?: boolean, contexto?: string, manterPreventivo?: boolean): {
    parts: ViewportParts;
    shift: SheetPoint;
};
