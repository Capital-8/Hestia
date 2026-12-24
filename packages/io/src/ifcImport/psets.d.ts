import type { IfcProperty } from '@hestia/model';
import type { IfcFile } from './ifc.ts';
import { type StepEntity } from './step.ts';
/**
 * Leitura das propriedades (psets/quantities) e da cor de um produto IFC.
 *
 * - `IfcRelDefinesByProperties` liga um elemento (ou o seu tipo) a `IfcPropertySet`/`IfcElementQuantity`.
 * - `IfcStyledItem` liga um item de representação a `IfcSurfaceStyle` → `IfcSurfaceStyleRendering` → `IfcColourRgb`.
 *
 * Tudo é lido uma vez por arquivo (índices em cache) e devolvido de forma determinística: nomes únicos, ordenados,
 * valores só string/número/booleano (nada de `undefined`, `NaN` ou vazio) e com teto de 200 por elemento.
 */
type Scalar = string | number | boolean;
/** Cor e opacidade de um estilo de superfície (`opacity` = 1 - Transparency do IFC). */
export interface IfcStyle {
    color: string;
    opacity: number;
}
/** Propriedades e quantitativos do elemento e do seu tipo, ordenados por nome. */
export declare function propertiesOf(f: IfcFile, product: StepEntity, type?: StepEntity): IfcProperty[];
/**
 * Valor de uma propriedade de um conjunto ligado ao próprio tipo (`HasPropertySets` do `IfcTypeObject`, que não passa
 * por `IfcRelDefinesByProperties`). `undefined` quando o tipo não traz o conjunto ou a propriedade, ou ela é vazia.
 */
export declare function typePropertyOf(f: IfcFile, type: StepEntity, pset: string, name: string): Scalar | undefined;
/**
 * Definições de propriedade ligadas ao elemento (`IfcRelDefinesByProperties`) e ao tipo (relações e `HasPropertySets`),
 * sem repetição e na ordem em que aparecem: o elemento vem antes do tipo.
 */
export declare function propertyDefsOf(f: IfcFile, product: StepEntity, type?: StepEntity): StepEntity[];
/**
 * Valor de uma propriedade de um conjunto escolhido pelo nome (`Pset_WindowCommon`...), no elemento ou no tipo. Ao
 * contrário de `propertiesOf`, não se perde quando outro conjunto traz o mesmo nome. `undefined` se ausente ou vazia.
 */
export declare function psetValueOf(f: IfcFile, product: StepEntity, type: StepEntity | undefined, pset: string, name: string): Scalar | undefined;
/** Cor do elemento; sem estilo próprio, tenta a do tipo (a do item vence). */
/** Estilo do elemento; sem estilo próprio, tenta a do tipo (a do item vence). */
export declare function styleOf(f: IfcFile, product: StepEntity, type?: StepEntity): IfcStyle | undefined;
/** Cor do elemento (sem opacidade), para compatibilidade com quem só precisa do `#rrggbb`. */
export declare function colorOf(f: IfcFile, product: StepEntity, type?: StepEntity): string | undefined;
export {};
