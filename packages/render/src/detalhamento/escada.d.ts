import { type Project } from '@hestia/model';
import type { DetalheElemento, OpcoesDetalhe } from './tipos.ts';
/**
 * Folha de detalhamento de uma escada: corte longitudinal com degraus, laje, barras e posições N, além das tabelas de
 * ferros e de pesos (e formas quando o gerador as produz). Função pura com cache por elemento/opções.
 */
export declare function detalharEscada(project: Project, escadaId: string, opcoes?: OpcoesDetalhe): DetalheElemento;
