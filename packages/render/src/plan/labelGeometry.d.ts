import type { Vec2 } from '@hestia/geom';
import type { PapelRotulo } from './types.ts';
/** Retângulo alinhado aos eixos em coordenadas do modelo (m) ou do papel (mm). */
export interface RetanguloRotulo {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
/** Caixa de uma linha do rótulo em mm de papel: largura, altura e deslocamento vertical no referencial sem giro. */
export interface LinhaCaixaRotulo {
    larguraMm: number;
    alturaMm: number;
    /** Deslocamento em y do modelo/papel (para cima) a partir do ponto comum do rótulo, sem o giro. */
    dyMm: number;
}
/**
 * Desvio de uma linha que fica acima (`uy = -1`) ou abaixo (`uy = +1`) do ponto do rótulo, girado junto com o grupo.
 * `rotation` é o ângulo do rótulo em graus, anti-horário no modelo (y para cima); `desvio` usa x para a direita e y para
 * baixo, como o `resolverRotulo`/folha o leem. Sem giro o formato antigo é preservado (`{mm, uy}` sem `ux`).
 */
export declare function desvioVerticalGirado(mm: number, uy: -1 | 1, rotation: number): NonNullable<PapelRotulo['desvio']>;
/** Gira um ponto em coordenadas do modelo/papel (y para cima) em torno da origem, no sentido anti-horário. */
export declare function girarPontoModelo(x: number, y: number, rotation: number): Vec2;
/**
 * Caixa inteira de todas as linhas do rótulo em mm de papel, em relação ao ponto comum de âncora: cada linha é ancorada à
 * esquerda e centrada na vertical no seu deslocamento; o grupo inteiro gira em torno do ponto comum. É a mesma geometria
 * que a tela, a captura e a folha desenham.
 */
export declare function caixaDasLinhasDoRotulo(linhas: readonly LinhaCaixaRotulo[], rotation: number): RetanguloRotulo;
/** Caixa das linhas já em metros do modelo, ancorada no ponto `at`. */
export declare function caixaDasLinhasDoRotuloEmModelo(at: Vec2, linhas: readonly LinhaCaixaRotulo[], rotation: number, mPerMm: number): RetanguloRotulo;
/** Ponto dentro da caixa alinhada aos eixos com folga opcional (m). */
export declare function pontoNaCaixaDoRotulo(caixa: RetanguloRotulo, p: Vec2, folga?: number): boolean;
/**
 * Ponto dentro de um retângulo centrado em `centro`, com largura/altura antes do giro, girado por `rotation` (graus,
 * anti-horário no modelo). Usado pela seleção das etiquetas de área, cuja caixa é centrada no ponto.
 */
export declare function pontoNaCaixaGirada(centro: Vec2, largura: number, altura: number, rotation: number, p: Vec2, folga?: number): boolean;
/** Retângulo (polígono) centrado em `at`, com largura/altura girado por `rotation` — contorno tracejado do fantasma. */
export declare function retanguloGirado(centro: Vec2, largura: number, altura: number, rotation: number): Vec2[];
