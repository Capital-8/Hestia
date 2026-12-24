import { type IfcCtx } from './ifcCtx.ts';
import { StepWriter } from './ifcStep.ts';
export declare function faceSetOf(w: StepWriter, mesh: {
    positions: ArrayLike<number>;
    indices: ArrayLike<number>;
}, elev: number): number | null;
/** Representação do corpo em malha: `IFCSHAPEREPRESENTATION` `Tessellation` dentro de `IFCPRODUCTDEFINITIONSHAPE`. */
export declare function tessellatedShape(w: StepWriter, ctx: number, faceSet: number | readonly number[]): number;
/** Objetos genéricos do projeto, depois dos elementos nativos, contidos no pavimento pelo exportador. */
export declare function addGenerics(c: IfcCtx): void;
