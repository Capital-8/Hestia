import * as THREE from 'three';
import type { Id } from '@hestia/model';
/**
 * Caixa delimitadora (mundo) dos elementos dados dentro do modelo: as faixas dos elementos nas malhas (decisão 0016) e as
 * aberturas com `userData.elementId`. Devolve null se a seleção é vazia ou não tem geometria no modelo.
 *
 * A caixa de cada intervalo do índice fica em cache por versão da geometria (`indiceDeElementos3d.ts`): a seleção de um
 * pavimento inteiro deixa de varrer os triângulos do pavimento em cada clique.
 */
export declare function caixaDaSelecao(model: THREE.Object3D, ids: readonly Id[]): THREE.Box3 | null;
