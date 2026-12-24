import type { PlanInput } from './build.ts';
import { type PlanOps } from './types.ts';
/**
 * Camada própria das massas (plano de massa, A.4 regra 10): as linhas vêm do kernel (`massa_planta`), no estilo da categoria `mass`. Lê só as
 * massas, a vista e as opções de exibição, nunca a resolução das paredes. Com a categoria desligada ou sem kernel, sai o que `massaOps` decide.
 */
export declare function buildPlanMassa(input: PlanInput): PlanOps;
