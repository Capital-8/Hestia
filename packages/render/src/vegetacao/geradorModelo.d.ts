import { type Vec3 } from './geradorBase.ts';
import { ConstrutorNovas } from './geradorNovasBase.ts';
/**
 * Árvores-modelo: o esqueleto nasce por colonização de espaço (os galhos crescem para os pontos livres da copa), a
 * grossura vem da soma dos galhos que cada trecho sustenta e as folhas são raminhos densos presos aos galhos finos.
 * O esqueleto é o mesmo nos três níveis de detalhe.
 */
export interface No {
    p: Vec3;
    pai: number;
    filhos: number[];
    r: number;
}
export interface Lobo {
    c: Vec3;
    r: Vec3;
}
export declare class ConstrutorModelo {
    readonly b: ConstrutorNovas;
    constructor(b: ConstrutorNovas);
    /** Tubo com casca em metros reais (sem esticar) e pé alargado em contrafortes. */
    tubo(pts: readonly Vec3[], rads: readonly number[], lados: number, pe?: number, fase?: number): void;
}
export declare function colonizar(nos: No[], pontos: Vec3[], passo: number, alcance: number, corte: number, peso: number, rng: () => number): void;
/** Grossura pela soma dos galhos sustentados, ajustada para o tronco ter o raio pedido. */
export declare function engrossar(nos: No[], ponta: number, raioTronco: number, expoente: number): void;
export declare function suavizar(nos: No[], fixos: number, vezes: number): void;
export declare function desenharGalhos(m: ConstrutorModelo, nos: No[], pe: number, fino?: number): void;
/** Carvalho adulto: tronco curto e grosso, pernadas pesadas e tortas e copa larga, baixa e irregular. */
export declare function construirCarvalhoModelo(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: (chave: number) => () => number): void;
/** Araucária adulta: fuste reto e limpo, verticilos que sobem nas pontas e tufos compactos só na extremidade dos ramos. */
export declare function construirAraucariaModelo(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: (chave: number) => () => number): void;
