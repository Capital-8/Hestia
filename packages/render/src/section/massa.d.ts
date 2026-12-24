import { type SectionResult } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import type { PlanPaint } from '../plan/style.ts';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';
type Pt = {
    x: number;
    y: number;
};
/**
 * Massas no corte e na elevação (ficha V3, A.4 regra 9): as linhas vêm do kernel (`massa_corte`) em `(s, z)`, pelo mesmo caminho do guarda-corpo.
 * Peça cortada (estilo 0): contorno pesado (`paint.cut`) e preenchimento claro. Peça projetada (estilo 1): contorno fino (`paint.proj`) na cor
 * fraca do guarda-corpo. Feição (estilo 3): linha aberta com `paint.proj` numa cor mais fraca ainda (mais fina na leitura, sem peso novo).
 * Categoria desligada ou massa oculta não desenha. Sem kernel pronto não desenha (sem reserva em corte), e nunca lança.
 */
export declare function massaCorteOps(p: Project, s: SectionResult, theme: PlanTheme, dark: boolean, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, fills: FillOp[], strokes: StrokeOp[], 
/** Seleção e cursor da vista: a massa selecionada leva a cor de seleção, como o guarda-corpo (decisão 0016). */
highlight?: {
    selection: readonly Id[];
    hover: Id | null;
}): void;
/**
 * Massa sob o ponto (s, z) do corte ou da elevação, pelas mesmas linhas que o corte desenha. Oculta na vista não é alvo; sem kernel, null.
 * O contorno cortado ou projetado é a região clicável; a tolerância vem do chamador (unidades do desenho).
 */
export declare function pickMassaNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, ponto: Pt, tolerance: number): Id | null;
/** Massas que a caixa de seleção do corte pega (coordenadas (s, z)): janela ou cruzamento, como o guarda-corpo. Sem kernel, vazio. */
export declare function massasNaCaixaDoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, a: Pt, b: Pt): Id[];
export {};
