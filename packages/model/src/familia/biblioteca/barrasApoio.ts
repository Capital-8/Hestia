import type { Familia } from '../tipos.ts';
import { FAMILIA_BARRA_APOIO_LATERAL } from './barrasApoioLateral.ts';
import { FAMILIA_BARRA_APOIO_LAVATORIO } from './barrasApoioLavatorio.ts';
import { FAMILIA_BARRA_APOIO, FAMILIA_BARRA_APOIO_L } from './barrasApoioReta.ts';

/** Barras de apoio do banheiro acessível: reta, em L, lateral (articulada ou fixa) e para lavatório. */
export const BARRAS_APOIO: Familia[] = [FAMILIA_BARRA_APOIO, FAMILIA_BARRA_APOIO_L, FAMILIA_BARRA_APOIO_LATERAL, FAMILIA_BARRA_APOIO_LAVATORIO];
