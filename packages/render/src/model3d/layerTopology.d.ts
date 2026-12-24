import type { LayerBand } from '@hestia/engine';
import type { SolidBatch } from './solids.ts';
/**
 * Solda os vértices de planta da camada que estão a menos de `WELD_EPS` uns dos outros (faixas de cotas diferentes
 * recortam o mesmo arco em pontos a 0,1 mm, e a tampa e a face lateral usariam pontos diferentes). O primeiro vértice
 * de cada grupo é o representante; anéis que perdem vértices repetidos saem limpos pela união depois.
 */
export declare function weldBands(bands: LayerBand[], eps?: number): LayerBand[];
/**
 * Divide as arestas dos triângulos da camada nos vértices da própria camada que caem sobre elas (T-junctions). Uma
 * aresta longa de um triângulo pode passar por um vértice de outra face (ou de um canto de vão na mesma cota), e a
 * face vizinha usa os pedaços: sem isso a malha tem arestas sem par. O vértice novo leva a normal da face que o
 * recebe, então o sombreamento continua chapado. Vértices são achados por grade espacial (arcos têm milhares).
 */
export declare function splitTJunctions(b: SolidBatch, firstTri: number, firstVert: number): void;
