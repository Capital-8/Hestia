import type { Ctx } from './mapping.ts';
import type { IfcFile, Pt2 } from './ifc.ts';
import type { StepEntity } from './step.ts';
/**
 * O vão do elemento (`owner`: o vazio, ou a própria esquadria sem vazio) tem contorno que não é retângulo, como um topo em
 * arco? Compara a área do contorno com a da caixa envolvente; um contorno retangular com pontos extras na reta não conta.
 */
export declare function outlineIsNotRect(f: IfcFile, owner: StepEntity): boolean;
/** Primeiro contorno externo do vão que não é retângulo (o perfil 2D, como vem do IFC), ou `null` se todos são retângulos. */
export declare function nonRectLoopOf(f: IfcFile, owner: StepEntity): Pt2[] | null;
export declare function addOpening(ctx: Ctx, filler: StepEntity, kind: 'door' | 'window'): void;
