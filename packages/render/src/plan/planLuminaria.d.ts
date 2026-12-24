import type { Vec2 } from '@hestia/geom';
import type { PecaResolvida } from '@hestia/engine';
import type { Component, FonteDeLuz } from '@hestia/model';
import type { PlanTheme, StrokeOp } from './types.ts';
export declare const RAIO_CIRCULO_LUZ_PX = 7;
export declare const RAIO_RAIO_LUZ_PX = 13;
/** Centro do símbolo no mundo (m): posição local da luz ou centro da caixa das peças. */
export declare function centroDoSimbolo(c: Component, luz: FonteDeLuz, pecas: readonly PecaResolvida[]): Vec2;
/** Círculo com quatro raios diagonais, em pixels constantes na tela. Lista vazia quando a família não tem luz. */
export declare function simboloLuminariaEmPlanta(c: Component, luz: FonteDeLuz | undefined, pecas: readonly PecaResolvida[], theme: PlanTheme): StrokeOp[];
