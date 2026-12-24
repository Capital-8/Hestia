import type { IfcCtx } from './ifcCtx.ts';
import { StepWriter } from './ifcStep.ts';
/** Valor de uma propriedade no `IfcValue`: booleano, inteiro, real ou texto. */
export type PropValue = string | number | boolean;
/**
 * Valor com o tipo de medida IFC explícito (ex.: `IFCTHERMALTRANSMITTANCEMEASURE`). Usado quando o tipo do conjunto
 * (`IfcPropertySetTemplate`) não é o que o tipo do valor sugere: `IFCREAL` para U ou `IFCLABEL` para `Reference` falham
 * na validação de IDS. `value` é texto para `IFCIDENTIFIER` e número para os demais.
 */
export interface TypedPropValue {
    readonly ifc: 'IFCIDENTIFIER' | 'IFCREAL' | 'IFCCOUNTMEASURE' | 'IFCPOSITIVELENGTHMEASURE' | 'IFCTHERMALTRANSMITTANCEMEASURE' | 'IFCPOSITIVERATIOMEASURE' | 'IFCNORMALISEDRATIOMEASURE';
    readonly value: string | number;
}
/** Entrada de `addPropertySet`: valor simples (tipo inferido) ou com tipo de medida explícito. */
export type PropInput = PropValue | TypedPropValue;
/** `IFCPROPERTYSINGLEVALUE` com o valor no tipo IFC mais próximo (`IFCBOOLEAN`, `IFCINTEGER`, `IFCREAL` ou `IFCLABEL`). */
export declare function singleValue(w: StepWriter, name: string, value: PropInput): number;
/**
 * `IFCPROPERTYSET` com as propriedades na ordem dada e `IFCRELDEFINESBYPROPERTIES` ligando o conjunto ao objeto. O
 * GlobalId é determinístico pela `key` (`pset:wall:<id>`, `pset:door:<id>`...), então o mesmo projeto gera o mesmo texto.
 */
export declare function addPropertySet(c: IfcCtx, key: string, name: string, props: ReadonlyArray<readonly [string, PropInput]>, object: number): void;
