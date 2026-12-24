import * as THREE from 'three';
import type { Id } from '@hestia/model';
import type { ElementRange } from './solids.ts';
/**
 * Índice de elementos da cena 3D no nível do **intervalo do índice** (não do triângulo): é o que o realce, a caixa da
 * seleção e o ID buffer precisam para achar um elemento sem varrer todas as faixas nem copiar triângulos.
 *
 * O índice propriamente dito é derivado da lista `userData.ranges` de cada malha e fica em cache em `WeakMap`: quando a
 * cena troca a lista (edição, remontagem de nível), a entrada antiga sai com ela. As medidas por intervalo (caixa) seguem
 * `geometry.userData.versao`, o mesmo contador de versão que o R1 usa para invalidar o BVH do picking.
 */
/** Intervalo contíguo do índice — uma chamada de desenho. */
export interface Intervalo {
    start: number;
    count: number;
}
/** Faixas da malha agrupadas por id (uma vez por lista de faixas). */
export declare function mapaDaMalha(faixas: ElementRange[]): Map<Id, ElementRange[]>;
/**
 * Faixas dos ids pedidos dentro de uma malha. Varre a lista menor: os ids pedidos (com o índice por id) quando são
 * poucos — o caso do hover — ou as faixas da malha quando a seleção é grande. Nunca varre o projeto inteiro por id.
 */
export declare function faixasDosIds(faixas: ElementRange[], queridos: ReadonlySet<Id>): ElementRange[];
/** Faixas ordenadas e fundidas em intervalos contíguos: as paredes seguidas de um lote global viram um intervalo só. */
export declare function intervalosDeDesenho(faixas: readonly ElementRange[]): Intervalo[];
/**
 * Caixa do intervalo do índice no espaço **local** da malha, em cache por versão da geometria. Só as posições dos
 * vértices do intervalo entram: o resultado é o mesmo de varrer os triângulos do elemento, sem repetir a varredura a cada
 * clique. A caixa devolvida é **do cache**: quem chama não pode alterá-la (use `union`/`clone`).
 */
export declare function caixaDoIntervalo(geo: THREE.BufferGeometry, index: THREE.BufferAttribute, start: number, count: number): THREE.Box3;
/**
 * Caixa do intervalo no mundo. Com a matriz identidade (o caso dos lotes globais e das malhas de picking, que já têm as
 * posições no mundo) a caixa local é exata; com transformação, os 8 cantos dela são levados ao mundo — o mesmo caminho do
 * `Box3.expandByObject`, sem varrer vértice a vértice. `null` quando o intervalo não tem vértices.
 */
export declare function caixaDoIntervaloNoMundo(geo: THREE.BufferGeometry, index: THREE.BufferAttribute, start: number, count: number, matriz: THREE.Matrix4): THREE.Box3 | null;
