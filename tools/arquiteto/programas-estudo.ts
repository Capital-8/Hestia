/** Programas de estudo do gerador: os 12 das casas de prova e os três pedidos do teste com modelo. */
import { CASOS, type Caso } from '../../apps/web/src/actions/model/casasProvaLista.ts';

/** Os três pedidos do teste com modelo, com os parâmetros que o modelo usou. */
export const PEDIDOS: readonly Caso[] = [
  { id: 'pedido1', acao: 'casa.criar', params: { quartos: 3, suites: 1, closet: true, cozinhaIntegrada: false, lavanderia: true, varanda: true, garagem: 2, telhado: true, terrenoLargura: 12, terrenoProfundidade: 30 }, desc: 'pedido 1', falhasConhecidas: [] },
  { id: 'pedido2', acao: 'sobrado.criar', params: { quartosSuperior: 4, quartosTerreo: 0, suites: 2, lavabo: true, garagem: 1, varanda: true, terrenoLargura: 10, terrenoProfundidade: 25 }, desc: 'pedido 2', falhasConhecidas: [] },
  { id: 'pedido3', acao: 'casa.criar', params: { quartos: 3, escritorio: true }, desc: 'pedido 3', falhasConhecidas: [] },
];

export const PROGRAMAS_DE_ESTUDO: readonly Caso[] = [...CASOS, ...PEDIDOS];
