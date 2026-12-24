import { type ResolvedRoof } from '@hestia/engine';
import { type SolidBatch } from './solids.ts';
/**
 * Sólidos dos telhados (D2): por água e por camada, uma extrusão cujo topo segue o plano da água menos `below` e cuja
 * base está `thickness` abaixo, na vertical. Empenas não entram aqui: a parede ajusta o topo no motor.
 * Quando `r.closeStepGaps === true`, fecha os vãos de degrau (`r.stepGaps`) com o material da testeira.
 */
export declare function buildRoofSolids(roofs: ResolvedRoof[]): SolidBatch[];
