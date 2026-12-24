import { type MalhaCortinaProjeto, type PrototipoCortina } from '@hestia/engine';
import type { Id } from '@hestia/model';
/**
 * Parede cortina no 3D (decisão 0056, fase 1): a malha vem do kernel (`cortina_malha`) como PROTÓTIPOS (um por tipo de montante e de painel, comprimento
 * unitário) mais as MATRIZES das instâncias. Aqui ficam as contas puras que o `ModelScene` usa para montar um `InstancedMesh` por (protótipo, material,
 * transparência) e nível: agrupar as instâncias, converter a matriz 3 x 4 do Rust para a coluna-maior do three, as normais por face do protótipo, as arestas
 * e a caixa de cada cortina (a peça de picking é a caixa: o raio acha a cortina inteira, e o realce usa o mesmo contorno).
 *
 * O vidro (`transparente`) fica num lote separado, desenhado depois dos opacos e sem escrita de profundidade (ver `scene3d.ts`).
 */
/** Instâncias de um mesmo protótipo e material, de uma ou mais cortinas do mesmo nível. */
export interface LoteCortina3d {
    proto: number;
    papel: number;
    materialId: Id | null;
    transparente: boolean;
    /** Vértices e índices do protótipo, normais por vértice (cada vértice é de uma face só). */
    vertices: Float32Array;
    normais: Float32Array;
    indices: Uint32Array;
    /** 16 números por instância, coluna-maior (`THREE.Matrix4.elements`). */
    matrizes: Float32Array;
    /** Cortina dona de cada instância (mesma ordem das matrizes). */
    donos: Id[];
    n: number;
}
/** Matriz 3 x 4 linha-maior do Rust (`[r0 r1 r2 t]` por linha) -> 4 x 4 coluna-maior, escrita em `saida` a partir de `desde`. */
export declare function matriz16(m12: ArrayLike<number>, de: number, saida: Float32Array, desde: number): void;
/** Malha de peça avulsa no 3D: triângulo a triângulo (sem vértice compartilhado), em coordenadas do mundo, com a normal de cada face. */
export interface LoteAvulsoCortina3d {
    cortina: Id;
    papel: number;
    materialId: Id | null;
    transparente: boolean;
    vertices: Float32Array;
    normais: Float32Array;
    indices: Uint32Array;
}
/** Normal de cada vértice = normal do triângulo a que pertence (o Rust dá vértices próprios por face: sombreamento chapado). */
export declare function normaisDoProto(p: PrototipoCortina): Float32Array;
/** Normal de cada vértice de uma malha = normal do triângulo a que o vértice pertence. Vértice compartilhado por faces toma a da última (use soup). */
export declare function normaisDaMalha(v: ArrayLike<number>, indices: ArrayLike<number>): Float32Array;
/**
 * Peças avulsas (`grupos` do kernel) das cortinas visíveis, uma malha por grupo. Os triângulos são copiados para soup (cada face com os próprios
 * vértices), de modo que a normal sai chapada mesmo onde o Rust compartilha vértices entre as tampas. Opacas primeiro, vidro depois.
 * A folha simples da esquadria (papéis 3 e 4) NÃO entra: a esquadria da célula é desenhada pela `Opening` virtual (`cortinaEsquadrias.ts`), com o mesmo
 * código das esquadrias comuns. Os quantitativos dela (papéis 30 a 32 de `quant_cortina`) continuam valendo.
 */
export declare function avulsosDaCortina(malha: MalhaCortinaProjeto, visivel?: (wallId: Id) => boolean): LoteAvulsoCortina3d[];
/**
 * Instâncias da malha, filtradas pelas cortinas visíveis (`visivel`), juntadas por (protótipo, material, transparência): um lote = um desenho.
 * Opacos primeiro, vidros depois (a ordem do array já é a de desenho); dentro de cada grupo, por protótipo.
 */
export declare function lotesDaCortina(malha: MalhaCortinaProjeto, visivel?: (wallId: Id) => boolean): LoteCortina3d[];
/** Caixa (mundo) de cada cortina: de todos os vértices de todas as suas instâncias e peças avulsas (o montante de canto entra no picking). */
export declare function caixasDasCortinas(lotes: readonly LoteCortina3d[], avulsos?: readonly LoteAvulsoCortina3d[]): Map<Id, {
    min: [number, number, number];
    max: [number, number, number];
}>;
/** Caixa (mundo) com os cantos mínimo e máximo. */
export interface CaixaCortina {
    min: [number, number, number];
    max: [number, number, number];
}
/** Retângulo de célula ou de vão no plano da parede: `s` ao longo da parede a partir de `a`, `z` a partir da base (metros). */
export interface RetanguloCortina {
    s0: number;
    s1: number;
    z0: number;
    z1: number;
}
/** Geometria da parede para levar um retângulo ao mundo: eixo a→b, comprimento, base e profundidade do sistema. */
export interface ParedeCortinaPick {
    a: {
        x: number;
        y: number;
    };
    b: {
        x: number;
        y: number;
    };
    L: number;
    zBase: number;
    profundidade: number;
}
/**
 * Partes de `r` que sobram fora de `v`: até quatro retângulos (à esquerda, à direita, acima e abaixo da interseção). Sem interseção, `r` inteiro.
 * É o que tira o vão de uma esquadria da superfície de picking da cortina: a célula com porta fica só com o que está fora do vão.
 */
