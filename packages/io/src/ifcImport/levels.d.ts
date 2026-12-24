import { type Id, type Project } from '@hestia/model';
import type { IfcFile } from './ifc.ts';
import { type Lang } from '../i18n.ts';
/** Nível importado: id do Hestia, cota e id da entidade `IfcBuildingStorey` de origem. */
export interface LevelRef {
    id: Id;
    elevation: number;
    storey: number;
}
/** Níveis do arquivo (do mais baixo para o mais alto); sem `IfcBuildingStorey`, infere pelas cotas dos corpos. */
export declare function readLevels(f: IfcFile, p: Project, report: {
    levels: number;
}, zs?: readonly number[], lang?: Lang): LevelRef[];
