import { type MultiPolygon, type Polygon, type Ring, type Vec2 } from '@hestia/geom';
import { type JunctionLevel, type ResolvedCeiling, type ResolvedFloor, type ResolvedLevel, type ResolvedSlab, type ResolvedWall } from '@hestia/engine';
import { type GraphicsCategory, type Id, type Project } from '@hestia/model';
import { type VazioComponenteParede } from './vaziosComponentes3d.ts';
/**
 * Faixa de `indices` de um lote que pertence a um elemento: `indices[start .. start + count)`, sempre múltiplo de 3
 * (triângulos inteiros). Um elemento pode ter várias faixas no mesmo lote (uma por camada ou por peça).
 */
export interface ElementRange {
    id: Id;
    start: number;
    count: number;
}
/** Malha base local (posições por vértice, com índices opcionais) e cache das arestas por ângulo, compartilhados pelas instâncias de um tipo. */
export interface BaseDeArestasLote {
    posicoes: ArrayLike<number>;
    /** Sem índices, cada três vértices seguidos formam um triângulo (posições já expandidas por triângulo). */
    indices?: ArrayLike<number> | null;
    /** Normais por vértice (mesma ordem das posições): com elas, superfície curva sombreada lisa não gera aresta entre as facetas. */
    normais?: ArrayLike<number>;
    cache: Map<number, number[]>;
}
/** Uma instância de `BaseDeArestasLote` no mundo pela sua matriz 4×4 coluna-maior: as arestas saem da base, sem recalcular por instância. */
export interface ArestasBaseLote {
    base: BaseDeArestasLote;
    matriz: ArrayLike<number>;
}
/** Malha de um material: vértices próprios por face (sombreamento chapado, arestas nítidas). */
export interface SolidBatch {
    materialId: Id;
    /** Categoria gráfica da peça (visibilidade, transparência e meio-tom da vista 3D, decisão 0015 §2.4). */
    category: GraphicsCategory;
    positions: number[];
    normals: number[];
    indices: number[];
    /** Coordenadas de textura (u,v por vértice; 0.2.9), quando a geometria tem UV de caixa. */
    uvs?: number[];
    /** Elemento de cada faixa de `indices` (picking e realce na vista 3D, decisão 0016). */
    ids: ElementRange[];
    /** Peças do mesmo `group` formam uma peça física: as arestas internas do grupo não são desenhadas. */
    group?: string;
    /** Arestas da malha base local por tipo (opcional): `arestasDosLotes` só aplica a matriz, sem recomputar arestas por instância. */
    arestasBase?: ArestasBaseLote[];
}
/**
 * Lote só para leitura (consumidores: GPU, arestas, fantasma, picking). `SolidBatch` é atribuível a ele. Aceita arrays
 * tipados e, sem `normals`, o lote é de sombreamento chapado por derivadas no shader (`flatShading`): malha indexada
 * soldada, sem normais por vértice (objetos genéricos importados, `buildGenericSolids`).
 */
export interface LoteSolido {
    materialId: Id;
    category: GraphicsCategory;
    positions: ArrayLike<number>;
    normals?: ArrayLike<number>;
    indices: ArrayLike<number>;
    uvs?: ArrayLike<number>;
    ids: ElementRange[];
    group?: string;
    /** Arestas da malha base local por tipo (opcional): `arestasDosLotes` só aplica a matriz. */
    arestasBase?: readonly ArestasBaseLote[];
}
/** Registra as faixas de `indices` que `fn` acrescenta ao lote `b` como pertencentes ao elemento `id`. */
export declare function ofElement(b: SolidBatch, id: Id, fn: () => void): void;
export declare function oriented(r: Ring, ccw: boolean): Ring;
export declare function push(b: SolidBatch, v: number[], n: [number, number, number], tris: number[]): void;
/**
 * Extrusão vertical de um polígono com furos entre z0 e z1. Com `topAt`/`bottomAt` (cota por ponto, planos
 * inclinados), o topo e a base seguem essas funções em vez de z1 e z0; a espessura vertical é a mesma em todo lugar.
 */
export declare function extrudePolygon(b: SolidBatch, poly: Polygon, z0: number, z1: number, topAt?: (x: number, y: number) => number, bottomAt?: (x: number, y: number) => number): void;
/**
 * Parede vertical entre p e q, com cota de fundo (bp, bq) e de topo (tp, tq) em cada extremo. O anel deve andar no
 * sentido anti-horário: a normal aponta para fora, à direita de p→q.
 */
