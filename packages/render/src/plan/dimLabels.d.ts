import { type DimensionGeometry } from '@hestia/model';
import type { Viewport } from '../viewport.ts';
import type { Espessura, LabelOp, StrokeOp } from './types.ts';
/** Largura aproximada do valor em px de tela: cerca de 0,6 em por caractere (dígitos, vírgula, espaço e "m"). */
export declare const valueWidthPx: (text: string, fontPx: number) => number;
/**
 * Distância do centro do rótulo até a linha de cota, em alturas do texto, para os rótulos afastados. Trechos
 * vizinhos que não cabem alternam entre as duas alturas, então um não cobre o outro.
 */
export declare const LANE_HEIGHTS: readonly [1.6, 3];
export interface DimensionLabelOps {
    labels: LabelOp[];
    strokes: StrokeOp[];
    /** O valor não coube no trecho: o rótulo foi afastado com linha de chamada. */
    short: boolean;
}
/**
 * O valor (de `n` caracteres) cabe no trecho de comprimento `length` m no `zoom` dado, com a fonte de `textMm` mm de papel
 * na escala 1:`scale`? Antes da fonte bater no piso de 1 px a razão texto/trecho cai com o zoom; depois dela é constante.
 * Devolve também o zoom em que o valor passa a caber (`Infinity` se nunca couber), que é o limiar da decisão.
 */
export declare function valorCabeNoTrecho(text: string, length: number, textMm: number, scale: number, zoom: number): {
    cabe: boolean;
    limiar: number;
};
/**
 * Rótulo do valor de uma cota. Se o texto cabe no trecho (comprimento em tela `g.length × zoom`), sai centrado acima da
 * linha, como antes. Se não cabe, sai afastado da linha, com uma linha de chamada curta do meio da cota até o texto.
 * `lane` é a ordem entre os trechos curtos do nível (alterna as alturas). O zoom só entra nessa decisão e vem da vista `v`
 * (px por metro), que registra o limiar consultado: a geometria vale para todo o intervalo entre dois limiares. Sem `v`
 * (testes de unidade, sem quadro), o valor é tratado como cabendo. O corpo da fonte sai em mm de papel (`noteLabel`).
 */
export declare function dimensionLabelOps(g: DimensionGeometry, offset: number, text: string, textMm: number, scale: number, mPerMm: number, lane: number, color: string, esp: Espessura, v?: Viewport): DimensionLabelOps;
