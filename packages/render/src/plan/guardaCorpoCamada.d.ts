import { type Id, type Project } from '@hestia/model';
import type { PlanInput } from './build.ts';
import { type PlanOps } from './types.ts';
/**
 * Guarda-corpos ocultos na vista: o Hide in View do usuário (menos os revelados) e, com a categoria desligada, todos os do nível. Não vem da
 * vista do nível (`planViewOf`): o guarda-corpo não entra nela, e a vista é reaproveitada quando só um guarda-corpo muda.
 */
export declare function ocultosDoGuardaCorpo(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, revealed: ReadonlySet<Id> | undefined, categoriaVisivel: boolean): ReadonlySet<Id> | undefined;
/**
 * Camada própria dos guarda-corpos do nível (linhas do kernel, no estilo da categoria de escadas): lê só os guarda-corpos, as escadas e rampas
 * hospedeiras e as opções da vista, nunca a resolução das paredes. Mesmas linhas e mesmo estilo que saíam dentro de `buildPlanGeometry`.
 */
export declare function buildPlanGuardaCorpo(input: PlanInput): PlanOps;
