import type { ResolvedRoof } from '@hestia/engine';
import type { Project } from '@hestia/model';
import type { MultiPolygon } from '@hestia/geom';
import type { FloorOps } from './floors.ts';
import type { EspessurasDoTelhado } from './roofsTracos.ts';
import type { PlanTheme } from './types.ts';
/**
 * Opacidade do preenchimento leve da projeção. Baixa de propósito: a água fora do intervalo de vista só mostra a forma e
 * o tom por água, e o que está por baixo (paredes, grade) continua legível.
 */
export declare const PREENCHIMENTO_PROJECAO = 0.3;
/** Opacidade das linhas internas tracejadas: um pouco mais leves que o beiral, que é o contorno principal. */
export declare const ALPHA_LINHA_PROJECAO = 0.75;
/** Tracejado do beiral, da cumeeira, do espigão e do desnível (traço e vão, em px de tela). */
export declare const TRACO_PROJECAO: [number, number];
/** Tracejado do rincão: pontilhado curto, para não confundir com a cumeeira. */
export declare const TRACO_RINCAO: [number, number];
/**
 * Projeção de um telhado inteiro fora do intervalo de vista, com a opção "Projeção da cobertura" ligada: beiral tracejado
 * (como antes), linhas internas tracejadas finas, empena e desnível, e o preenchimento leve de cada água na cor do
 * material e no tom do telhado cortado. Sem seta de caimento, sem rótulo de área e sem hachura. `rica` = false (planta
 * de cobertura) deixa só o contorno. `coarse`: sem linhas internas (o grosseiro não tem símbolos).
 */
export declare function projecaoDoTelhado(r: ResolvedRoof, p: Project, foot: MultiPolygon, base: string, theme: PlanTheme, esp: EspessurasDoTelhado, sunAzimuth: number, _scale: number, opts: {
    rica: boolean;
    coarse: boolean;
    prancha?: boolean;
}): FloorOps;
