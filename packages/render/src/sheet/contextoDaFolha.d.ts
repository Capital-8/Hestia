import type { ResolvedLevel } from '@hestia/engine';
import { type Project, type Sheet, type SheetViewport } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import type { ViewportParts } from './types.ts';
export interface ContextoDaFolha {
    /** Carimbo do preventivo: planta sem lote/marcas e com os nomes dos ambientes. */
    preventivo: boolean;
    /** A folha tem a tabela de sinalização (muda a tabela de incêndio). */
    comPlacas: boolean;
    /** Folha com vistas do preventivo: a planta padrão mantém os equipamentos preventivos. */
    manterPreventivo: boolean;
}
/** Indica se a folha contém vistas do preventivo (para manter equipamentos preventivos visíveis na planta padrão). */
export declare function ehFolhaPreventiva(s: Pick<Sheet, 'viewports'>): boolean;
export declare function contextoDaFolha(s: Pick<Sheet, 'viewports' | 'stamp'>): ContextoDaFolha;
/** Parte do contexto que entra na chave do cache (vazia numa folha comum). */
export declare function chaveDoContexto(c: ContextoDaFolha): string;
/** Planta de uma vista com o contexto da folha. */
export declare function planDaFolha(p: Project, v: SheetViewport, lang: Lang, c?: Partial<ContextoDaFolha>, resolved?: ResolvedLevel): ViewportParts;
