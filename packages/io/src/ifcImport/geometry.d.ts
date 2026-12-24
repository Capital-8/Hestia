import { type IfcFile, type Pt2, type Pt3 } from './ifc.ts';
import { type StepEntity } from './step.ts';
/** Prisma vertical: anéis em planta (contorno e furos) entre duas cotas. É a forma que vira parede/piso/laje/forro. */
export interface Prism {
    loops: Pt2[][];
    z0: number;
    z1: number;
    /** Contorno aproximado (caixa/hull de uma malha): entra no relatório. */
    approx: boolean;
}
/** Resultado do corpo de um produto: prismas, malhas soltas e o eixo (representação `Axis`). */
export interface Body {
    prisms: Prism[];
    /**
     * Triângulos em coordenadas de mundo, achatados (x, y, z por vértice, 9 números por triângulo). Números planos em
     * vez de objetos `Pt3`: um IFC grande gera milhões de vértices e os objetos custavam memória e tempo de sobra.
     */
    tris: number[];
    axis: [Pt2, Pt2] | null;
    /** Itens que o leitor não entendeu (contagem para o relatório). */
    unsupported: string[];
}
/** Converte os triângulos achatados em pontos (para o hull em planta e o fallback de prisma). */
export declare function bodyPoints(body: Body): Pt3[];
/** Corpo de um `IfcProduct` (atributo 6), com a colocação do produto já aplicada. */
export declare function bodyOf(f: IfcFile, product: StepEntity): Body;
/** Remove pontos repetidos (inclusive o de fechamento): o validador do Hestia trata aresta de comprimento zero como cruzamento. */
export declare function cleanLoop(loop: Pt2[]): Pt2[];
/** Ponto interior de um anel (centroide; para anéis côncavos o hull garante um ponto plausível). */
export declare function interiorPoint(loop: Pt2[]): Pt2;
/** Hull convexo em planta (monotone chain), usado quando só há malha. */
export declare function hull2(points: Pt2[]): Pt2[];
/** Prisma aproximado a partir de uma malha (hull da projeção em planta). */
export declare function prismFromMesh(points: Pt3[]): Prism | null;
/**
 * Parede a partir de um prisma: o menor retângulo que envolve o contorno (hull), aceito quando cobre pelo menos 80% da área
 * do polígono. Assim um chanfro ou um corte pequeno na ponta não perde a parede, mas um L ou uma forma livre é recusado —
 * esses ficam para o relatório em vez de virarem uma parede errada.
 */
export declare function rectangleAxis(loop: Pt2[]): {
    a: Pt2;
    b: Pt2;
    thickness: number;
    length: number;
} | null;
/** Direção e comprimento de um segmento em planta. */
export declare function segment(p: [Pt2, Pt2]): {
    dir: Pt2;
    len: number;
};
/** Normal (à esquerda) de um segmento. */
export declare const normalOf: (s: {
    dir: Pt2;
}) => Pt2;
export declare const distance3: (a: Pt3, b: Pt3) => number;
export declare const refOf: (v: unknown) => number | null;
