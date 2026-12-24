import { type IfcCtx } from './ifcCtx.ts';
import type { IfcCurtainGeo, IfcGeometry, IfcWallGeo } from './ifcTypes.ts';
/**
 * Paredes cortina resolvidas pelo kernel: `IFCCURTAINWALL` contido no pavimento, com as peças agregadas e as relações de tipo. Chamar depois dos
 * pavimentos e antes de `addQuantities`. Sem cortina resolvida, não escreve nada.
 */
export declare function addCurtainWalls(c: IfcCtx, geo: IfcCurtainGeo): void;
/** Aviso de exportação: a cortina sem geometria do kernel saiu como parede genérica (`IFCWALL`). */
export declare function avisoCortinaSemKernel(c: IfcCtx, nome: string): void;
/** Contorno das cortinas do kernel para decidir a face externa: as paredes comuns e as cortinas entram juntas no teste de vizinhança. */
export declare const footprintsDaCortina: (geo: IfcGeometry) => IfcWallGeo[];
