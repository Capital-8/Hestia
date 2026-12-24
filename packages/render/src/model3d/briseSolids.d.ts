import { type Id, type Project } from '@hestia/model';
import { type SolidBatch } from './solids.ts';
/** Sólidos 3D dos brises de um nível: cada ripa e montante é extrudado verticalmente no material da parte. */
export declare function buildBriseSolids(p: Project, levelId: Id, oculto?: (id: Id) => boolean): SolidBatch[];
