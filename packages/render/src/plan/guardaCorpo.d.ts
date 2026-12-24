import { type LinhaVistaGC } from '@hestia/engine';
import type { Id, Project } from '@hestia/model';
import { type PlanPaint } from './style.ts';
import type { FloorOps } from './floors.ts';
import type { PlanTheme } from './types.ts';
/** Cota de corte padrao da planta (m acima do nivel) quando a vista nao traz uma. */
export declare const GUARDA_CORPO_CORTE_PADRAO = 1.2;
/**
 * Guarda-corpos do nivel na planta (decisao 0055): as linhas vem do kernel (`guarda_planta`): o eixo e, nas pecas, o contorno cortado
 * (cheio, traco de corte), projetado (traco fino) ou oculto (tracejado). Sem kernel pronto nao desenha nada (nunca TypeScript no lugar).
 */
export declare function linhasGuardaCorpoPlanta(p: Project, levelId: Id, cutZ: number | undefined): LinhaVistaGC[] | null;
export declare function guardaCorpoOps(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, theme: PlanTheme, dark: boolean, paint: PlanPaint, cutZ: number | undefined): FloorOps;
