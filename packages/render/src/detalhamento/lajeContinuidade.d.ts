import { type Project } from '@hestia/model';
import type { DesenhoDetalhe } from './tipos.ts';
import type { ContextoLaje } from './laje.ts';
/**
 * Detalhe da armadura superior sobre o apoio da laje, como o detalhe típico da referência: vista frontal com a laje, a viga
 * de apoio (e a laje vizinha, quando existe no modelo), a barra negativa em linha grossa com o gancho e a armadura da outra
 * direção em pontos, e a planta baixa com as mesmas barras. Só mostra a armadura que o app gera; devolve `null` sem armadura
 * superior.
 */
export declare function desenharContinuidade(project: Project, c: ContextoLaje): DesenhoDetalhe | null;
