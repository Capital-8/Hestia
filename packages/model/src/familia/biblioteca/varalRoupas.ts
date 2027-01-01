import type { Familia } from '../tipos.ts';
import { FAMILIA_VARAL_CHAO } from './varalChao.ts';
import { FAMILIA_VARAL_SANFONADO } from './varalSanfonado.ts';
import { FAMILIA_VARAL_TETO } from './varalTeto.ts';

/** Varais de roupa: de teto (quadro único ou varetas individuais), de parede sanfonado e de chão com abas. */
export const VARAIS: Familia[] = [FAMILIA_VARAL_TETO, FAMILIA_VARAL_SANFONADO, FAMILIA_VARAL_CHAO];
