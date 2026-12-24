import { type ContextoPilar } from './pilarContexto.ts';
import type { DesenhoDetalhe } from './tipos.ts';
/**
 * Quadro do lance do pilar: uma linha com o lance, os níveis de base e topo com o pé-direito, a seção pequena com as barras e
 * as cotas, e a legenda de toda a armadura (barras e estribos). É o quadro por lance da referência, reduzido ao único lance
 * que o app gera por pilar.
 */
export declare function desenharQuadroLances(c: ContextoPilar, numero?: number): DesenhoDetalhe;
