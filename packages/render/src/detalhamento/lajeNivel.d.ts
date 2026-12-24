import { type Project } from '@hestia/model';
import type { DetalheElemento, OpcoesDetalhe } from './tipos.ts';
/** Prefixo do id virtual da planta de armação de um nível. */
export declare const PREFIXO_ARMACAO_NIVEL = "nivel:";
/**
 * Planta de armação do pavimento: todas as lajes do nível numa planta só, uma para a armadura positiva e outra para a
 * negativa, cada posição cotada por trecho (chamada, comprimentos e faixa coberta). Os detalhes por laje continuam à parte.
 */
export declare function detalharArmacaoDoNivel(project: Project, levelId: string, opcoes?: OpcoesDetalhe): DetalheElemento;
