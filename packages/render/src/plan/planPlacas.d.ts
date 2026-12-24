import { type Component, type DadosPlacaDesenho, type DesenhoPlacaPlanta, type Lang, type ModoPlantaPlaca } from '@hestia/model';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from './types.ts';
/** Largura de tela (px) abaixo da qual a placa vira o retângulo simplificado, sem glifos. */
export declare const LARGURA_MINIMA_PLACA_PX = 24;
/** Zoom (px/m) em que a placa começa a ficar pequena demais para os glifos: largura de papel × escala. */
export declare function limiarZoomPlacaSimplificada(dados: Pick<DadosPlacaDesenho, 'larguraMm' | 'alturaMm'>, escala: number): number;
export interface OpcoesPlacaPlantaRender {
    escala: number;
    modo?: ModoPlantaPlaca;
    numero: number;
    theme: PlanTheme;
    lang?: Lang;
    /** Maior lado do símbolo em mm de papel (padrão do modelo). */
    larguraPapelMm?: number;
    /** Vão (m) da porta que hospeda a placa: o símbolo sai do vão. */
    vaoPortaM?: number;
    /** Desenha só o retângulo na cor (planta afastada). A prancha/PDF não usa. */
    simplificada?: boolean;
}
export interface ResultadoPlacaPlantaRender {
    fills: FillOp[];
    strokes: StrokeOp[];
    labels: LabelOp[];
    desenho: DesenhoPlacaPlanta;
}
/** Converte o desenho puro da placa (metros) nas listas de desenho da planta (com cache por instância e opções). */
export declare function desenhoPlacaEmPlanta(c: Component, dados: DadosPlacaDesenho, opcoes: OpcoesPlacaPlantaRender): ResultadoPlacaPlantaRender;
