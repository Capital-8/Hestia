import type { Familia } from '../tipos.ts';
import { CADEIRAS_ESCRITORIO } from './escritorioCadeira.ts';
import { BERCOS } from './quartoBerco.ts';
import { PENTEADEIRAS } from './quartoPenteadeira.ts';
import { PERSIANAS_ROLO } from './salaPersianaRolo.ts';
import { QUADROS_PAREDE } from './salaQuadro.ts';
import { REDES } from './salaRede.ts';
import { TAPETES } from './salaTapete.ts';

/** Peças de quarto, sala e escritório que faltavam na Biblioteca: cadeira giratória, berço, penteadeira, tapete, quadro, rede e persiana rolô. */
export const FALTANTES_QUARTOS_SALA: Familia[] = [...CADEIRAS_ESCRITORIO, ...BERCOS, ...PENTEADEIRAS, ...TAPETES, ...QUADROS_PAREDE, ...REDES, ...PERSIANAS_ROLO];
