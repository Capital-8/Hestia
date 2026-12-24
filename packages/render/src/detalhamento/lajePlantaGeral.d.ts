import { type Project } from '@hestia/model';
import type { ContextoLaje } from './laje.ts';
import type { DesenhoDetalhe } from './tipos.ts';
/**
 * Planta geral da laje com as lajes vizinhas e as vigas do mesmo nível que chegam perto dela (até 1,2 m, cortadas na janela do desenho), em 1:100: a laje
 * detalhada em preenchimento, as outras só em contorno, cada uma com marca e espessura, e as vigas com a marca. Só existe
 * quando o modelo tem pelo menos uma laje vizinha ou uma viga ao redor; senão devolve `null`.
 */
export declare function desenharPlantaGeralLaje(project: Project, c: ContextoLaje): DesenhoDetalhe | null;