export declare function pushWall(b: SolidBatch, p: Vec2, q: Vec2, bp: number, bq: number, tp: number, tq: number): void;
/** Topo e base de uma extrusão (sem as paredes): a triangulação do polígono com furos, na cota de cada ponto. */
export declare function extrudeCaps(b: SolidBatch, poly: Polygon, z0: number, z1: number, topAt?: (x: number, y: number) => number, bottomAt?: (x: number, y: number) => number): void;
/** Triângulos com a normal voltada para `n` (a ordem dos vértices é corrigida pelo produto vetorial). */
export declare function emitFace(b: SolidBatch, poly: MultiPolygon, to3: (u: number, v: number) => [number, number, number], n: [number, number, number]): void;
export interface LevelSolids {
    batches: SolidBatch[];
}
/**
 * Lote do material `m` E da categoria `cat` dentro do mapa, criado na primeira vez. A categoria entra na chave: um mesmo
 * material pode ter peças de categorias diferentes (pilar/viga/sapata de concreto, componentes de disciplinas distintas)
 * e cada categoria precisa do seu lote para a visibilidade da vista atingir só ela.
 */
export declare function batchOf(byMat: Map<Id, SolidBatch>, m: Id, cat: GraphicsCategory): SolidBatch;
export declare function wallLayerRenderMaterialId(p: Project | undefined, rw: ResolvedWall, l: ResolvedWall['layers'][number]): Id;
/** Sólido da camada (do cache, ou extrudado agora e guardado). Quem chama copia os dados; o cache não é alterado. */
export declare function wallLayerSolid(rw: ResolvedWall, l: ResolvedWall['layers'][number], jl?: JunctionLevel, p?: Project, vazios?: readonly VazioComponenteParede[]): SolidBatch;
/** Cunhas de transição (etapa R) do nível, nos lotes do material da camada principal da parede dona. */
export declare const appendCunhas: (byMat: Map<Id, SolidBatch>, r: ResolvedLevel, jl?: JunctionLevel) => void;
/** Acrescenta o sólido local `f` ao lote `b`, deslocando vértices, índices e faixas (cópia: `f` fica intacto). */
export declare function appendSolid(b: SolidBatch, f: SolidBatch): void;
/**
 * Nível só com as paredes aceitas pelo predicado. É o filtro de visibilidade (Hide in View) antes dos sólidos e das
 * aberturas: a parede oculta não gera malha, caixa, aresta nem picking. Sem nada removido, devolve o mesmo nível.
 */
export declare function filtrarParedesDoNivel(lv: ResolvedLevel, manter: (id: Id) => boolean): ResolvedLevel;
/**
 * Sólidos de todas as camadas das paredes do nível, por material. Cada camada sai de `wallLayerSolid` (cache por
 * conteúdo): ao anexar uma parede ao telhado, só as camadas dela são extrudadas de novo (decisão 0016, desempenho).
 */
export declare function buildLevelSolids(r: ResolvedLevel, jl?: JunctionLevel, p?: Project): LevelSolids;
/** Contadores do cache de camadas de parede (acertos e erros desde o início ou o último `clearWallLayerCache`). */
export declare function wallLayerCacheStats(): {
    hits: number;
    misses: number;
    size: number;
    estimatedBytes: number;
    maxBytes: number;
};
/** Esvazia o cache de camadas de parede e zera os contadores (testes e troca de projeto). */
export declare function clearWallLayerCache(): void;
/**
 * Sólidos dos pisos: uma extrusão por camada entre as cotas absolutas (furos incluídos), agrupada por material. Com a
 * junção resolvida (`jl`, decisão 0023 §3, P7b), cada camada é extrudada só nas partes em que ela existe: sem faces
 * coincidentes sobrepostas (z-fighting) e com o volume que os quantitativos líquidos reportam.
 */
export declare function buildFloorSolids(floors: ResolvedFloor[], jl?: JunctionLevel, p?: Project): SolidBatch[];
/**
 * Sólidos dos forros (decisão 0021): uma extrusão por camada entre as cotas absolutas, com a categoria própria do forro
 * (`ceiling`; visibilidade e transparência da vista 3D). Forro é elemento de `elements`, então a seleção no 3D o encontra
 * pelo id, e ocultar `floor` não o leva junto (adendo 2 do ADR 0060).
 */
export declare function buildCeilingSolids(ceilings: ResolvedCeiling[]): SolidBatch[];
/**
 * Sólidos das lajes (D2): uma extrusão por camada, por material, com furos. Com inclinação, topo e base da camada
 * seguem o mesmo plano (a subida de `slabRiseAt`), então a espessura vertical fica constante.
 */
export declare function buildSlabSolids(slabs: ResolvedSlab[], jl?: JunctionLevel, p?: Project): SolidBatch[];
export { buildRoofSolids } from './roofSolids3d.ts';
