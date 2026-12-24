import * as THREE from 'three';
import type { GraphicsCategory, Id, Project } from '@hestia/model';
import type { LoteSolido, SolidBatch } from './solids.ts';
/**
 * Juntada dos lotes de um nível em malhas (desempenho 3D): cada grupo de categoria e material vira uma malha só, em vez de
 * uma por lote. A cena paga uma chamada de desenho por malha, então juntar reduz o trabalho da GPU e da CPU. As faixas de
 * elemento (`ids`, decisão 0016) são deslocadas pelo que já foi juntado: o picking e o realce continuam achando o elemento
 * pelo triângulo, sem mudar `pick3d.ts`.
 */
/** Chave do grupo: a categoria (visibilidade e substituição, decisão 0015) e o material. */
export declare function chaveDoLote(b: LoteSolido): string;
/** Agrupa os lotes com triângulos pela chave, na ordem da primeira aparição. */
export declare function agruparLotes<T extends LoteSolido>(lotes: readonly T[]): Map<string, T[]>;
/**
 * Um lote só com os lotes dados (mesma categoria e material). Os índices de vértice saem deslocados pelos vértices já
 * juntados, e as faixas de elemento pelos índices já juntados (as faixas contam índices, não triângulos).
 */
export declare function juntarLote(fontes: readonly SolidBatch[]): SolidBatch;
export declare function juntarLote(fontes: readonly LoteSolido[]): LoteSolido;
/** Os lotes juntados por chave: um lote por grupo (ver `agruparLotes`). Lotes vazios saem. */
export declare function juntarLotes(lotes: readonly SolidBatch[]): SolidBatch[];
export declare function juntarLotes(lotes: readonly LoteSolido[]): LoteSolido[];
/** Geometria de um lote (posições, normais e índices), pronta para a malha sem cópia desnecessária de TypedArrays. */
export declare function geometriaDoLote(b: LoteSolido): THREE.BufferGeometry;
/**
 * Orçamento de arestas dos objetos genéricos (malhas importadas, ex.: IFC): acima deste total de triângulos genéricos numa chamada,
 * os genéricos ficam SEM arestas por ângulo (sombreamento chapado continua). Modelos importados de dezenas de milhões de triângulos
 * gastavam segundos na thread principal só nas arestas; paredes, lajes, escadas e demais categorias não são afetadas, e modelos
 * abaixo do limite saem idênticos.
 */
export declare const ORCAMENTO_TRIANGULOS_GENERICOS = 1500000;
/** Triângulos dos lotes da categoria genérico. */
export declare function trianguloDosGenericos(lotes: readonly LoteSolido[]): number;
/**
 * Decide o orçamento de arestas dos genéricos do PROJETO (não de um nível): `true` quando a soma dos triângulos dos genéricos
 * de todos os níveis passa de `ORCAMENTO_TRIANGULOS_GENERICOS`. Nesse caso nenhum lote genérico ganha arestas por ângulo, em
 * nenhum nível. Custa O(n) só na primeira vez para cada `elements`; as chamadas seguintes com a mesma referência são O(1).
 */
export declare function genericosAcimaDoOrcamento(elements: Project['elements']): boolean;
/**
 * Ângulo mínimo entre duas faces para o telhado desenhar a aresta (graus). Bem abaixo do das outras peças: em um telhado de
 * inclinação baixa, o espigão e o rincão (águas furtadas) formam entre as águas um ângulo MENOR que o da cumeeira (que soma
 * o dobro da inclinação): a 30% o espigão de um telhado retangular dá 23°, e a 10% dá 14°, e com o limite de 28° das outras
 * peças ele sumia, deixando só o sombreado da junção. A discretização de um telhado em arco dá facetas de até 7,5°
 * (`ROOF_ARC_STEP_DEG`), então 8° não desenha linhas nas curvas.
 */
export declare const ANGULO_ARESTA_TELHADO = 8;
/**
 * Arestas dos lotes dados, numa geometria só. Cada lote gera as arestas da sua própria geometria (com o mesmo ângulo de
 * antes), para que as juntas entre peças continuem desenhadas. Sem triângulos, devolve null.
 *
 * `semGenericos` (opcional): quando definido, manda — `true` pula todos os lotes genéricos, `false` os mantém (a cena passa
 * a decisão do PROJETO, `genericosAcimaDoOrcamento`). Quando omitido, a decisão é por chamada, pelo total de `lotes` (o
 * comportamento de antes, para quem chama com um conjunto só).
 */
/** Contador de diagnóstico (testes): quantas vezes as arestas de uma malha base foram calculadas de fato. */
export declare const estatisticasArestasBase: {
    calculos: number;
};
export declare function arestasDosLotes(lotes: readonly LoteSolido[], angulo: number, semGenericos?: boolean): THREE.BufferGeometry | null;
/** Lote de `loteDeGeometria`: buffers tipados nas posições/normais e índices em array comum (compatível com `setIndex`). */
export interface LoteDeGeometria extends LoteSolido {
    positions: Float32Array;
    normals: Float32Array;
    indices: number[];
}
/**
 * Lote de uma geometria indexada já no mundo do nível (ex.: a caixa de uma esquadria fixa, com a transformação do vão
 * aplicada), com uma faixa que cobre a geometria inteira para o elemento `id`. Usa buffers tipados nas posições e normais.
 */
export declare function loteDeGeometria(g: THREE.BufferGeometry, materialId: Id, category: GraphicsCategory, id: Id): LoteDeGeometria;
