import type { Id, RampInputMode, RampShape } from '@hestia/model';

/** Formas da rampa na ordem da barra (a livre primeiro, como na escada). */
export const RAMP_SHAPES: readonly RampShape[] = ['free', 'straight', 'lshape', 'ushape'];

/** Opções da ferramenta Rampa. Campos ausentes usam o padrão do tipo (largura, inclinação, patamar). */
export interface RampToolOptions {
  typeId?: Id;
  shape: RampShape;
  width?: number;
  turn: 'left' | 'right';
  landingDepth?: number;
  mode: RampInputMode;
  /** Fração, modo 'slope'; ausente = type.defaultSlope. */
  slope?: number;
  topLevelId?: Id | null;
  baseOffset?: number;
  topOffset?: number;
  height?: number;
}

/** Padrão: rampa livre, inclinação → comprimento (a inclinação vem do tipo e o clique define o comprimento). */
export const DEFAULT_RAMP_OPTIONS: RampToolOptions = { shape: 'free', turn: 'left', mode: 'slope' };
