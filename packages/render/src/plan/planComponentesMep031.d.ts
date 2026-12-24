import { type Component, type Project } from '@hestia/model';
export { NOME_PRUMADA } from './planPrumada.ts';
import type { LabelOp, PlanTheme, StrokeOp } from './types.ts';
export declare const SIGLA_DO_DOMINIO: Readonly<Record<string, string>>;
export declare function dominioDoComponente(p: Project, c: Component): string | undefined;
/** Nome curto da conexão: tipo abreviado (tê, joelho, redução...) com sigla do sistema e DN; sem nome longo de família. */
export declare function nomeCurtoDaConexao(familiaId: string, nome: string): string;
/** Etiqueta curta da conexão: sistema (sigla), tipo e DN; ausente quando nada informa. */
export declare function etiquetaDaConexao(p: Project, c: Component, escala: number): LabelOp | null;
/** Símbolo de prumada em planta: anel destacado, cruz e seta de sentido (sobe/desce); o texto sai em `rotuloDaPrumada`. */
export declare function desenharSimboloPrumada(p: Project, c: Component, theme: PlanTheme, strokes: StrokeOp[], _labels: LabelOp[]): void;
