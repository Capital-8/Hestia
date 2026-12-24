import { type Project } from '@hestia/model';
import { type DxfSectionMarks } from './dxf.ts';
export declare function sectionMarksDxfOf(p: Pick<Project, 'views' | 'elements' | 'sheets'>, scale: number, opts?: {
    elevationLines?: boolean;
}): DxfSectionMarks;
