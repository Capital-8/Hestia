import type { IfcProperty } from '@hestia/model';
import type { Body } from './geometry.ts';
import type { IfcFile } from './ifc.ts';
import type { Ctx } from './mapping.ts';
import type { StepEntity } from './step.ts';
export declare const guid: (f: IfcFile, e: StepEntity | undefined) => string;
/** Campo opcional `ifcProperties`: só entra no elemento quando há propriedade lida (instância + tipo). */
export declare function psetOf(ctx: Ctx, e: StepEntity): {
    ifcProperties?: IfcProperty[];
};
/** Soma ao relatório os itens de geometria que o leitor não representou (corte, extrusão inclinada...). */
export declare function noteGeometry(ctx: Ctx, body: Body | null): void;
