import type { Id, Project } from '@hestia/model';
import type { LabelOp } from './types.ts';
/**
 * Depuração de junção (G6): em cada extremidade com junção, uma etiqueta com a letra do tipo (B, E; T, X ou ★ nó;
 * N para "não unir") e a ordem de criação da parede dominante. Em par, domina a mais antiga, salvo `flip`.
 * Em T, domina a parede atravessada. Em nó de três ou mais, mostra a mais antiga do grupo.
 */
export declare function joinDebugLabels(p: Project, levelId: Id): LabelOp[];
