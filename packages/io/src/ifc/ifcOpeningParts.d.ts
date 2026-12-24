import type { StepWriter } from './ifcStep.ts';
import type { IfcOpeningPartGeo, IfcPolygon } from './ifcTypes.ts';
/** Retângulo da peça no plano local do vão (x = `t`, y = `s`), pronto para a extrusão vertical. */
export declare function rectOfPart(part: IfcOpeningPartGeo): IfcPolygon;
/** Id do IFCEXTRUDEDAREASOLID da peça. Peças sem `profile` mantêm exatamente o caminho retangular de antes (mesmas linhas). */
export declare function openingPartSolid(w: StepWriter, part: IfcOpeningPartGeo): number;
