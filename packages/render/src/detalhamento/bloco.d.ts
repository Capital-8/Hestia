import { type Project } from '@hestia/model';
import type { DetalheElemento, OpcoesDetalhe } from './tipos.ts';
/**
 * Folha de detalhamento de um bloco sobre estacas: planta 1:25 com estacas, gaiolas e estribos, cortes A-A e B-B,
 * formas desdobradas dos estribos e resumo de aço. Função pura do bloco, das estacas e da armadura gerada pelo app.
 */
export declare function detalharBloco(project: Project, blocoId: string, opcoes?: OpcoesDetalhe): DetalheElemento;
