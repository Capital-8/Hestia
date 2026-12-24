import { type TipoGuardaCorpo } from '@hestia/model';
import { type IfcCtx } from './ifcCtx.ts';
import type { IfcGeometry } from './ifcTypes.ts';
/**
 * Guarda-corpo no IFC4 (ADR 0055 §7.2): um `IFCRAILING` por guarda-corpo, contido no pavimento, agregando uma entidade por
 * grupo de malha do kernel (papel + material). A geometria é a da consulta `guarda_malha`, em `IFCTRIANGULATEDFACESET`.
 */
/** `IfcRailingTypeEnum` pela composição do tipo (ADR §7.2), quando `tipo.ifcPredefinido` é nulo. */
export declare function railingKindOf(tipo: TipoGuardaCorpo): NonNullable<TipoGuardaCorpo['ifcPredefinido']>;
/** Guarda-corpos do projeto com malha em `geo.railings`; chamar depois de `addStairs`/`addRamps` (para achar o hospedeiro). */
export declare function addRailings(c: IfcCtx, geo: IfcGeometry): void;
