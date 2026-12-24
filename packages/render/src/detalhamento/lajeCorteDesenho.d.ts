import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoLaje } from './laje.ts';
import { type EixoCorte } from './lajeCorte.ts';
/** Corte da laje pela linha definida em planta: concreto nos trechos da linha, apoios, barras que cruzam/coincidem e chamadas. */
export declare function desenharCorte(c: ContextoLaje, eixo?: EixoCorte): DesenhoDetalhe;
