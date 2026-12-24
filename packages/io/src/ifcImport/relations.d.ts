import type { IfcFile } from './ifc.ts';
import type { StepEntity } from './step.ts';
/** Índices de relação do arquivo: tipo, vão→parede e vão→preenchimento (porta/janela). */
export interface Relations {
    typeOf: Map<number, StepEntity>;
    hostOf: Map<number, number>;
    fillerOf: Map<number, number>;
}
/** Lê `IfcRelDefinesByType`, `IfcRelVoidsElement` e `IfcRelFillsElement` uma vez. */
export declare function readRelations(f: IfcFile): Relations;
