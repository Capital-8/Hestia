import { type SectionResult } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import type { PlanPaint } from '../plan/style.ts';
import type { FillOp, PlanTheme, StrokeOp } from '../plan/types.ts';
type Pt = {
    x: number;
    y: number;
};
/**
 * Guarda-corpos no corte e na elevacao (decisao 0055): as linhas vem do kernel (`guarda_corte`) em coordenadas (s, z) do plano da vista, as mesmas do
 * resto do desenho. Peca cortada: contorno pesado e preenchimento claro; peca projetada: contorno fino. Sem kernel pronto nao desenha.
 */
export declare function guardaCorpoCorteOps(p: Project, s: SectionResult, theme: PlanTheme, dark: boolean, hidden: ReadonlySet<Id> | undefined, paint: PlanPaint, fills: FillOp[], strokes: StrokeOp[], reveal?: {
    revelados: ReadonlySet<Id> | undefined;
    contorno: (pts: Pt[]) => void;
}, 
/** Seleção e cursor da vista: o guarda-corpo selecionado leva a cor de seleção, como parede e escada (decisão 0016). */
highlight?: {
    selection: readonly Id[];
    hover: Id | null;
}): void;
/** Guarda-corpos que aparecem no desenho do corte ou da elevação (visíveis, fora os ocultos da vista). */
export declare function guardaCorposVisiveisNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined): Id[];
/** Guarda-corpos que a caixa de seleção do corte pega (coordenadas (t,z)): janela = todas as peças dentro; cruzamento = alguma peça toca a caixa. */
export declare function guardaCorpoNaCaixaDoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, a: Pt, b: Pt): Id[];
/**
 * Guarda-corpo sob o ponto (s, z) do corte ou da elevacao: usa as mesmas linhas desenhadas (`guarda_corte`), pelo `guardaCorpoNoPonto` das vistas.
 * Oculto ou isolado fora nao e alvo. Null sem kernel pronto ou fora do desenho.
 */
export declare function pickGuardaCorpoNoCorte(p: Project, s: SectionResult, hidden: ReadonlySet<Id> | undefined, point: {
    x: number;
    y: number;
}, tolerance: number): Id | null;
export {};
