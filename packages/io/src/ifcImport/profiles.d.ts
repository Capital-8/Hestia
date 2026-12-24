import { type IfcFile, type Pt2, unit3 } from './ifc.ts';
import { type StepEntity } from './step.ts';
/** Perfil já posicionado: anéis em planta (o primeiro é o contorno, os demais são furos). */
export interface Profile2D {
    loops: Pt2[][];
}
/**
 * Pontos de uma curva 2D do IFC. Arcos (`IfcArcIndex` e `IfcTrimmedCurve`) saem amostrados com corda de até 1 mm; o que não
 * é reconhecido devolve `null` e o sólido cai para malha/ignorado.
 */
export declare function curvePoints(f: IfcFile, curve: StepEntity | undefined, depth?: number): Pt2[] | null;
/**
 * Amostra o arco que passa por `a`, `b` e `c` (círculo pelos três pontos), com `a` e `c` nas pontas e a corda a no máximo
 * `ARC_TOLERANCE` do arco real. Pontos colineares viram reta. O arco segue para o lado em que está `b`.
 */
export declare function arcPoints(a: Pt2, b: Pt2, c: Pt2): Pt2[];
/** Anéis de um `IfcProfileDef`, já com o `Position` do perfil aplicado. */
export declare function profileLoops(f: IfcFile, profile: StepEntity | undefined): Profile2D | null;
export declare const profileUnitNormal: (a: Pt2, b: Pt2) => Pt2;
export declare const norm2: typeof unit3;
