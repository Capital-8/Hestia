import { type Id, type Lang, type Project } from '@hestia/model';
import type { DxfDocEntity } from './dxfDoc.ts';
export declare const DXF_LAYER_INCENDIO = "INCENDIO";
export declare const DXF_LAYER_INCENDIO_TEXTO = "INCENDIO_TEXTO";
export declare const DXF_LAYER_INCENDIO_CHAMADA = "INCENDIO_CHAMADA";
export interface OpcoesDxfPreventivo {
    escala?: number;
    hidden?: ReadonlySet<Id>;
    lang?: Lang;
}
/** Entidades DXF da chamada numerada e da anotação dos itens do preventivo do nível. */
export declare function dxfPreventivoEntities(p: Project, levelId: Id, opcoes?: OpcoesDxfPreventivo): DxfDocEntity[];
/** Camadas próprias usadas pelas entidades do preventivo (para a tabela LAYER). */
export declare function dxfPreventivoCamadas(entities: readonly DxfDocEntity[]): string[];
