import {
  add3,
  cross3,
  len3,
  mix3,
  norm3,
  scale3,
  sub3,
  type GeometriaMalhaVegetacao,
  type GrupoMalhaVegetacao,
  type SlotVegetacao,
  type UvRect,
  type Vec3,
} from './geradorBase.ts';

export class ConstrutorMalhaBase {
  protected readonly pos: number[] = [];
  protected readonly nrm: number[] = [];
  protected readonly uv: number[] = [];
  protected readonly ww: number[] = [];
  protected readonly bySlot = new Map<SlotVegetacao, number[]>();

  protected pushV(
    p: Vec3,
    n: Vec3,
    u: number,
    v: number,
    trunkW = -1,
    branchW = 0,
    leafW = 0,
  ): number {
    const idx = this.pos.length / 3;
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    this.uv.push(u, v);
    this.ww.push(trunkW, branchW, leafW, 0);
    return idx;
  }

  protected tri(slot: SlotVegetacao, a: number, b: number, c: number): void {
    let arr = this.bySlot.get(slot);
    if (!arr) {
      arr = [];
      this.bySlot.set(slot, arr);
    }
    arr.push(a, b, c);
  }

  addTaperedTube(
    slot: SlotVegetacao,
    pts: readonly Vec3[],
    rads: readonly number[],
    radialSegs: number,
    uvScaleU = 1.0,
    uvScaleV = 0.45,
    rootFlute = 0.0,
  ): void {
    if (pts.length < 2) return;
    const rings: number[][] = [];
    let arcV = 0;
    const prevTangent = norm3(sub3(pts[1]!, pts[0]!));
    const refUp: Vec3 = Math.abs(prevTangent[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let frameU = norm3(cross3(prevTangent, refUp));
    let frameV = norm3(cross3(prevTangent, frameU));

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      if (i > 0) arcV += len3(sub3(p, pts[i - 1]!));
      const tan =
        i === 0
          ? norm3(sub3(pts[1]!, pts[0]!))
          : i === pts.length - 1
            ? norm3(sub3(pts[i]!, pts[i - 1]!))
            : norm3(sub3(pts[i + 1]!, pts[i - 1]!));
      // Transporte paralelo livre de torção
      const proj = sub3(frameU, scale3(tan, frameU[0] * tan[0] + frameU[1] * tan[1] + frameU[2] * tan[2]));
      frameU = len3(proj) > 1e-5 ? norm3(proj) : norm3(cross3(tan, Math.abs(tan[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
      frameV = norm3(cross3(tan, frameU));

      const ring: number[] = [];
      const baseR = Math.max(rads[i]!, 0.004);
      const tAlong = i / (pts.length - 1);
      const flare = rootFlute > 0 ? rootFlute * Math.pow(Math.max(0, 1 - tAlong * 4.5), 2) : 0;

      for (let s = 0; s <= radialSegs; s++) {
        const ang = (s / radialSegs) * Math.PI * 2;
        const fluteWave = flare > 0 ? 1 + flare * (0.55 + 0.45 * Math.cos(ang * 5)) : 1;
        const r = baseR * fluteWave;
        const n = norm3(add3(scale3(frameU, Math.cos(ang)), scale3(frameV, Math.sin(ang))));
        const vp = add3(p, scale3(n, r));
        const bw = baseR < 0.085 ? Math.min(0.92, tAlong * 0.85) : 0.0;
        ring.push(this.pushV(vp, n, (s / radialSegs) * uvScaleU, arcV * uvScaleV, -1, bw, 0));
      }
      rings.push(ring);
    }

    for (let i = 0; i < rings.length - 1; i++) {
      const a = rings[i]!;
      const b = rings[i + 1]!;
      for (let s = 0; s < radialSegs; s++) {
        this.tri(slot, a[s]!, a[s + 1]!, b[s + 1]!);
        this.tri(slot, a[s]!, b[s + 1]!, b[s]!);
      }
    }
  }

  /** Cartela dobrada em V suave (duas abas em ângulo, nunca chapa plana seca). */
  addCuppedLeafCard(
    slot: SlotVegetacao,
    root: Vec3,
    dir: Vec3,
    right: Vec3,
    len: number,
    width: number,
    cupAngleRad: number,
    droopRad: number,
    crownCenter: Vec3,
    domeBlend: number,
    uvRect: UvRect = [0, 0, 1, 1],
  ): void {
    const f = norm3(dir);
    const r0 = norm3(right);
    const up0 = norm3(cross3(r0, f));
    // Inclina o eixo longitudinal para baixo/cima conforme droop
    const fwd = norm3(add3(scale3(f, Math.cos(droopRad)), scale3(up0, Math.sin(droopRad))));
    const up = norm3(cross3(r0, fwd));

    const hw = width * 0.5;
    const midFwd = scale3(fwd, len * 0.52);
    const tipFwd = add3(scale3(fwd, len), scale3(up, -len * 0.14 * Math.sign(droopRad || 1)));
    const wingLift = Math.sin(cupAngleRad) * hw;
    const wingSpan = Math.cos(cupAngleRad) * hw;

    const pB = root;
    const pML = add3(add3(root, midFwd), add3(scale3(r0, -wingSpan), scale3(up, wingLift)));
    const pMC = add3(root, midFwd);
    const pMR = add3(add3(root, midFwd), add3(scale3(r0, wingSpan), scale3(up, wingLift)));
    const pTL = add3(add3(root, tipFwd), add3(scale3(r0, -wingSpan * 0.72), scale3(up, wingLift * 0.6)));
    const pTC = add3(root, tipFwd);
    const pTR = add3(add3(root, tipFwd), add3(scale3(r0, wingSpan * 0.72), scale3(up, wingLift * 0.6)));

    const calcN = (p: Vec3, sideSign: number): Vec3 => {
      const localN = norm3(add3(up, scale3(r0, sideSign * Math.sin(cupAngleRad) * 0.6)));
      if (domeBlend <= 0) return localN;
      const dome = norm3(sub3(p, crownCenter));
      return norm3(mix3(localN, dome, domeBlend));
    };

    const [u0, v0, u1, v1] = uvRect;
    const mu = (t: number): number => u0 + (u1 - u0) * t;
    const mv = (t: number): number => v0 + (v1 - v0) * t;

    const iB = this.pushV(pB, calcN(pB, 0), mu(0.5), mv(0.02), -1, -1, 0.35);
    const iML = this.pushV(pML, calcN(pML, -1), mu(0.02), mv(0.5), -1, -1, 0.72);
    const iMC = this.pushV(pMC, calcN(pMC, 0), mu(0.5), mv(0.5), -1, -1, 0.72);
    const iMR = this.pushV(pMR, calcN(pMR, 1), mu(0.98), mv(0.5), -1, -1, 0.72);
    const iTL = this.pushV(pTL, calcN(pTL, -1), mu(0.02), mv(0.98), -1, -1, 1.0);
    const iTC = this.pushV(pTC, calcN(pTC, 0), mu(0.5), mv(0.98), -1, -1, 1.0);
    const iTR = this.pushV(pTR, calcN(pTR, 1), mu(0.98), mv(0.98), -1, -1, 1.0);

    this.tri(slot, iB, iML, iMC);
    this.tri(slot, iB, iMC, iMR);
    this.tri(slot, iML, iTL, iTC);
    this.tri(slot, iML, iTC, iMC);
    this.tri(slot, iMC, iTC, iTR);
    this.tri(slot, iMC, iTR, iMR);
  }


  build(): GeometriaMalhaVegetacao {
    const order: SlotVegetacao[] = ['casca', 'capitel', 'fruto', 'vaso', 'solo', 'folha', 'flor'];
    let totalIndices = 0;
    for (const slot of order) {
      const list = this.bySlot.get(slot);
      if (list && list.length > 0) totalIndices += list.length;
    }
    const indices = new Uint32Array(totalIndices);
    const groups: GrupoMalhaVegetacao[] = [];
    let cursor = 0;
    for (const slot of order) {
      const list = this.bySlot.get(slot);
      if (!list || list.length === 0) continue;
      const start = cursor;
      for (let i = 0; i < list.length; i++) indices[cursor++] = list[i]!;
      groups.push({ start, count: list.length, slot });
    }
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.pos.length; i += 3) {
      min[0] = Math.min(min[0], this.pos[i]!);
      min[1] = Math.min(min[1], this.pos[i + 1]!);
      min[2] = Math.min(min[2], this.pos[i + 2]!);
      max[0] = Math.max(max[0], this.pos[i]!);
      max[1] = Math.max(max[1], this.pos[i + 1]!);
      max[2] = Math.max(max[2], this.pos[i + 2]!);
    }
    if (!Number.isFinite(min[0])) {
      min[0] = min[1] = min[2] = 0;
      max[0] = max[1] = max[2] = 0;
    }
    const hSpan = Math.max(0.15, max[2] - min[2]);
    const maxR = Math.max(0.20, max[0] - min[0], max[1] - min[1]) * 0.5;
    const vCount = this.pos.length / 3;
    const windWeights = new Float32Array(vCount * 4);
    for (let i = 0; i < vCount; i++) {
      const x = this.pos[i * 3]!;
      const y = this.pos[i * 3 + 1]!;
      const z = this.pos[i * 3 + 2]!;
      const hNorm = Math.max(0, Math.min(1, (z - min[2]) / hSpan));
      const rNorm = Math.max(0, Math.min(1, Math.hypot(x, y) / maxR));
      const tw = this.ww[i * 4]!;
      const bw = this.ww[i * 4 + 1]!;
      const lw = this.ww[i * 4 + 2]!;
      windWeights[i * 4] = tw < 0 ? Math.min(0.95, hNorm * hNorm * 0.85) : tw;
      windWeights[i * 4 + 1] = bw < 0 ? Math.min(0.95, hNorm * (0.25 + 0.70 * rNorm)) : bw;
      windWeights[i * 4 + 2] = lw;
      windWeights[i * 4 + 3] = hNorm;
    }
    return {
      positions: new Float32Array(this.pos),
      normals: new Float32Array(this.nrm),
      uvs: new Float32Array(this.uv),
      windWeights,
      indices,
      groups,
      vertexCount: vCount,
      indexCount: indices.length,
      boundsMin: min,
      boundsMax: max,
    };
  }
}
