import { type Id, type Project } from '@hestia/model';
import type { DxfPolylineEntity } from './dxfDoc.ts';
/**
 * Camada dos objetos importados de outro programa e sem equivalente nativo (`Generic`, `kind: 'generic'`): vigas, pilares,
 * mobiliário, MEP... O que sai é só o contorno em planta (`outline`, o hull da malha); a malha em si não entra no DXF.
 */
export declare const DXF_LAYER_GENERIC = "IMPORTADO";
/**
 * Entidades R2000 de cada `Generic` do nível que tem `outline` em planta: uma polilinha fechada por objeto, na camada
 * `IMPORTADO` (`layer`), em ordem determinística de `id`. A cor vai na própria entidade (código 62), cinza; a camada entra
 * na tabela LAYER com o padrão do escritor. Outline com menos de 3 pontos não desenha nada. Sem genéricos: lista vazia.
 * `hidden` (planta de disciplina, decisão 0060 §7): os ids ocultos na vista não saem.
 */
export declare function dxfGenericEntities(p: Project, levelId: Id, layer?: string, hidden?: ReadonlySet<Id>): DxfPolylineEntity[];
