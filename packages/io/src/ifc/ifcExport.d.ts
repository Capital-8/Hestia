import { type Project } from '@hestia/model';
export { avisoSemGeorreferencia } from './ifcGeorref.ts';
export { doorOperation, doorOperationOf, glazingAreaFraction, windowLeafOperation, windowOperation, windowPartition, windowPartitionOf } from './ifcOpeningTypes.ts';
import type { IfcGeometry } from './ifcTypes.ts';
import { type Lang } from '../i18n.ts';
/** Opções da exportação. A data do cabeçalho entra como texto: com a mesma data o arquivo sai igual (determinismo). */
export interface IfcExportOptions {
    /** Data e hora do cabeçalho STEP (data e hora padrão). Padrão: 1970-01-01T00:00:00. */
    timestamp?: string;
    /** Idioma dos nomes padrão gravados no arquivo; padrão `'pt'` (comportamento anterior). */
    lang?: Lang;
    /** Recebe os avisos de exportação (uma frase por ocorrência, no idioma da exportação). Ausente = nenhum aviso é coletado. */
    avisos?: string[];
}
/** Exporta o projeto como IFC4 (texto STEP): IfcProject > IfcSite > IfcBuilding > IfcBuildingStorey (um por nível) e os elementos. */
export { externalWalls } from './ifcExterior.ts';
export declare function exportIfc(p: Project, geo: IfcGeometry, opts?: IfcExportOptions): string;
