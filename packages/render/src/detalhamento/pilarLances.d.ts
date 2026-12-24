import type { Project } from '@hestia/model';
import { type Bloco } from './compor.ts';
import type { DesenhoDetalhe, OpcoesDetalhe } from './tipos.ts';
import type { LancePilha } from './pilarPilha.ts';
import { type JanelaPilar } from './pilarRecorte.ts';
export interface ComposicaoLances {
    desenhos: DesenhoDetalhe[];
    bloco: Bloco;
    /** Número de lances desenhados. */
    lances: number;
    /** Janela vertical mostrada (m acima da base do primeiro lance desenhado), igual para as vistas H e B. */
    janela: JanelaPilar;
}
export interface OpcoesLances {
    /** Índice do pilar pedido entre os lances desenhados, número do lance na pilha inteira e total de lances da pilha. */
    alvo: number;
    numero: number;
    total: number;
    /** Os lances desenhados começam no lance mais baixo da pilha (só então há arranque da fundação). */
    comFundacao: boolean;
    /** Marca do pilar (a do lance mais baixo da pilha, com as dos pilares iguais); vale para todos os lances. */
    marcaBase?: string;
}
/**
 * Detalhamento do pilar do SEU lance, com um pequeno trecho do lance de baixo e do de cima quando existem: uma coluna, com as linhas de nível nomeadas (triângulo, nome e cota), a seção
 * de cada lance ao lado do respectivo trecho (com as legendas e o estribo desdobrado daquele lance), a cota do pé-direito
 * com setas, as barras de cada lance (as que continuam o lance de baixo ficam na mesma coluna, ligadas por traço fino, e a
 * emenda sobreposta ganha cota) e a chamada vertical dos estribos. Só apresentação: usa as barras que o app já gerou.
 */
export declare function desenharLances(project: Project, pilha: readonly LancePilha[], rec: OpcoesLances, opcoes?: OpcoesDetalhe): ComposicaoLances | null;
