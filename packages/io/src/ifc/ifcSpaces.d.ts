import { type IfcCtx } from './ifcCtx.ts';
import type { IfcPolygon } from './ifcTypes.ts';
/** Nome do conjunto de quantitativos do ambiente (`IfcElementQuantity`), o mesmo template do IFC4. */
export declare const SPACE_QTO = "Qto_SpaceBaseQuantities";
/** Contorno resolvido do ambiente ([externo, ...furos]) como polígono IFC; vazio quando não sobra área. */
export declare function spacePolygon(polygon: ReadonlyArray<ReadonlyArray<{
    x: number;
    y: number;
}>>): IfcPolygon;
/**
 * Ambientes: um IFCSPACE por `Room`, no pavimento do nível dela, com o contorno RESOLVIDO pelo motor (circuito de paredes
 * que contém o ponto; pilares internos viram furos). O corpo é a extrusão do contorno entre a base do ambiente
 * (`heightOffset`) e o pé-direito. Ambiente sem contorno (ponto fora de circuito fechado) não sai. Os quantitativos vêm
 * do motor e ficam em `Qto_SpaceBaseQuantities` (`NetFloorArea`, `GrossFloorArea`, `Height`, `Perimeter`).
 */
export declare function addSpaces(c: IfcCtx): void;
