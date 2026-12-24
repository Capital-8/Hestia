import { type Project } from '@hestia/model';
import type { DetalheElemento, OpcoesDetalhe } from './tipos.ts';
/**
 * Folha de detalhamento de uma sapata: planta 1:25 com as malhas, corte A 1:25 pelo eixo do pilar e as formas
 * desdobradas das barras dobradas. Função pura da sapata e da armadura que o app gera, com cache por assinatura.
 */
export declare function detalharSapata(project: Project, sapataId: string, opcoes?: OpcoesDetalhe): DetalheElemento;
