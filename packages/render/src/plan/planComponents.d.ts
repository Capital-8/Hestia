import { type DetalhePlanta } from '@hestia/engine';
import { type Component, type Project } from '@hestia/model';
import type { CaixaRotulo } from './roofsRotulos.ts';
import { type OpcoesTubo } from './planTubo.ts';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
export { estatisticasChamadaPreventivaPlanta, zerarEstatisticasChamadaPreventivaPlanta } from './planComponentsChamadaCache.ts';
/**
 * Desenha um componente na planta: a geometria automática (ver `desenharGeometriaDoComponente`) e os símbolos 2D da família
 * (ficha D2). Um símbolo com `substituiGeometria` que vale na planta tira a geometria automática; os símbolos entram por
 * cima. Os textos dos símbolos vão para `labels`.
 */
export declare function desenharComponenteEmPlanta(p: Project, c: Component, theme: PlanTheme, fills: FillOp[], strokes: StrokeOp[], sombreado?: boolean, fillsAereos?: FillOp[], detalhe?: DetalhePlanta, aramado?: boolean, labels?: LabelOp[], tubo?: OpcoesTubo): void;
/**
 * Contorno real da família para a prévia de colocação: o símbolo 2D de planta e, quando ele não substitui a geometria, a
 * projeção das peças/corpos (tudo em traços). O fantasma da inserção ao vivo usa isto no lugar do retângulo da pegada,
 * para o usuário ver a frente, as costas e os detalhes do aparelho antes de confirmar.
 */
export declare function contornoDaPreviaEmPlanta(p: Project, c: Component, theme: PlanTheme): StrokeOp[];
/** Gera fills, strokes e textos (símbolos) de todos os componentes visíveis do nível para `build.ts`. */
export declare function componentsPlanOps(p: Project, levelId: string, theme: PlanTheme, hidden: ReadonlySet<string> | undefined, sombreado?: boolean, detalhe?: DetalhePlanta, aramado?: boolean, tubo?: OpcoesTubo & {
    segmentosArquitetura?: ReadonlyArray<{
        a: {
            x: number;
            y: number;
        };
        b: {
            x: number;
            y: number;
        };
    }>;
}, obstaculosExternos?: readonly CaixaRotulo[]): {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
};
