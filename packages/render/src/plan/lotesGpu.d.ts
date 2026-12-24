import { type Vec2 } from '@hestia/geom';
import { type HatchKind, type TamanhoPeca } from '@hestia/model';
import type { FillOp, HachuraPapel, StrokeOp } from './types.ts';
/**
 * Atributos por vértice de um lote de traço (linhas, marcadores e faixas). A espessura e o tracejado saem do shader, então
 * a geometria não depende do zoom. Por vértice: `ext` (ao longo, lado, largura em px, fator), `dir` (direção ux, uy e
 * distância ao início do traço, em metros) e `padrao` (traço e período, em px, e o zoom mínimo; período 0 é linha inteira e
 * zoom mínimo 0 é sempre visível). `desl` (px) desloca o marcador na tela e `banda` marca o lado da região para a faixa de
 * contorno (só a metade interna do traço é desenhada).
 */
export interface TracoGpu {
    ext: number[];
    dir: number[];
    padrao: number[];
    desl?: number[];
    banda?: number[];
}
/**
 * Parâmetro do traço de papel que vale para o lote inteiro (é um uniform do material): o teto de largura em px que o
 * shader aplica depois do piso de 1 px. O fator, que varia de traço a traço (peso dentro de um símbolo, seleção), vai por
 * vértice.
 */
export interface PapelLote {
    /** Largura máxima em px; `SEM_TETO` quando o traço não tem teto. */
    teto: number;
}
/** Teto de largura que nunca limita (traço sem teto). */
export declare const SEM_TETO = 1000000000;
/** Hachura procedural: padrão desenhado no fragment shader em coordenadas do mundo. O zoom mínimo vai por vértice em
 * `position.z` (o 2D não usa z), então uma cor/padrão é um lote só, como antes. */
export interface HachuraLote {
    kind: HatchKind;
    /** Hachura em mm de papel (estilo de prancha): o passo e as espessuras vêm da escala, não das constantes de tela. */
    papel?: HachuraPapel;
    /** "Linhas finas (tela)": a espessura de papel da hachura fica limitada a um fio. */
    fina?: boolean;
    /** Rotação do padrão em graus; ausente = 0 (as hachuras dos materiais nunca a têm). */
    angulo?: number;
    /** Peça real em metros (padrão de modelo): as famílias saem em metros e o passo base vale 1. */
    tamanho?: TamanhoPeca;
}
/**
 * Lote de uma camada da planta na GPU: os vértices (x, y, 0), os índices e a cor e o alfa do material. Lotes com a mesma
 * chave saem juntos numa malha só; a chave diz o tipo (`f|` preenchimento, `fm|` preenchimento-marcador, `h|` hachura,
 * `b|` faixa de contorno, `s|` traço, `sd|` traço-marcador), com cor e alfa. A cena usa o tipo para escolher o material.
 */
export interface LoteGpu {
    key: string;
    /** Chave do material, quando difere da do lote. */
    material?: string;
    color: string;
    alpha: number;
    pos: number[];
    idx: number[];
    traco?: TracoGpu;
    /** Traço em mm de papel: o `ext.z` é `kPapel` (ver `espessura.ts`) e o shader aplica o zoom com o piso de 1 px. */
    papel?: PapelLote;
    /** Deslocamento em pixels de tela por vértice (marcadores): o vertex shader o aplica com o zoom corrente. */
    desl?: number[];
    /** Faixa de contorno: só a metade interna do traço (o lado da região) é desenhada. */
    banda?: boolean;
    /** Hachura procedural do preenchimento. */
    hatch?: HachuraLote;
    /**
     * Cor linear RGBA por vértice (4 valores por vértice) quando o lote junta primitivas de cores/alfas diferentes do mesmo
     * programa de material. Ausente = vale `color`/`alpha` do material (lote de cor única). A ordem dos primitivos no
     * buffer é a da lista original: um único draw call preserva o desenho.
     */
    corRgba?: Float32Array;
}
/** Código do padrão de hachura no shader (0 = nenhum; o sólido é só um preenchimento). */
export declare const CODIGO_HACHURA: Record<HatchKind, number>;
/** Padrão de um código de shader; `undefined` para 0. */
export declare function kindDoCodigo(code: number): HatchKind | undefined;
/** Parâmetros da hachura procedural (uniformes do material; os mesmos números do padrão vetorial antigo). */
export declare const HACHURA_GPU: {
    readonly espaco: 0.05;
    readonly linhaPx: 1;
    readonly pontoPx: 2;
    readonly pontoM: 0.0125;
};
/**
 * Lotes de uma camada, na ordem em que os itens aparecem: troca de lote só quando muda cor, alfa ou tipo. Sem triângulos
 * não há lote. A ordem devolvida é a de desenho (o `renderOrder` da malha é a posição no vetor). Nenhum lote depende do
 * zoom: hachura, faixa de contorno e marcadores são resolvidos no shader com o zoom corrente.
 */
export declare function montarLotesCamada(fills: readonly FillOp[], strokes: readonly StrokeOp[]): LoteGpu[];
/**
 * Lotes de uma camada agrupados por programa de material, preservando a ordem de desenho: é o caminho da cena da GPU.
 * A lista costuma cair de centenas de draw calls para poucos buffers (um por tipo de traço/preenchimento).
 */
export declare function montarLotesAgrupados(fills: readonly FillOp[], strokes: readonly StrokeOp[]): LoteGpu[];
/** Arestas consecutivas de uma polilinha (fechada: mais a aresta de volta, se houver pontos suficientes). */
export declare function edges(pts: Vec2[], closed: boolean): Array<[Vec2, Vec2]>;
/** Período do tracejado em pixels (traço e período), ou [0, 0] se a linha é inteira. */
export declare function padraoDoTracejado(dash: [number, number] | undefined): [number, number];
/**
 * Trecho de `p` a `q` como quad de quatro vértices (dois triângulos). Os vértices guardam o ponto de extremo, o lado e a
 * largura em pixels; o shader desloca cada um em tela (meia espessura para os lados e a ponta de meia espessura nos
 * extremos). `dist` é a distância ao início do traço até `p`, e `padrao` o tracejado (ver `padraoDoTracejado`).
 * `desl` são os deslocamentos em px das duas pontas (marcador); `direcao`, quando existe, define a direção da aresta em
 * vez de `p`→`q` (marcadores de âncora repetida). `lado` é o lado da região na faixa de contorno. Devolve a distância até
 * `q`. Trecho de comprimento zero não gera vértice.
 */
export declare function quad(b: LoteGpu, p: Vec2, q: Vec2, widthPx: number, dist?: number, padrao?: [number, number], fator?: number, zoomMin?: number, desl?: [Vec2, Vec2], direcao?: [Vec2, Vec2], lado?: number): number;
/**
 * Trechos ligados (traço de `dash`, espaço de `gap`) ao longo das arestas da polilinha, em metros. Referência do tracejado
 * antigo (quads recortados por zoom): o shader faz o mesmo recorte pelo padrão em pixels, sem refazer a geometria.
 */
export declare function dashSegments(pts: Vec2[], closed: boolean, dash: number, gap: number): Array<[Vec2, Vec2]>;
