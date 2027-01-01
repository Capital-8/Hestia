import type { Familia } from '../tipos.ts';
import { BICICLETAS } from './bicicleta.ts';
import { CARROS } from './carros.ts';
import { MOTOS } from './moto.ts';
import { OMBRELONES } from './ombrelone.ts';
import { PERGOLADOS } from './pergolado.ts';
import { PESSOAS } from './pessoas.ts';

/** Garagem, escala humana e quintal: veículos, pessoas, pergolado e ombrelone. */
export const EXTERNO_ESCALA: readonly Familia[] = [...CARROS, ...MOTOS, ...BICICLETAS, ...PESSOAS, ...PERGOLADOS, ...OMBRELONES];
