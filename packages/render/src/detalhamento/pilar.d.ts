import { type Project } from '@hestia/model';
import type { DetalheElemento, OpcoesDetalhe } from './tipos.ts';
/**
 * Detalhamento de um pilar como UMA composição contínua: o pilar por lances (toda a pilha de lances empilhados na mesma
 * posição, com as seções, níveis, barras e estribos de cada lance), as vistas H e B do lance pedido e, abaixo, a tabela de
 * ferros, a de pesos e os ganchos. Função pura do pilar, dos lances vizinhos e da armadura que o app gera, com cache.
 */
export declare function detalharPilar(project: Project, pilarId: string, opcoes?: OpcoesDetalhe): DetalheElemento;
