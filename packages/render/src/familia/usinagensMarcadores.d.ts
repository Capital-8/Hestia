import type { PecaResolvida } from '@hestia/engine';
import type { NivelDetalhe3d } from './logica.ts';
type Vetor3 = [number, number, number];
export type FormaMarcador = 'disco' | 'caixa';
/** Um marcador de usinagem em coordenadas locais da peça (origem = canto mínimo da caixa, metros). */
export interface Marcador {
    /** 'disco' para furo; 'caixa' para rasgo e recorte. */
    forma: FormaMarcador;
    /** Centro do marcador, exatamente sobre o plano da face indicada. */
    centro: Vetor3;
    /** Normal unitária da face, apontando para fora da peça (uma das seis direções de eixo). */
    normal: Vetor3;
    /** Raio do disco (m); 0 na caixa. */
    raio: number;
    /** Dimensões da caixa nos eixos mundiais X, Y, Z (m); [0, 0, 0] no disco. */
    dimensoes: Vetor3;
    /** Altura (espessura) do marcador ao longo da normal (m). */
    altura: number;
}
/**
 * Marcadores das usinagens de uma peça (m, coordenadas locais da peça): furo → disco no diâmetro e posição sobre a
 * face (passante também na oposta); rasgo/recorte → caixa pelo comprimento e largura; tipos ou faces desconhecidos
 * e valores inválidos são ignorados sem lançar.
 */
export declare function marcadoresDaPeca(peca: PecaResolvida): Marcador[];
/** Marcadores visíveis? Somem no detalhe 'grosso' (o mais simples); na peça selecionada continuam. */
export declare function marcadoresVisiveis(detalhe: NivelDetalhe3d, pecaSelecionada: boolean): boolean;
export {};
