import { type Component, type Project } from '@hestia/model';
import type { FillOp, StrokeOp } from './types.ts';
/** Contorno das conexões ligadas às pontas do tubo: as linhas do tubo param na boca da peça (não entram nela). */
export declare function recortarTuboSobreConexoes(p: Project, c: Component, res: unknown, strokes: StrokeOp[]): StrokeOp[];
/**
 * O preenchimento do tubo também para na boca da peça: a ponta dentro da bolsa sobrava além do contorno afunilado da redução.
 * Só corta nas bocas das conexões ligadas ao tubo; sem ligação devolve os mesmos `fills`.
 */
export declare function recortarFillsDoTubo(p: Project, c: Component, fills: FillOp[]): FillOp[];