export declare function subtraiRetangulo(r: RetanguloCortina, v: RetanguloCortina): RetanguloCortina[];
/** Caixa (mundo) de um retângulo da parede, com a espessura do sistema (`profundidade`, centrada no plano). */
export declare function caixaDoRetangulo(p: ParedeCortinaPick, r: RetanguloCortina): CaixaCortina;
/** Caixa (mundo) de cada instância do dono (montante ou painel) nos lotes: de todos os vértices da instância levados pela matriz. */
export declare function caixasDasInstancias(lotes: readonly LoteCortina3d[], dono: Id): CaixaCortina[];
/**
 * Malha de picking a partir de caixas com dono: 12 triângulos por caixa, em coordenadas de mundo, com a faixa de cada uma (`ranges` no formato do
 * picking, `ElementRange`: `start` e `count` em POSIÇÕES DO ARRAY DE ÍNDICES, 36 por caixa, como `faixasDosIds`). Só para o raio e o realce; nunca é
 * desenhada (cor e profundidade desligadas). Em triângulos a faixa cairia na caixa vizinha: o raio lê a face `f` como o índice `3f` (`pick3d.ts`).
 */
export declare function malhaDePickCortinaPorCaixas(caixas: ReadonlyArray<CaixaCortina & {
    id: Id;
}>): {
    positions: number[];
    indices: number[];
    ranges: Array<{
        id: Id;
        start: number;
        count: number;
    }>;
};
/** Uma caixa por cortina (a caixa inteira, sem vão): o caminho de antes, usado quando não há grade do kernel para dividir a parede. */
export declare function malhaDePickCortina(caixas: ReadonlyMap<Id, {
    min: readonly number[];
    max: readonly number[];
}>): {
    positions: number[];
    indices: number[];
    ranges: Array<{
        id: Id;
        start: number;
        count: number;
    }>;
};
/**
 * Arestas vivas (ângulo entre faces acima de `anguloRad`) de todas as instâncias, em pares de pontos de mundo, para os estilos de linhas. As arestas do
 * protótipo são calculadas uma vez por protótipo e depois levadas ao mundo por cada matriz.
 */
export declare function arestasDaCortina(lotes: readonly LoteCortina3d[], anguloRad: number, avulsos?: readonly LoteAvulsoCortina3d[]): Float32Array;
/**
 * Centro (mundo) da instância `k` do lote: o centro da caixa do protótipo (vértices em coordenadas locais) levado pela matriz da instância. Escrito em
 * `saida`. Usado para dizer em que célula cai um painel, sem desenhar nada.
 */
export declare function centroDaInstancia(l: LoteCortina3d, k: number, saida: number[]): void;
/**
 * Subconjunto dos lotes: só as instâncias para as quais `aceita(dono, centro)` é verdadeiro (centro em mundo). Lote sem instância aceita some. Os
 * matrizes e os donos são cópias do subconjunto (o lote original não muda); a geometria do protótipo é a mesma.
 */
export declare function subconjuntoDeLotes(lotes: readonly LoteCortina3d[], aceita: (dono: Id, centro: readonly number[]) => boolean): LoteCortina3d[];
/**
 * A célula (`s0..s1`, `z0..z1`, em metros a partir do início e da base da parede) contém o ponto `centro` (mundo)? A parede é o eixo `a`-`b` de
 * comprimento `L`; `profundidade` é a espessura da cortina (o ponto tem de estar entre as duas faces). A folga exclui pontos sobre a borda: os
 * montantes ficam sobre as linhas da grade, e um painel fica estritamente dentro da célula.
 */
export declare function celulaContemCentro(centro: readonly number[], parede: {
    a: {
        x: number;
        y: number;
    };
    b: {
        x: number;
        y: number;
    };
    L: number;
    zBase: number;
    profundidade: number;
}, celula: {
    s0: number;
    s1: number;
    z0: number;
    z1: number;
}, folga?: number): boolean;
