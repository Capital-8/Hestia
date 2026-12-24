import type { ImportedMeshDef } from './types.ts';
/**
 * Para cada triangulo de `indices[start .. start+count)`: `true` se ele aparece como a superficie mais proxima, de costas
 * para a camera, em alguma das direcoes de observacao (precisa dos dois lados). Triangulos de area zero devolvem `false`.
 */
export declare function trianglesNeedingBothSides(positions: Float32Array, indices: Uint32Array, start: number, count: number): boolean[];
/**
 * Preenche `doubleSided` dos grupos que ainda nao dizem (`undefined`), dividindo cada um em um grupo de um lado so (o que
 * nunca aparece de costas) e um de dois lados (o que aparece). Troca a ordem dos triangulos dentro do grupo (nao muda a
 * imagem). Devolve quantos triangulos ficaram em grupos de dois lados.
 */
export declare function markDoubleSided(def: ImportedMeshDef): number;
