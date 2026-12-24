import type { Id, Project } from '@hestia/model';
import type { PlanInput } from './build.ts';
import type { FloorOps } from './floors.ts';
import type { PlanPaint } from './style.ts';
/**
 * Lotes ocultos na vista: o Hide in View do usuário (menos os revelados) e, com a categoria `lot` desligada, todos os do nível.
 * Mesma regra de `ocultosDoGuardaCorpo`.
 */
export declare function ocultosDoLote(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, revealed: ReadonlySet<Id> | undefined, categoriaVisivel: boolean): ReadonlySet<Id> | undefined;
/**
 * Camada dos lotes do nível na planta: contorno, área edificável e texto dos lados, no estilo da categoria `lot`. Lote de outro nível não
 * entra; a planta de área não desenha lote (ela usa o perfil claro das áreas). Quem chama aplica `paintOps` (transparência e meio-tom).
 */
export declare function loteOpsDaPlanta(input: PlanInput, paint: PlanPaint, scale: number): FloorOps;
