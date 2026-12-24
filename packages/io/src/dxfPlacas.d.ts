import { type Id, type Lang, type ModoPlantaPlaca, type Project } from '@hestia/model';
import type { DxfDocEntity } from './dxfDoc.ts';
export declare const DXF_LAYER_PLACAS = "PLACAS";
export declare const DXF_LAYER_PLACAS_TEXTO = "PLACAS_TEXTO";
export declare const DXF_LAYER_PLACAS_CHAMADA = "PLACAS_CHAMADA";
export interface OpcoesDxfPlacas {
    /** Denominador da escala da planta (100 = 1:100): o tamanho de papel fixo vira tamanho de modelo. */
    escala?: number;
    modo?: ModoPlantaPlaca;
    hidden?: ReadonlySet<Id>;
    lang?: Lang;
}
/** Entidades DXF das placas do nível (polilinhas e textos nas camadas próprias). Sem placas: lista vazia. */
export declare function dxfPlacaEntities(p: Project, levelId: Id, opcoes?: OpcoesDxfPlacas): DxfDocEntity[];
/** Camadas próprias usadas pelas entidades das placas (para a tabela LAYER). */
export declare function dxfPlacaCamadas(entities: readonly DxfDocEntity[]): string[];
