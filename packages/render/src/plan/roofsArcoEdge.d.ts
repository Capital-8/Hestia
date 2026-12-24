import type { Ring, Vec2 } from '@hestia/geom';
import { type Element, type Roof } from '@hestia/model';
/**
 * Pontos de alça do contorno do telhado: os cantos lógicos (`boundary`) e o meio de cada aresta em arco. O meio de reta
 * não entra (a alça de inserir vértice é do modo de edição, não da seleção).
 */
export declare function pontosDeAlca(roof: Roof): Vec2[];
/**
 * Quais vértices do anel da seleção (união das águas, com os arcos subdivididos pelo motor) levam alça: com arcos, os
 * cantos lógicos e o meio de cada arco (o motor sempre o deixa como vértice); sem arcos, o critério antigo
 * (`padrao`, que o chamador passa: `cantosLogicos` de roofs.ts). Aceita qualquer elemento (ausente ou outro tipo: critério antigo).
 */
export declare function gripsDoTelhado(el: Element | undefined, padrao: (ring: Ring) => boolean[]): (ring: Ring) => boolean[];
/**
 * Pegada (sem balanço) do telhado como polilinha fina, com o arco real (erro de corda de 2 mm), para o traço
 * tracejado da pegada. Null sem pegada gravada. Sem arcos devolve a própria pegada.
 */
export declare function pegadaDoTelhado(roof: Roof): Vec2[] | null;
