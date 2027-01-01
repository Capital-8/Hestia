import type { Familia } from '../tipos.ts';
import { FOTOVOLTAICO } from './coberturaFotovoltaico.ts';
import { SOLAR_TERMICO } from './coberturaSolarTermico.ts';
import { PADRAO_ENTRADA } from './entradaPadraoEnergia.ts';
import { RECARGA_PORTARIA } from './entradaRecargaPortaria.ts';

/** Equipamentos de cobertura e de entrada da casa, um arquivo por assunto. */
export const COBERTURA_ENTRADA: Familia[] = [...SOLAR_TERMICO, ...FOTOVOLTAICO, ...PADRAO_ENTRADA, ...RECARGA_PORTARIA];
