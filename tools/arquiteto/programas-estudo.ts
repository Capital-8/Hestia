/** Programas de estudo do gerador: os 12 das casas de prova e os três pedidos do teste com modelo. */
import type { Programa } from '../../apps/web/src/actions/model/projeto/tipos.ts';

const base: Programa = {
  pavimentos: 1,
  quartos: 2,
  quartosTerreo: 0,
  suites: 0,
  banheiros: 1,
  closet: false,
  lavabo: false,
  lavanderia: true,
  escritorio: false,
  cozinhaIntegrada: false,
  garagem: 1,
  varanda: true,
  larguraMax: 14,
  profundidadeMax: 24,
  comprimentoEscada: 3.19,
};

const casa = (p: Partial<Programa>): Programa => ({ ...base, ...p });
const sobrado = (p: Partial<Programa>): Programa => ({ ...base, pavimentos: 2, lavabo: true, ...p });

export const PROGRAMAS_DE_ESTUDO: ReadonlyArray<{ id: string; programa: Programa }> = [
  { id: 'C1', programa: casa({ quartos: 1, lavanderia: false, larguraMax: 6.2, profundidadeMax: 7.8, larguraFixa: true, garagem: 0 }) },
  { id: 'C2', programa: casa({ quartos: 2, suites: 1, banheiros: 2, cozinhaIntegrada: true, larguraMax: 14, profundidadeMax: 10, larguraFixa: true }) },
  { id: 'C3', programa: casa({ quartos: 3, suites: 2, banheiros: 3 }) },
  { id: 'C4', programa: casa({ quartos: 4, suites: 3, banheiros: 4, cozinhaIntegrada: true, lavanderia: false, larguraMax: 18.5, profundidadeMax: 11.5 }) },
  { id: 'C5', programa: casa({ quartos: 3, suites: 3, banheiros: 3, larguraMax: 13.8, profundidadeMax: 8.2, garagem: 0 }) },
  { id: 'S1', programa: sobrado({ quartos: 1, lavanderia: false, larguraMax: 8, profundidadeMax: 14, garagem: 1 }) },
  { id: 'S2', programa: sobrado({ quartos: 2, suites: 1, banheiros: 2, cozinhaIntegrada: true }) },
  { id: 'S3', programa: sobrado({ quartos: 3, suites: 3, banheiros: 3, larguraMax: 14, profundidadeMax: 16 }) },
  { id: 'S4', programa: sobrado({ quartos: 4, suites: 2, banheiros: 4, cozinhaIntegrada: true, lavanderia: false }) },
  { id: 'S5', programa: sobrado({ quartos: 4, quartosTerreo: 1, suites: 3, banheiros: 4, larguraMax: 16, profundidadeMax: 18 }) },
  { id: 'S6', programa: sobrado({ quartos: 3, quartosTerreo: 2, banheiros: 1, cozinhaIntegrada: true, lavanderia: false, lavabo: false }) },
  { id: 'S7', programa: sobrado({ quartos: 1, suites: 1, banheiros: 1, cozinhaIntegrada: true, lavabo: false, larguraMax: 8, profundidadeMax: 14 }) },
  { id: 'M1', programa: casa({ quartos: 3, suites: 1, banheiros: 2, closet: true, garagem: 2, larguraMax: 9, profundidadeMax: 24 }) },
  { id: 'M2', programa: sobrado({ quartos: 4, suites: 2, banheiros: 3, garagem: 1, larguraMax: 7.6, profundidadeMax: 19 }) },
  { id: 'M3', programa: casa({ quartos: 3, suites: 1, banheiros: 2, escritorio: true, garagem: 2, cozinhaIntegrada: true, larguraMax: 12, profundidadeMax: 24 }) },
];
