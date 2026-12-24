import type { Ring } from '@hestia/geom';
import type { PecaResolvida } from '@hestia/engine';
import type { Component } from '@hestia/model';
import type { FillOp, PlanTheme, StrokeOp } from './types.ts';
/** Opacidade do vidro na planta: o que está embaixo continua à vista. */
export declare const ALPHA_VIDRO = 0.25;
/** Peças em ordem de baixo para cima (cota superior; empate pela inferior): a mais alta é desenhada por último e cobre a outra. */
export declare function ordenarPorZ(pecas: readonly PecaResolvida[]): PecaResolvida[];
/** Contornos (mundo) das peças visíveis, sem repetição: a silhueta real do móvel (usada no aéreo tracejado). */
export declare function aneisDasPecas(c: Component, pecas: readonly PecaResolvida[]): Ring[];
/**
 * Projeção real do móvel de piso: cada peça (já filtrada pelo nível de detalhe) como fill + contorno fino, de baixo para cima.
 * Em sombreado a cor é a do acabamento da peça; senão o tom neutro de antes. Vidro: alpha 0,25 e nunca cobre as peças de baixo.
 * Aramado (`aramado`): só contornos. Peça totalmente encoberta por outra opaca mais alta: contorno omitido (médio) ou tracejado
 * fraco (fino), como linha oculta; portas e frentes mantêm o contorno (marcação de projeto).
 */
export declare function desenharPecasEmPlanta(c: Component, pecas: readonly PecaResolvida[], theme: PlanTheme, fills: FillOp[], strokes: StrokeOp[], sombreado: boolean, aramado: boolean, fino: boolean): void;
