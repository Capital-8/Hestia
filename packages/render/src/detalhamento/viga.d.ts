import { type Project } from '@hestia/model';
import type { DetalheViga, OpcoesDetalhe } from './tipos.ts';
/**
 * Folha de detalhamento de uma viga: função pura do elemento e da armadura gerada pelo app. Devolve os desenhos
 * (elevação, cortes, formas desdobradas, ganchos e simbologia) como listas de desenho do tipo da planta. Cache por
 * assinatura: só refaz quando a viga, o tipo, a armadura ou os pilares de apoio mudam.
 */
export declare function detalharViga(project: Project, beamId: string, opcoes?: OpcoesDetalhe): DetalheViga;
