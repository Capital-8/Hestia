import { type Id, type Project } from '@hestia/model';
export declare const DXF_LAYER_COLUMN = "PILARES";
export declare const DXF_LAYER_BEAM = "VIGAS";
export declare const DXF_LAYER_FOOTING = "FUNDACOES";
export interface DxfStructuralShape {
    layer: string;
    pts: Array<{
        x: number;
        y: number;
    }>;
    closed?: boolean;
    dashed?: boolean;
}
/**
 * Coleta polilinhas DXF de elementos estruturais (pilares, vigas e sapatas) do nível.
 * Devolve lista vazia se não houver elementos estruturais no nível.
 */
export declare function structuralDxfShapes(project: Project, levelId: Id, hidden?: ReadonlySet<Id>): DxfStructuralShape[];
