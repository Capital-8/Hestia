import type { Id, OpeningShape, Project } from '@hestia/model';
import type { IfcFile } from './ifc.ts';
import { type IfcStyle } from './psets.ts';
import type { StepEntity } from './step.ts';
import { type Lang } from '../i18n.ts';
/** Nome curto e estável para compor ids de tipo. */
export declare const slug: (s: string) => string;
/** O mínimo que a criação de tipos precisa do contexto da importação. */
export interface TypeCtx {
    f: IfcFile;
    p: Project;
    typeOf: Map<number, StepEntity>;
    types: Map<string, Id>;
    /** Idioma dos nomes padrão criados na importação; ausente = `'pt'`. */
    lang?: Lang;
}
/**
 * Tipo de parede por nome + espessura, com uma camada de estrutura. O IFC traz a espessura (e, quando há
 * `IfcMaterialLayerSet`, as camadas); o desenho de camadas do Hestia não é reconstruído na v1.
 */
export declare function wallType(ctx: TypeCtx, name: string, thickness: number, materialId?: Id): Id;
/** Tipo de piso, laje ou forro com uma camada de estrutura da espessura importada. */
export declare function slabLikeType(ctx: TypeCtx, kind: 'floor' | 'slab' | 'ceiling', name: string, thickness: number, materialId?: Id): Id;
/** Enum de operação de um tipo de porta/janela, procurando em todos os atributos. */
export declare function operationOf(type: StepEntity | undefined): string;
/**
 * Tipo de porta/janela: família de planta e folhas deduzidas da operação, senão o padrão do tipo. Na janela sem partição
 * definida, dois painéis que abrem (`IfcWindowPanelProperties`) contam como duas folhas.
 */
export declare function openingType(ctx: TypeCtx, filler: StepEntity, kind: 'door' | 'window', w: number, h: number, sill: number, shape?: OpeningShape): Id;
/** Material do IFC para uma cor `#rrggbb` (um por cor, reaproveitado): é o que pinta o genérico no 3D. */
/** Material do IFC para um estilo `#rrggbb` + opacidade (um por combinação, reaproveitado): pinta nativo e genérico. */
export declare function materialIdOfStyle(ctx: {
    p: Project;
}, style: IfcStyle | undefined): Id | undefined;
/** Estilo do produto IFC, criando o material correspondente no projeto. */
export declare function styleOfWithMaterial(ctx: {
    p: Project;
    typeOf: Map<number, StepEntity>;
}, f: IfcFile, e: StepEntity): IfcStyle | undefined;
/** Cor do produto IFC, criando o material correspondente no projeto (o 3D do genérica usa esse material). */
export declare function colorOfWithMaterial(ctx: {
    p: Project;
    typeOf: Map<number, StepEntity>;
}, f: IfcFile, e: StepEntity): string | undefined;
