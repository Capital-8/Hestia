import { type Component, type Lang, type Project } from '@hestia/model';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
interface ResultadoChamadaPlanta {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
}
/** Contadores para os testes de fluidez: chamadas numeradas efetivamente montadas na planta. */
export declare function estatisticasChamadaPreventivaPlanta(): {
    calculos: number;
    acertos: number;
};
export declare function zerarEstatisticasChamadaPreventivaPlanta(): void;
export declare function chamadaPreventivaEmCache(p: Project, e: Component, lang: Lang, escala: number, numero: number, theme: PlanTheme): ResultadoChamadaPlanta;
export {};
