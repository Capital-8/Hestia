import { type Project } from '@hestia/model';
import type { ContextoSapata } from './sapataContexto.ts';
import type { DesenhoDetalhe, DetalheElemento, OpcoesDetalhe } from './tipos.ts';
/**
 * O detalhe da estaca de um bloco (seção e vista), um por tipo de estaca, com as posições do próprio bloco: os desenhos
 * do bloco só mostram a ferragem dele, e a da gaiola aparece aqui.
 */
export declare function desenhosDasEstacasDoBloco(bloco: ContextoSapata, opcoes?: OpcoesDetalhe): DesenhoDetalhe[];
/**
 * Folha de detalhamento de uma estaca: seção circular com gaiola, cobrimento e diâmetro, vista longitudinal com ruptura,
 * arrasamento e ponta, forma do estribo circular e resumo de aço com o volume de concreto. Função pura com cache.
 */
export declare function detalharEstaca(project: Project, estacaId: string, opcoes?: OpcoesDetalhe): DetalheElemento;
