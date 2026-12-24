import { type ConstrutorNovas } from './geradorNovasBase.ts';
/** Formas próprias: araucária, pinheiro cônico, cipreste colunar, salgueiro-chorão, jasmim-manga e coqueiro. */
type RngDe = (chave: number) => () => number;
export declare function construirAraucaria(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void;
export declare function construirPinheiro(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void;
export declare function construirCipreste(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void;
export declare function construirChorao(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void;
export declare function construirJasmimManga(b: ConstrutorNovas, H: number, D: number, raio: number, floracao: number, rngDe: RngDe): void;
export declare function construirCoqueiro(b: ConstrutorNovas, H: number, D: number, raio: number, rngDe: RngDe): void;
export {};
