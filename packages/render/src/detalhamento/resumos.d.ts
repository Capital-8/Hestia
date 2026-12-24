/**
 * Resumos do projeto para o detalhamento: a tabela de ferros geral (uma por marca), o resumo de aço (total e por nível) e
 * o quadro de lances dos pilares. Os números são os da tabela de ferros do app; aqui só se arruma o desenho.
 */
import { type Id, type Project } from '@hestia/model';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
export type TipoResumo = 'ferros' | 'pesos' | 'pilares';
export declare const PREFIXO_RESUMO = "resumo:";
/** O quadro de um lance só (a vista `quadro-<pilar>` da prancha), igual ao da aba de resumo. */
export declare function quadroDoPilar(project: Project, colunaId: Id, opcoes?: OpcoesDetalhe): DesenhoDetalhe[];
export declare function detalharResumo(project: Project, tipo: TipoResumo, opcoes?: OpcoesDetalhe): DetalheElemento;
