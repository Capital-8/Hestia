import { ConstrutorMalha } from './construtorMalha.ts';
import { type SlotVegetacao, type UvRect, type Vec3 } from './geradorBase.ts';
/** Nível de detalhe: 0 perto, 1 meia distância, 2 longe. */
export type Lod = 0 | 1 | 2;
/** Um dos quatro raminhos do atlas; o quarto (folha velha) aparece pouco. */
export declare function quadrante(r: number): UvRect;
export interface Cartao {
    slot: SlotVegetacao;
    /** Centro do raminho. */
    c: Vec3;
    /** Da base para a ponta. */
    dir: Vec3;
    /** Largura do raminho (perpendicular a `dir`). */
    lado: Vec3;
    comp: number;
    larg: number;
    uv: UvRect;
    /** Centro usado para as normais de volume (a copa sombreia como massa, não como chapas soltas). */
    centro: Vec3;
    volume: number;
    /** Só dois triângulos, dobrados na diagonal (copas com muitas cartelas). */
    diagonal?: boolean;
    /** A frente da cartela olha para fora da massa: o verso não vira a normal para longe de quem vê. */
    paraFora?: boolean;
}
export declare class ConstrutorNovas extends ConstrutorMalha {
    readonly lod: Lod;
    constructor(lod: Lod);
    /** Acesso direto à malha para os geradores que montam os próprios anéis. */
    vertice(p: Vec3, n: Vec3, u: number, v: number, galho: number, folha: number): number;
    triangulo(slot: SlotVegetacao, a: number, b: number, c: number): void;
    /** Cartela de raminho: dobrada no meio perto e a meia distância; um retângulo só ao longe. */
    cartao(k: Cartao, escala?: number): void;
    /**
     * Galho curvo que afina. Menos anéis e lados ao longe; o caminho é o mesmo nos três níveis. `uvV` repete a casca ao
     * longo do galho.
     */
    galho(pts: readonly Vec3[], rads: readonly number[], lados: number, passos?: number, uvU?: number, uvV?: number, raiz?: number): void;
    /** Fruto oval (coco, manga) com a casca no slot do capitel. */
    fruto(centro: Vec3, raio: number, alongado: number): void;
    /** Maior largura (X ou Y) e altura do que foi desenhado. */
    caixa(): {
        largura: number;
        topo: number;
    };
    /** Ajusta a planta à altura e ao diâmetro pedidos (os mesmos fatores nos três níveis). */
    ajustar(fxy: number, fz: number): void;
}
/** Direção unitária a partir do azimute e da elevação (rad). */
export declare function dirDe(azimute: number, elevacao: number): Vec3;
/** Quantos cartões cada nível usa de um grupo e quanto eles crescem para manter a massa. */
export declare function reducao(lod: Lod, total: number): {
    n: number;
    escala: number;
};
