import type { Generic, Id, Project } from '@hestia/model';
import { type Body } from './geometry.ts';
import type { Pt2 } from './ifc.ts';
import type { IfcFile } from './ifc.ts';
import type { StepEntity } from './step.ts';
/** Contexto mínimo para montar um genérico (sem depender do `Ctx` do mapeamento). */
export interface GenericSource {
    f: IfcFile;
    p: Project;
    typeOf: Map<number, StepEntity>;
}
/** Cota mais baixa do corpo, usada para escolher o nível do objeto. */
export declare function minZOf(body: Body): number;
/**
 * Solda os vértices idênticos (chave: coordenadas arredondadas à célula de soldagem) e monta os índices. Triângulos
 * degenerados (dois vértices soldados iguais) saem da lista. Os vértices de triângulos descartados continuam em
 * `positions`, para o contorno em planta não mudar.
 */
export declare function weldTris(tris: number[]): {
    positions: Float32Array;
    indices: Uint32Array;
};
/** Contorno em planta (hull convexo) a partir dos vértices soldados, achatados em x, y, z. */
export declare function outlineOf(positions: ArrayLike<number>): Pt2[];
/**
 * Elemento genérico a partir do corpo de um produto que não virou nativo. Preserva a classe IFC de origem, a malha
 * triangular (com a cor e as propriedades), e devolve `null` quando não há triângulo para desenhar.
 */
export declare function makeGeneric(src: GenericSource, e: StepEntity, body: Body, levelId: Id): Omit<Generic, 'order'> | null;
