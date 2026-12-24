import { type Id, type Project } from '@hestia/model';
import type { DxfPoint } from './dxf.ts';
import type { DxfPolylineEntity, DxfTextEntity } from './dxfDoc.ts';
import type { DxfHatchEntity } from './dxfHatch.ts';
/**
 * Camada dos componentes colocados no projeto (`Component`, móveis e equipamentos): o contorno em planta de cada peça
 * não vazia, unido pela pegada do componente, ou o símbolo 2D quando o conjunto de símbolos ativo tem um desenho que
 * substitui a geometria. A malha em si não entra no DXF da planta.
 */
export declare const DXF_LAYER_COMPONENTE = "COMPONENTES";
type DxfComponentHatchEntity = DxfHatchEntity & {
    points: readonly DxfPoint[];
    closed: true;
    color?: number;
};
type DxfComponentTextEntity = DxfTextEntity & {
    points: readonly DxfPoint[];
    closed: false;
    color?: number;
};
export type DxfComponentEntity = DxfPolylineEntity | DxfComponentHatchEntity | DxfComponentTextEntity;
/**
 * Entidades R2000 dos componentes do nível: uma polilinha fechada por anel da pegada (contorno e furos), na camada
 * `COMPONENTES` (`layer`), em ordem determinística de `id`. Componente cujo conjunto de símbolos ativo tem desenho de
 * planta que substitui a geometria sai com os primitivos do desenho (traços e preenchimentos na cor do traço) no lugar
 * da pegada. A cor vai na própria entidade (código 62), verde. Componente sem pegada nem desenho não desenha nada.
 * `hidden` (planta de disciplina, decisão 0060 §7): os ids ocultos na vista não saem.
 */
export declare function dxfComponentEntities(p: Project, levelId: Id, layer?: string, hidden?: ReadonlySet<Id>): DxfComponentEntity[];
export {};
