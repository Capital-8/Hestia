import { MASSA_CORTE_PADRAO, aneisDaMassaNoNivel, contornoDaBase, girarEm, linhasMassaPlanta, massasNaCaixaDaPlanta, massasNaPlanta, pickMassaAt, pontosDaMassaEmPlanta, pontosDoPerfil, temMassaNoProjeto } from '@hestia/engine';
import { type Id, type Project } from '@hestia/model';
import { type PlanPaint } from './style.ts';
import type { FloorOps } from './floors.ts';
import type { PlanTheme, StrokeOp } from './types.ts';
export { MASSA_CORTE_PADRAO, aneisDaMassaNoNivel, contornoDaBase, girarEm, linhasMassaPlanta, massasNaCaixaDaPlanta as massasNaCaixa, massasNaPlanta, pickMassaAt, pontosDaMassaEmPlanta, pontosDoPerfil, temMassaNoProjeto, };
/** Realce de seleção: o anel cortado (ou o contorno da base) das massas selecionadas, na cor de seleção. */
export declare function massaSelectionOps(p: Project, levelId: Id, selection: readonly Id[], theme: PlanTheme, cutZ?: number): StrokeOp[];
/**
 * Massas da planta: linhas do kernel (cortado forte; projetado fino; acima do corte tracejado, na cor suave). Sem kernel pronto, só o
 * contorno tracejado da base de cada massa do nível, sem lançar. Massa oculta (`hidden`) não sai.
 */
export declare function massaOps(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, theme: PlanTheme, dark: boolean, paint: PlanPaint, cutZ: number | undefined): FloorOps;
/**
 * Massas ocultas na vista: o Hide in View do usuário (menos as reveladas) e, com a categoria desligada, todas as massas do projeto (uma massa
 * de outro nível pode aparecer no nível atual). Não vem da vista do nível: a massa não entra nela.
 */
export declare function ocultosDaMassa(p: Project, hidden: ReadonlySet<Id> | undefined, revealed: ReadonlySet<Id> | undefined, categoriaVisivel: boolean): ReadonlySet<Id> | undefined;
