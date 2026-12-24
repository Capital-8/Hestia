import { type Cunha, type JunctionLevel, type ResolvedLevel } from '@hestia/engine';
import type { Id } from '@hestia/model';
import type { SolidBatch } from './solids.ts';
/** Prisma triangular da cunha de transição (etapa R): 2 tampas e 3 faces laterais, malha fechada. `baseZ` = cota da base da parede. */
export declare function cunhaSolid(c: Cunha, baseZ: number, materialId: Id): SolidBatch;
/** Sólidos das cunhas do nível, cada um com o material da camada principal da parede dona. */
export declare function cunhasDoNivel3d(r: ResolvedLevel, jl?: JunctionLevel): SolidBatch[];
