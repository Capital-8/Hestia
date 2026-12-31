import type { Familia } from '../tipos.ts';
import { FAMILIA_BELICHE, FAMILIA_CAMA } from './camas.ts';
import { FAMILIA_POLTRONA, FAMILIA_SOFA, FAMILIA_SOFA_L } from './sofas.ts';

export { FAMILIA_BELICHE, FAMILIA_CAMA, FAMILIA_POLTRONA, FAMILIA_SOFA, FAMILIA_SOFA_L };

/** Estofados (`sofas.ts`) e camas (`camas.ts`) da Biblioteca, na ordem da paleta. */
export const SOFAS_CAMAS: Familia[] = [FAMILIA_SOFA, FAMILIA_SOFA_L, FAMILIA_POLTRONA, FAMILIA_CAMA, FAMILIA_BELICHE];
