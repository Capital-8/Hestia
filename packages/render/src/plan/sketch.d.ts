import { type SketchDraft, type SketchResult, type Vec2 } from '@hestia/geom';
import { type Viewport } from '../viewport.ts';
import type { PlanOps, PlanTheme } from './types.ts';
import { type ResolvedUnits } from '@hestia/model';
/** Vermelho dos problemas: fica legível sobre o claro e o escuro, e não se confunde com o rosa do rascunho. */
export declare const SKETCH_ISSUE = "#e53935";
/** Caixa da janela de seleção em arraste: `window` (da esquerda para a direita) é preenchida. */
export interface SketchSelectionBox {
    a: Vec2;
    b: Vec2;
    window: boolean;
}
/**
 * Operações de desenho do esboço em planta: linhas em rosa (1,5 px, arcos amostrados como arcos), vértices como
 * quadradinhos, realce das selecionadas e do cursor, furos em laranja translúcido e legenda, linhas dos problemas em vermelho com
 * balão, e (só no telhado) o triângulo de inclinação por aresta do laço externo.
 */
export declare function sketchOps(draft: SketchDraft, result: SketchResult, theme: PlanTheme, view: Viewport, hover?: string | null, box?: SketchSelectionBox | null, units?: ResolvedUnits): PlanOps;
/**
 * Hit-test de linha: id da aresta mais próxima de `at` (pixels de tela) dentro de `tolPx`, ou `null`. Arcos são testados
 * pela poligonal que se desenha, então o clique segue a curva.
 */
export declare function sketchHitSeg(draft: SketchDraft, at: Vec2, view: Viewport, tolPx?: number): string | null;
/**
 * Hit-test do triângulo de inclinação de uma aresta do laço externo: centro em pixels de tela e raio (o círculo que
 * contém o triângulo). `null` fora do telhado, sem laço externo ou para aresta que não é do laço. Valida o rascunho
 * de novo, pois não recebe o resultado.
 */
export declare function sketchTriangleAt(draft: SketchDraft, segId: string, view: Viewport): {
    center: Vec2;
    r: number;
} | null;
