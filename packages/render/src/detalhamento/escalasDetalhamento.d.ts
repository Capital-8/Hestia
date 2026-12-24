import { type EscalaDetalhamentoPeca, type EscalasDetalhamento, type Id, type Project, type TipoEscalaDetalhamento } from '@hestia/model';
import type { OpcoesDetalhe } from './tipos.ts';
/** Escalas padrão do projeto (vazio quando o projeto não configurou). */
export declare const escalasDetalhamentoDoProjeto: (project: Project) => EscalasDetalhamento;
/**
 * Overrides próprios da peça (por tipo e por desenho), resolvidos pelo grupo de peças iguais: o grupo usa a MESMA
 * escala, inclusive uma peça nova que entre depois no grupo.
 */
export declare function configuracaoEscalasDaPeca(project: Project, elementoId: Id): EscalaDetalhamentoPeca;
/** Escalas efetivas da peça: padrão do projeto + overrides por tipo da peça (sem os overrides por desenho). */
export declare function escalasDetalhamentoDaPeca(project: Project, elementoId: Id): EscalasDetalhamento;
/** Escala própria de um desenho específico da peça (id do bloco, ex. `corte-A`), se houver. */
export declare function escalaPropriaDoDesenho(project: Project, elementoId: Id, desenho: string): number | undefined;
/** Tipo de escala de um desenho da composição; `null` para tabelas, resumos e simbologia (papel fixo). */
export declare function tipoEscalaDoDesenho(desenho: string): TipoEscalaDetalhamento | null;
/** Mescla escalas num OpcoesDetalhe sem sobrescrever opções já passadas explicitamente. */
export declare function aplicarEscalasEmOpcoes(opcoes: OpcoesDetalhe, escalas: EscalasDetalhamento): OpcoesDetalhe;
/** Opções de geração com as escalas padrão do projeto (vistas virtuais, ganchos gerais). */
export declare function opcoesComEscalasDoProjeto(project: Project, opcoes?: OpcoesDetalhe): OpcoesDetalhe;
/** Opções de geração com as escalas efetivas da peça (projeto + peça). */
export declare function opcoesComEscalasDaPeca(project: Project, elementoId: Id, opcoes?: OpcoesDetalhe): OpcoesDetalhe;
/** Opções de geração para uma vista específica: escalas da peça e, se houver, a escala própria do desenho. */
export declare function opcoesComEscalasDoDesenho(project: Project, elementoId: Id, desenho: string, opcoes?: OpcoesDetalhe): OpcoesDetalhe;
