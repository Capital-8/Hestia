import { type CamadaFurada, type ResolvedWall } from '@hestia/engine';
import type { SolidBatch } from './solids.ts';
/** Malhas furadas e retornos da camada. No recuo retangular (`malhas` nulo) só os retornos; as faixas o chamador extruda. */
export declare function emitirCamadaFurada(b: SolidBatch, rw: ResolvedWall, cf: CamadaFurada): void;
/** Parte da chave de cache do sólido da camada: os vãos por contorno e a versão do cliente (trocar o cliente invalida). */
export declare const chaveFuroContorno: (rw: ResolvedWall) => string;
