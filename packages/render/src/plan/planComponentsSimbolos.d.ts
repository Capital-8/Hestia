import { type Vec2 } from '@hestia/geom';
import { type DetalhePlanta, type SimboloResolvido } from '@hestia/engine';
import { type Component, type ConjuntoSimbolos, type CorSimbolo, type NivelDetalhe, type Project } from '@hestia/model';
import type { FillOp, LabelOp, StrokeOp } from './types.ts';
/**
 * O símbolo aparece no nível de detalhe? Sem `detalhe` (ou vazio), vale sempre; caso contrário, apenas nos níveis
 * listados (mesmo critério de `corpoVisivel3d`).
 */
export declare function simboloNoDetalhe(detalhe: readonly NivelDetalhe[] | null | undefined, nivel: DetalhePlanta): boolean;
/** `detalhe` do símbolo na família original (ou no resolvido); `undefined` quando ausente. */
export declare function detalheDoSimbolo(p: Project, c: Component, id: string): NivelDetalhe[] | undefined;
/** Resultado da conversão de um símbolo para o desenho: máscaras, traços e textos em coordenadas do destino. */
export interface EstiloGeometriaSimbolo {
    tracoMm?: number;
    corPaleta?: CorSimbolo;
}
export interface GeometriaSimbolo {
    mascaras: Array<{
        pts: Vec2[];
        cor?: string;
        borda: boolean;
        tracejado: boolean;
        preenchimento?: boolean;
    } & EstiloGeometriaSimbolo>;
    strokes: Array<{
        pts: Vec2[];
        closed: boolean;
        tracejado: boolean;
    } & EstiloGeometriaSimbolo>;
    /** `alturaMaxima` (m de modelo) é o maior texto que ainda cabe no contorno do símbolo, quando há contorno. */
    textos: Array<{
        at: Vec2;
        texto: string;
        altura: number;
        alturaMaxima?: number;
        corPaleta?: CorSimbolo;
    }>;
}
/**
 * Converte os primitivos de um símbolo. `paraDestino(u, v)` leva um ponto LOCAL do símbolo (m, no seu plano) ao destino
 * (planta: mundo do componente; corte: (t, z)). Como a conversão é aplicada ponto a ponto, espelho e rotação valem nos arcos.
 * Com `escala > 1` (planta de prancha), cada texto recebe o teto de altura que cabe no contorno do símbolo.
 */
export declare function geometriaDoSimbolo(simbolo: SimboloResolvido, paraDestino: (u: number, v: number) => Vec2, escala?: number, papelDaEscala?: boolean): GeometriaSimbolo;
/** Altura mínima legível em prancha (mm no papel) para textos de símbolos 2D nas escalas de projeto (1:50, 1:100). */
export declare const ALTURA_MINIMA_TEXTO_SIMBOLO_MM = 2;
/**
 * Ângulo de leitura (graus) do texto de um símbolo: acompanha a rotação da instância, mas fica sempre na faixa legível
 * (-90, 90] — nunca de cabeça para baixo (180/270) nem espelhado. A geometria continua com a rotação e o espelho da instância.
 */
export declare function anguloLegivelDoSimbolo(rotacaoGraus: number): number;
/**
 * Rótulo de planta de um texto de símbolo: sem escala de vista, usa `escala: 1` e corpo em mm = altura (m) × 1000.
 * Com `escala > 1` (ex.: 50 ou 100), o corpo vai em mm de PAPEL na escala da vista (`papel: { escala, fontMm }`),
 * como as demais anotações; na prancha `convert.ts` lê `fontMm` direto (antes ficava o mm de modelo e a letra saía
 * gigante). `papelDaEscala` indica que o próprio símbolo já veio em escala de papel (conjunto de símbolos elétricos):
 * o tamanho acompanha a vista. Símbolo de modelo (famílias do preventivo etc.) fica com o mesmo tamanho de papel nas
 * escalas de projeto (1:50 e 1:100): piso de `ALTURA_MINIMA_TEXTO_SIMBOLO_MM` e teto no que cabe no contorno do símbolo.
 * `alturaMaxima` (m de modelo, quando o texto tem contorno) limita o piso: o corpo nunca cresce além do contorno.
 */
export declare function rotuloDeTexto(at: Vec2, texto: string, altura: number, cor: string, rotacao: number, escala?: number, alturaMaxima?: number, papelDaEscala?: boolean): LabelOp;
/** Símbolos da planta de um componente: máscaras, traços e textos já no mundo, e se algum deles substitui a geometria automática. */
export interface SimbolosDePlanta {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
    substituiGeometria: boolean;
}
export declare function simbolosDePlanta(p: Project, c: Component, cor: string, detalhe: DetalhePlanta, corFundo?: string, escala?: number, conjunto?: ConjuntoSimbolos, corTexto?: string): SimbolosDePlanta;
