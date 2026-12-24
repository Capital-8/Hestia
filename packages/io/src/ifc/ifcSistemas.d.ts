import { type IfcCtx } from './ifcCtx.ts';
/** Escreve sistemas, circuitos e caixas depois das portas e das conexões. `produtos`: id do componente → id STEP do produto. */
export declare function addSistemasECircuitos(c: IfcCtx, produtos: ReadonlyMap<string, number>): void;
