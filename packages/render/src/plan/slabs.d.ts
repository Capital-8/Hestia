import { type Vec2 } from '@hestia/geom';
import { type ElementJunction, type ResolvedSlab, type ResolvedSlabLayer } from '@hestia/engine';
import { type DetailLevel, type Discipline, type Id, type Project } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import { type FloorOps } from './floors.ts';
import { type PlanPaint } from './style.ts';
import type { Espessura, PlanTheme, StrokeOp } from './types.ts';
/**
 * Camada estrutural da laje (função 'structure'; sem ela, a de topo). Fica para corte, estrutura e legenda: a superfície
 * vista de planta usa a camada de topo não membrana (o acabamento), ver `slabOpsOf`.
 */
export declare function structuralLayer(p: Project, s: ResolvedSlab): ResolvedSlabLayer | undefined;
/**
 * Seta de caimento: segmento de 80 px centrado no ponto, na direção `dir` da inclinação (para onde a face sobe), com
 * cabeça de 7 px e a espessura `espessura` (a do corte da categoria). Marcador em pixels: a seta tem o mesmo tamanho na
 * tela para qualquer zoom (ver `marcadores.ts`).
 */
export declare function slopeArrow(dir: Vec2, at: Vec2, _v: Viewport | undefined, theme: PlanTheme, espessura: Espessura): StrokeOp[];
/** Meia haste e ponta da seta de direção da armadura da laje selecionada, em pixels de tela. */
export declare const SETA_DIRECAO_MEIA_PX = 26;
export declare const SETA_DIRECAO_PONTA_PX = 8;
/**
 * Seta da direção da armadura da laje selecionada: haste centrada em `at`, no sentido `dir`, com a ponta em +dir.
 * Marcador em pixels (mesmo tamanho em qualquer zoom), na cor de seleção.
 */
export declare function directionArrow(dir: Vec2, at: Vec2, theme: PlanTheme): StrokeOp[];
/**
 * Lajes do nível na planta (D1). Desenhadas antes dos pisos e das paredes: a laje fica por baixo do piso. Cor do
 * acabamento (camada de topo não membrana) misturada com o papel no sombreado; hachura do acabamento visível quando as
 * linhas ficam legíveis na tela (no padrão real, pelo passo entre linhas); contorno como faixa preenchida de 1,5 px
 * (traços seriam cobertos pelos preenchimentos seguintes). Com etiquetas ligadas, código e área. Com inclinação, seta de
 * caimento e percentual (fora do grosseiro).
 */
export declare function slabFills(p: Project, levelId: Id, theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, hidden?: ReadonlySet<Id>, paint?: PlanPaint, scale?: number, disciplina?: Discipline): FloorOps;
/** Operações de uma laje (preenchimento, contorno, seta de caimento e etiquetas). `slabFills` as junta; a planta as ordena pela cota. */
export declare function slabOpsOf(p: Project, s: ResolvedSlab, theme: PlanTheme, dark: boolean, detail: DetailLevel, v: Viewport, paint: PlanPaint, el?: ElementJunction, scale?: number, disciplina?: Discipline): FloorOps;
/** Destaque de seleção e de hover das lajes (D1), no mesmo padrão dos pisos. */
export declare function slabSelectionOps(p: Project, levelId: Id, selection: Id[], hover: Id | null, theme: PlanTheme, v: Viewport, hidden?: ReadonlySet<Id>, grips?: boolean): FloorOps;
