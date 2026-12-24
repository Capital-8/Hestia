import { type Id, type Project } from '@hestia/model';
import { type SolidBatch } from './solids.ts';
/**
 * Sólidos 3D das piscinas de um nível: caixa (fundo e paredes com espessura), capa da borda, elementos internos
 * (degraus, prainha, banco e fundo inclinado), calha da borda infinita, muro de arrimo e o corpo da água (material da
 * água do tipo). As peças vêm de `poolParts` (as mesmas do corte); aqui só se extrudam, um lote por material.
 */
export declare function buildPoolSolids(p: Project, levelId: Id, oculto?: (id: Id) => boolean): SolidBatch[];
