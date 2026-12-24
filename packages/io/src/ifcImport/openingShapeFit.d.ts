/**
 * Reconhece a forma de um vão a partir do contorno 2D do seu perfil IFC (x = largura ao longo da parede, y = altura).
 * Candidatas: retângulo, círculo/elipse, arco pleno, arco abatido, ogival, empena, trapézio e ferradura (a flecha é procurada numa grade e
 * refinada; o trapézio sai das larguras da base e do topo; a ferradura, da largura da base). A forma com menor desvio de Hausdorff (vértices contra segmentos, nos
 * dois sentidos) vence.
 *
 * - desvio <= `FORMA_EXATA_TOL`: forma exata, sem aviso;
 * - desvio <= `FORMA_PROXIMA_TOL`: forma livre, aproximada pela mais próxima (quem chama avisa o desvio);
 * - acima disso: polígono livre (`polygon`, exato e sem aviso) se o contorno é um polígono simples e válido (docs/estudo-esquadrias/32);
 *   senão `null`, e o vão segue como caixa envolvente (contorno com auto-interseção, por exemplo).
 *
 * [I] A orientação do perfil (y para cima, base em y mínimo) é a mesma suposição de `outlineIsNotRect`; perfil de cabeça
 * para baixo não é reconhecido e cai na caixa envolvente.
 */
import { type OpeningShape } from '@hestia/model';
import type { Pt2 } from './ifc.ts';
/** Desvio (m) abaixo do qual a forma é considerada exata. Cordas de 1 mm nos dois lados, com folga. */
export declare const FORMA_EXATA_TOL = 0.004;
/** Desvio (m) acima do qual o contorno não é aproximado por nenhuma forma do modelo. */
export declare const FORMA_PROXIMA_TOL = 0.05;
export interface ShapeFit {
    shape: OpeningShape;
    /** Desvio máximo (m) entre o contorno e a forma escolhida. */
    dev: number;
    exact: boolean;
}
/**
 * Forma do vão que melhor descreve o contorno do perfil, ou `null` se nenhuma forma do modelo chega perto (desvio acima de
 * `FORMA_PROXIMA_TOL`) ou o contorno é degenerado. `shape.kind === 'rect'` quer dizer que o contorno é um retângulo.
 */
export declare function fitOpeningShape(loop: readonly Pt2[]): ShapeFit | null;
/** Rótulo em português de uma forma, para o aviso de aproximação. */
export declare function nomeDaForma(shape: OpeningShape): string;
