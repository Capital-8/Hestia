import { type IfcCtx } from './ifcCtx.ts';
import type { IfcGeometry } from './ifcTypes.ts';
/** Classe STEP de `IfcPhysicalSimpleQuantity` que escreve cada medida. */
type Quantity = [kind: 'length' | 'area' | 'volume' | 'count', name: string, value: number];
/** `IFCELEMENTQUANTITY` (`Qto_*BaseQuantities`) com as quantidades finitas, ligado ao elemento por `IFCRELDEFINESBYPROPERTIES`. */
export declare function addSet(c: IfcCtx, key: string, setName: string, objectId: number, quantities: readonly Quantity[]): void;
/**
 * Quantitativos dos elementos já escritos, SEMPRE os do MOTOR (nunca medidos na malha): paredes (`quantifyLevel`),
 * pisos (`quantifyFloors`), lajes (`quantifySlabs`), forros (`quantifyCeilings`), telhados (`quantifyRoofs`) e escadas
 * (`stairQuantities`). Cada conjunto sai como `Qto_*BaseQuantities` ligado ao elemento por `IFCRELDEFINESBYPROPERTIES`,
 * com GlobalId `qto:<tipo>:<id>`. Só entra a quantidade que o motor tem: valor ausente não é inventado.
 *
 * Deve ser chamado DEPOIS dos elementos: o vínculo acha o `#n` pelo GlobalId já escrito. Ambiente fica em `addSpaces`
 * (`Qto_SpaceBaseQuantities`). Forro só recebe quantitativos quando lane de forro já escreveu `IFCCOVERING`.
 */
export declare function addQuantities(c: IfcCtx, geo: IfcGeometry): void;
export {};
