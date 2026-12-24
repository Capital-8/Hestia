import { type SectionResult } from '@hestia/engine';
import type { Apresentacao, GraphicsCategory, Id, Project, Tone } from '@hestia/model';
import type { PlanDrawList, PlanTheme } from '../plan/types.ts';
import type { Viewport } from '../viewport.ts';
import type { Lang } from '../i18n.ts';
import type { SectionArmadurasOptions } from './armaduras.ts';
/**
 * Quadro da vista de corte/elevação (R4, Fase 2.5).
 *
 * A lista de desenho do corte não depende mais do pan/zoom: as espessuras vão com o peso de papel (`papel`) e a hachura
 * com `zoomMin`, então o shader aplica o zoom corrente. Com isso a lista é montada **uma vez** por
 * projeto+vista+tema+seleção e reaproveitada em todos os quadros seguintes; pan e zoom só mexem na câmera e no uniform
 * de zoom da cena. A geometria do corte (o `SectionResult` do motor) continua a mesma, e o caminho CPU resolve a lista
 * para o zoom corrente com `resolverLista` (mesmas contas de antes).
 */
/** Entrada do quadro: tudo o que muda a lista, menos a vista (pan, zoom e tamanho). */
export interface SectionFrameInput {
    project: Project;
    /** Versão do projeto no histórico (`editor.store.version`): muda a cada edição. */
    version: number | string;
    sectionId: Id;
    section: SectionResult;
    theme: PlanTheme;
    dark: boolean;
    showGrid: boolean;
    hidden?: ReadonlySet<Id>;
    revealed?: ReadonlySet<Id>;
    annotations?: import('@hestia/model').SectionAnnotations;
    /** Cotas com o texto suprimido (campo de valor aberto); entra na chave, então mudar o conjunto refaz a lista. */
    textoCotaOculto?: ReadonlySet<Id>;
    levelExtents?: Record<Id, {
        a: number;
        b: number;
    }>;
    levelHeads?: Record<Id, {
        dx: number;
        dy: number;
    }>;
    highlight?: {
        selection: Id[];
        hover: Id | null;
        aviso?: Id[];
        ligacao?: {
            componentId: Id;
            ligacaoId: string;
        } | null;
    };
    thinLines?: boolean;
    /** Tom por categoria da disciplina de trabalho: muda as cores/visibilidade do desenho, então entra na chave. */
    toneCategories?: Partial<Record<GraphicsCategory, Tone>>;
    /** Apresentação por categoria (tom, clareamento e opacidade): muda cores/alphas do desenho, então entra na chave. */
    apresentacoes?: Partial<Record<GraphicsCategory, Apresentacao>>;
    /** Idioma dos textos do desenho (marca da divisa do lote). */
    lang?: Lang;
    /** Armaduras 2D na vista (modo do store `armadurasVisiveis`); ausente/`off` não muda o desenho. */
    armaduras?: SectionArmadurasOptions;
}
/** Contadores do caminho de corte, para a bancada (`?debug=1`). */
export interface SectionFrameStats {
    /** Listas montadas na CPU. */
    builds: number;
    /** Quadros que reaproveitaram a lista (pan, zoom, cursor, nova renderização). */
    reuses: number;
    /** Tempo da última montagem e o acumulado (ms). */
    ultimoBuildMs: number;
    totalBuildMs: number;
    /** Listas resolvidas para o zoom corrente (só no caminho CPU). */
    resolvidos: number;
}
/**
 * Cache do desenho do corte por vista. A chave não tem `cx`, `cy`, `zoom`, `width` nem `height`: mudar a vista não refaz
 * nada. O fundo entra pela cor do tema, e a seleção/cursor pelos ids, como no `PlanFrame` da planta.
 */
export declare class SectionFrame {
    private project;
    private base;
    private key;
    private zoom;
    private resolved;
    private builds;
    private reuses;
    private resolvidos;
    private ultimoBuildMs;
    private totalBuildMs;
    /** Esquece a lista: o próximo quadro monta tudo de novo (troca de dispositivo, saída da vista). */
    reset(): void;
    stats(): SectionFrameStats;
    /** Chave da geometria: projeto, vista, tema, opções de desenho e o que a seleção/cursor acrescentam. */
    static keyOf(i: SectionFrameInput): string;
    /**
     * Lista de desenho da vista. Com GPU, a lista base volta como está: o shader aplica `papel`/`zoomMin` com o zoom
     * corrente. Sem GPU, o Canvas2D recebe a lista já resolvida para o zoom (e ela é cacheada por zoom).
     */
    drawList(input: SectionFrameInput, v: Viewport, gpu: boolean): PlanDrawList;
}
/** Cache da vista de corte do app (uma só: a tela mostra uma vista por vez). */
export declare const sectionFrame: SectionFrame;
