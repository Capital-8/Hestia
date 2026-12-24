import * as THREE from 'three';
import type { Id } from '@hestia/model';
/** Cor e opacidades de um realce: `fill` no preenchimento, `edges` nas arestas. */
export interface HighlightStyle {
    color: THREE.ColorRepresentation;
    fill: number;
    edges: number;
}
/**
 * Sobreposição dos elementos `ids`: os triângulos das faixas (`userData.ranges`) das malhas de `model`, desenhados com
 * preenchimento translúcido e arestas. Não altera a malha do modelo: a sobreposição é um objeto à parte.
 *
 * **Sem cópia de triângulos.** A sobreposição reusa o `position` e o `index` da geometria de origem (mesma instância de
 * `BufferAttribute`, portanto o mesmo buffer na GPU) e recorta por `drawRange` (preenchimento) e por uma *view* do índice
 * (arestas). O que se paga por hover/seleção é só a montagem dos objetos; as arestas de cada elemento ficam em cache por
 * versão da geometria (`geometry.userData.versao`, o mesmo contador do R1).
 *
 * Sem triângulos para os ids (elemento oculto ou fora do modelo), devolve um objeto vazio. Com `preenchimento: false` só as
 * arestas são montadas (o preenchimento da cena é feito por GPU, ver `realceGpu3d.ts`).
 */
export declare function highlightOf(model: THREE.Object3D, ids: readonly Id[], style: HighlightStyle, opcoes?: {
    preenchimento?: boolean;
}): THREE.Object3D;
/** Libera os recursos de uma sobreposição (o chamador a tira da cena antes). Geometrias e materiais compartilhados do
 * modelo ou do cache do realce não são liberados: eles pertencem a outro dono e continuam válidos. */
export declare function disposeHighlight(obj: THREE.Object3D): void;
/** Esvazia o cache de materiais do realce (troca de tema/teste; o app não precisa chamar). As arestas seguem a versão da
 * geometria de origem e saem sozinhas quando ela é liberada. */
export declare function limparCacheDoRealce(): void;
/** Bytes de arestas guardados no cache do realce (diagnóstico e teste). */
export declare function bytesDoCacheDoRealce(): number;
