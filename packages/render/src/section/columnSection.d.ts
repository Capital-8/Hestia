import { type SectionView } from '@hestia/model';
import type { PlanDrawList } from '../plan/types.ts';
import type { SectionInput } from './build.ts';
export declare function buildColumnSectionDrawList(input: Omit<SectionInput, 'section'> & {
    view: SectionView;
}): PlanDrawList;
