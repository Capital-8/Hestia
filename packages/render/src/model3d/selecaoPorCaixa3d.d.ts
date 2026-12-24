import * as THREE from 'three';
import type { Id } from '@hestia/model';
import type { ElementRange } from './solids.ts';
/**
 * Seleção por caixa na vista 3D (arrasto com Selecionar e Ctrl+A). Função pura: lê a cena e a câmera, não muda nada.
 *
 * Cada elemento tem a caixa 3D no mundo: a caixa local de cada malha (num `Float32Array`, em cache por versão da geometria)
 * levada ao mundo pela matriz da malha e unida entre as malhas do elemento. Os 8 cantos da caixa vão para NDC com a câmera,
 * tudo em arrays tipados, sem alocar objeto por elemento; o elemento entra se a caixa projetada está TODA dentro do
 * retângulo (janela, arrasto da esquerda para a direita) ou se INTERSECTA o retângulo (cruzamento, da direita para a esquerda).
 *
 * Limites deliberados: a caixa projetada é o retângulo envolvente dos cantos (não a silhueta exata); um elemento que
 * cruza o plano próximo da câmera (alguns cantos atrás dela) não tem projeção confiável, então entra no cruzamento e
 * fica de fora da janela; um elemento com todos os cantos atrás da câmera fica de fora.
 */
/** Janela (dentro do retângulo) ou cruzamento (toca o retângulo), como na planta e no corte. */
export type ModoSelecaoPorCaixa3d = 'janela' | 'cruzamento';
/** Retângulo em coordenadas normalizadas do dispositivo (−1..1), com `x0`/`y0` nas pontas do arrasto. */
export interface RetanguloNdc {
    x0: number;
    y0: number;
    x1: number;
    y1: number;
}
/** Caixas locais dos elementos de uma malha: `ids[i]` tem a caixa `caixas[6i .. 6i+5]` = minx, miny, minz, maxx, maxy, maxz. */
export interface CaixasDaMalha {
    ids: Id[];
    caixas: Float32Array;
}
/**
 * Caixa local de cada elemento a partir das faixas: a união dos vértices de todos os intervalos do índice do elemento.
 * Pura (sem three.js). Elemento sem vértices fica com min > max (vazia). `posicao` é o array de posições (`passo` números
 * por vértice, a partir de `deslocamento`).
 */
export declare function caixasPorElemento(faixas: readonly ElementRange[], indice: ArrayLike<number>, posicao: ArrayLike<number>, passo?: number, deslocamento?: number): CaixasDaMalha;
/**
 * Índices (em ordem) das caixas do mundo (`mundo`, 6 números por caixa) cuja projeção com `pv` (projeção × vista, 16 números
 * coluna a coluna) passa no retângulo `r` (já normalizado), conforme o modo. Pura e sem alocação por caixa.
 */
export declare function indicesNaCaixaDaTela(mundo: ArrayLike<number>, quantidade: number, pv: ArrayLike<number>, r: RetanguloNdc, modo: ModoSelecaoPorCaixa3d): number[];
/**
 * Ids dos elementos da cena cuja caixa projetada passa no retângulo, conforme o modo. Só entram elementos visíveis:
 * a malha e os ancestrais têm de estar `visible`, exceto as malhas de picking das caixas instanciadas (`userData.caixasPick`),
 * que ficam invisíveis de propósito e valem como visíveis quando o grupo do nível está visível. Malhas sem `userData.ranges`
 * são ignoradas. Ordem: a da primeira aparição na cena.
 */
export declare function idsNaCaixaDaTela(scene: THREE.Object3D, camera: THREE.Camera, retanguloNdc: RetanguloNdc, modo: ModoSelecaoPorCaixa3d): Id[];
