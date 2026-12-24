import { type Id, type Project } from '@hestia/model';
import { type SolidBatch } from './solids.ts';
/**
 * Constrói os sólidos 3D dos elementos estruturais (pilares, vigas e sapatas) do nível. A categoria de cada peça vem de
 * `categoriaDoElemento` (uma regra só, no modelo): pilar, viga e sapata têm categoria própria e não acompanham a parede
 * nem a laje no "Ocultar categoria" (adendo 2 do ADR 0060). Ocultar por elemento continua sendo o filtro `oculto`.
 */
export declare function buildStructuralSolids(p: Project, levelId: Id, oculto?: (id: Id) => boolean): SolidBatch[];
