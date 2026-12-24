import { CASOS_05_A_11, CASOS_14_E_15 } from './casos.ts';
import { apoios, escadaPelaFerramenta, retaComPatamar, type Obra } from './projetos.ts';

/** Viga de 40: rasa para o lance, prova que nenhuma barra sai do concreto. */
export const rasa = { laje: true, viga: true, alturaViga: 0.4 };
export const CASOS_01_A_04: [string, () => Obra][] = [
  ['01-reta-laje', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), { laje: true }, { laje: true })],
  ['02-reta-viga', () => apoios(escadaPelaFerramenta('straight', [[0, 0], [6, 0]]), rasa, rasa)],
  ['03-reta-patamar-laje', () => apoios(retaComPatamar(), { laje: true }, { laje: true })],
  ['04-reta-patamar-viga', () => apoios(retaComPatamar(), { laje: true, viga: true }, { laje: true, viga: true })],
];
export const CASOS = [...CASOS_01_A_04, ...CASOS_05_A_11, ...CASOS_14_E_15];
