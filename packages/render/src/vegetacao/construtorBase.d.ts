import { type GeometriaMalhaVegetacao, type SlotVegetacao, type UvRect, type Vec3 } from './geradorBase.ts';
export declare class ConstrutorMalhaBase {
    protected readonly pos: number[];
    protected readonly nrm: number[];
    protected readonly uv: number[];
    protected readonly ww: number[];
    protected readonly bySlot: Map<SlotVegetacao, number[]>;
    protected pushV(p: Vec3, n: Vec3, u: number, v: number, trunkW?: number, branchW?: number, leafW?: number): number;
    protected tri(slot: SlotVegetacao, a: number, b: number, c: number): void;
    addTaperedTube(slot: SlotVegetacao, pts: readonly Vec3[], rads: readonly number[], radialSegs: number, uvScaleU?: number, uvScaleV?: number, rootFlute?: number): void;
    /** Cartela dobrada em V suave (duas abas em ângulo, nunca chapa plana seca). */
    addCuppedLeafCard(slot: SlotVegetacao, root: Vec3, dir: Vec3, right: Vec3, len: number, width: number, cupAngleRad: number, droopRad: number, crownCenter: Vec3, domeBlend: number, uvRect?: UvRect): void;
    build(): GeometriaMalhaVegetacao;
}
