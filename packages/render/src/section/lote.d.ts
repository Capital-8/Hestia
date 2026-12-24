import { type SectionLine, type SectionResult } from '@hestia/engine';
import { type Id, type PapelLadoLote, type Project } from '@hestia/model';
import type { Lang } from '../i18n.ts';
import type { PlanPaint } from '../plan/style.ts';
import type { LabelOp, PlanTheme, StrokeOp } from '../plan/types.ts';
/** Palavra "divisa" no idioma dado. */
export declare function textoDivisa(lang?: Lang): string;
/** Papel do lado do lote no idioma dado (frente, lateral ou fundo). */
export declare function textoLadoDivisa(lang: Lang, papel: PapelLadoLote): string;
/** Rótulo da marca: "divisa: frente" (no idioma pedido). */
export declare function rotuloDivisa(lang: Lang, papel: PapelLadoLote): string;
/** Altura mínima da marca acima da superfície do terreno (m). */
export declare const ALTURA_MINIMA_MARCA_DIVISA = 1.5;
export interface CruzamentoDivisa {
    loteId: Id;
    /** Índice do lado no contorno do lote. */
    lado: number;
    papel: PapelLadoLote;
    /** Distância `s` ao longo da linha do corte/elevação (coordenada x do desenho da vista). */
    s: number;
    /** Ponto em planta onde o plano cruza o lado do lote. */
    x: number;
    y: number;
}
/** Cruzamentos do plano da vista (SectionLine) com os contornos dos lotes do projeto, em ordem de lote e de `s`. */
export declare function cruzamentosDasDivisas(p: Pick<Project, 'elements'>, line: SectionLine | undefined): CruzamentoDivisa[];
/** Cota do topo do terreno cortado em `s` (a superfície mais alta das linhas do terreno naquele s), ou undefined. */
export declare function cotaDoTerrenoNoCorteEm(p: Pick<Project, 'elements'> & Partial<Pick<Project, 'levels'>>, s: SectionResult, hidden: ReadonlySet<Id> | undefined, x: number): number | undefined;
export interface OpsLoteCorte {
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/**
 * Desenho da marca da divisa no corte/elevação. `paint` é a da categoria `lot` (desligada, nada sai); `hidden` traz o
 * Hide in View/Isolar da vista. Cada cruzamento vira um traço vertical da cota do terreno cortado (ou do nível do
 * lote) até o topo da vista (pelo menos `ALTURA_MINIMA_MARCA_DIVISA` acima da base), com o rótulo no topo.
 */
export declare function loteCorteOps(p: Project, s: SectionResult, theme: PlanTheme, dark: boolean, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, scale: number, lang?: Lang): OpsLoteCorte;
