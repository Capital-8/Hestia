import { type IfcCtx } from './ifcCtx.ts';
import type { IfcGeometry } from './ifcTypes.ts';
/** Massas do projeto com malha em `geo.masses`; as demais (sem kernel ou recusadas por ele) não saem e ganham um aviso por massa. */
export declare function addMasses(c: IfcCtx, geo: IfcGeometry): void;
