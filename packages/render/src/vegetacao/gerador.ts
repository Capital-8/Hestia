import {
  obterEspecieVegetacao,
  fatoresDeIdade,
  type EspecieVegetacao,
  type IdadeVegetacao,
} from './catalogo.ts';

export type SlotVegetacao = 'casca' | 'folha' | 'flor' | 'capitel' | 'fruto' | 'vaso' | 'solo';

export interface GrupoMalhaVegetacao {
  readonly start: number;
  readonly count: number;
  readonly slot: SlotVegetacao;
}

export interface GeometriaMalhaVegetacao {
  readonly positions: Float32Array;
  readonly normals: Float32Array;
  readonly uvs: Float32Array;
  readonly windWeights: Float32Array;
  readonly indices: Uint32Array;
  readonly groups: GrupoMalhaVegetacao[];
  readonly vertexCount: number;
  readonly indexCount: number;
  readonly boundsMin: [number, number, number];
  readonly boundsMax: [number, number, number];
}

export interface MalhaVegetacaoCompleta {
  readonly especieId: string;
  readonly variacao: number;
  readonly idade: IdadeVegetacao;
  readonly alturaM: number;
  readonly diametroCopaM: number;
  readonly lod0: GeometriaMalhaVegetacao;
  readonly lod1: GeometriaMalhaVegetacao;
  readonly lod2: GeometriaMalhaVegetacao;
}

export interface OpcoesGeracaoVegetacao {
  readonly especieId: string;
  readonly idade?: IdadeVegetacao;
  readonly alturaM?: number;
  readonly diametroCopaM?: number;
  readonly variacao?: number;
  readonly floracao?: number;
}

type Vec3 = [number, number, number];

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function add3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
function sub3(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
function scale3(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function cross3(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function len3(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
function norm3(a: Vec3): Vec3 {
  const l = len3(a);
  return l > 1e-6 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 0, 1];
}
function mix3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] * (1 - t) + b[0] * t, a[1] * (1 - t) + b[1] * t, a[2] * (1 - t) + b[2] * t];
}

/** Subdivide pontos e raios por Catmull-Rom para eliminar quinas secas em troncos e galhos. */
function sampleCurve(pts: readonly Vec3[], rads: readonly number[], segsPerSpan: number): { pts: Vec3[]; rads: number[] } {
  if (pts.length < 2 || segsPerSpan <= 1) {
    return { pts: [...pts], rads: [...rads] };
  }
  const outPts: Vec3[] = [];
  const outRads: number[] = [];
  const n = pts.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(n - 1, i + 2)];
    const r1 = rads[i];
    const r2 = rads[i + 1];
    const steps = i === n - 2 ? segsPerSpan : segsPerSpan - 1;
    for (let s = 0; s <= steps; s++) {
      const t = s / segsPerSpan;
      const t2 = t * t;
      const t3 = t2 * t;
      const x =
        0.5 *
        (2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
      const y =
        0.5 *
        (2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
      const z =
        0.5 *
        (2 * p1[2] +
          (-p0[2] + p2[2]) * t +
          (2 * p0[2] - 5 * p1[2] + 4 * p2[2] - p3[2]) * t2 +
          (-p0[2] + 3 * p1[2] - 3 * p2[2] + p3[2]) * t3);
      outPts.push([x, y, z]);
      outRads.push(r1 * (1 - t) + r2 * t);
    }
  }
  return { pts: outPts, rads: outRads };
}

function hashSeed(id: string, variacao: number, lod: number): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= (variacao & 7) * 374761393 + lod * 668265263;
  return h >>> 0;
}

export type UvRect = readonly [number, number, number, number];

const QUAD_ATLAS_RECTS: readonly UvRect[] = [
  [0.005, 0.005, 0.495, 0.495],
  [0.505, 0.005, 0.995, 0.495],
  [0.005, 0.505, 0.495, 0.995],
  [0.505, 0.505, 0.995, 0.995],
];

function pickQuadUvRect(rng: () => number): UvRect {
  const r = rng();
  if (r < 0.35) return QUAD_ATLAS_RECTS[0];
  if (r < 0.70) return QUAD_ATLAS_RECTS[1];
  if (r < 0.90) return QUAD_ATLAS_RECTS[2];
  return QUAD_ATLAS_RECTS[3];
}

class ConstrutorMalha {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly uv: number[] = [];
  private readonly ww: number[] = [];
  private readonly bySlot = new Map<SlotVegetacao, number[]>();

  private pushV(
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

  private tri(slot: SlotVegetacao, a: number, b: number, c: number): void {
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
    let prevTangent = norm3(sub3(pts[1], pts[0]));
    let refUp: Vec3 = Math.abs(prevTangent[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let frameU = norm3(cross3(prevTangent, refUp));
    let frameV = norm3(cross3(prevTangent, frameU));

    for (let i = 0; i < pts.length; i++) {
      const p = pts[i];
      if (i > 0) arcV += len3(sub3(p, pts[i - 1]));
      const tan =
        i === 0
          ? norm3(sub3(pts[1], pts[0]))
          : i === pts.length - 1
            ? norm3(sub3(pts[i], pts[i - 1]))
            : norm3(sub3(pts[i + 1], pts[i - 1]));
      // Transporte paralelo livre de torção
      const proj = sub3(frameU, scale3(tan, frameU[0] * tan[0] + frameU[1] * tan[1] + frameU[2] * tan[2]));
      frameU = len3(proj) > 1e-5 ? norm3(proj) : norm3(cross3(tan, Math.abs(tan[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0]));
      frameV = norm3(cross3(tan, frameU));

      const ring: number[] = [];
      const baseR = Math.max(rads[i], 0.004);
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
      const a = rings[i];
      const b = rings[i + 1];
      for (let s = 0; s < radialSegs; s++) {
        this.tri(slot, a[s], a[s + 1], b[s + 1]);
        this.tri(slot, a[s], b[s + 1], b[s]);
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

  /** Flor 3D tubular em trombeta com 5 pétalas recortadas e garganta profunda (Ipê-amarelo). */
  addTrumpetBlossom(
    slot: SlotVegetacao,
    origin: Vec3,
    dir: Vec3,
    scale: number,
    detail: 0 | 1 | 2,
    crownCenter: Vec3,
  ): void {
    const f = norm3(dir);
    const ref: Vec3 = Math.abs(f[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const r0 = norm3(cross3(f, ref));
    const u0 = norm3(cross3(r0, f));
    const blendN = (p: Vec3, ln: Vec3): Vec3 => norm3(mix3(ln, norm3(sub3(p, crownCenter)), 0.42));

    if (detail === 2) {
      const iBase = this.pushV(origin, blendN(origin, scale3(f, -1)), 0.5, 0.05, -1, -1, 0.65);
      const tips: number[] = [];
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const radDir = add3(scale3(r0, Math.cos(a)), scale3(u0, Math.sin(a)));
        const p = add3(origin, add3(scale3(f, 0.052 * scale), scale3(radDir, 0.044 * scale)));
        tips.push(this.pushV(p, blendN(p, add3(f, scale3(radDir, 0.4))), i / 5, 0.95, -1, -1, 1.0));
      }
      for (let i = 0; i < 5; i++) {
        this.tri(slot, iBase, tips[i], tips[(i + 1) % 5]);
      }
      return;
    }

    const baseRing: number[] = [];
    const midRing: number[] = [];
    for (let s = 0; s <= 5; s++) {
      const a = (s / 5) * Math.PI * 2;
      const radDir = add3(scale3(r0, Math.cos(a)), scale3(u0, Math.sin(a)));
      const pb = add3(origin, scale3(radDir, 0.0055 * scale));
      const pm = add3(origin, add3(scale3(f, 0.026 * scale), scale3(radDir, 0.017 * scale)));
      baseRing.push(this.pushV(pb, blendN(pb, radDir), s / 5, 0.04, -1, -1, 0.45));
      midRing.push(this.pushV(pm, blendN(pm, add3(scale3(radDir, 0.8), scale3(f, 0.35))), s / 5, 0.34, -1, -1, 0.72));
    }
    for (let i = 0; i < 5; i++) {
      this.tri(slot, baseRing[i], baseRing[i + 1], midRing[i + 1]);
      this.tri(slot, baseRing[i], midRing[i + 1], midRing[i]);
    }

    if (detail === 1) {
      const topRing: number[] = [];
      for (let s = 0; s <= 5; s++) {
        const a = (s / 5) * Math.PI * 2;
        const radDir = add3(scale3(r0, Math.cos(a)), scale3(u0, Math.sin(a)));
        const pt = add3(origin, add3(scale3(f, 0.056 * scale), scale3(radDir, 0.042 * scale)));
        topRing.push(this.pushV(pt, blendN(pt, add3(f, scale3(radDir, 0.45))), s / 5, 0.96, -1, -1, 1.0));
      }
      for (let i = 0; i < 5; i++) {
        this.tri(slot, midRing[i], midRing[i + 1], topRing[i + 1]);
        this.tri(slot, midRing[i], topRing[i + 1], topRing[i]);
      }
      return;
    }

    // LOD0: 10 pontos externos formando 5 pétalas amplas arredondadas com recorte entre lobos
    const outerRing: number[] = [];
    for (let k = 0; k <= 10; k++) {
      const isPeak = k % 2 === 1;
      const a = (k / 10) * Math.PI * 2;
      const radDir = add3(scale3(r0, Math.cos(a)), scale3(u0, Math.sin(a)));
      const rOut = (isPeak ? 0.045 : 0.023) * scale;
      const fOut = (isPeak ? 0.058 : 0.046) * scale;
      const vOut = isPeak ? 0.98 : 0.56;
      const po = add3(origin, add3(scale3(f, fOut), scale3(radDir, rOut)));
      const nOut = blendN(po, add3(scale3(f, isPeak ? 0.78 : 0.65), scale3(radDir, isPeak ? 0.52 : 0.70)));
      outerRing.push(this.pushV(po, nOut, k / 10, vOut, -1, -1, 1.0));
    }
    for (let i = 0; i < 5; i++) {
      const m0 = midRing[i];
      const m1 = midRing[i + 1];
      const o0 = outerRing[i * 2];
      const oP = outerRing[i * 2 + 1];
      const o1 = outerRing[i * 2 + 2];
      this.tri(slot, m0, o0, oP);
      this.tri(slot, m0, oP, m1);
      this.tri(slot, m1, oP, o1);
    }
  }

  /** Fronde 3D plumosa multi-plano: ráquis cônica arqueada horizontalmente (8–10 m de copa) + folíolos separados em 3 planos. */
  addPlumosePalmFrond(
    rachisSlot: SlotVegetacao,
    leafSlot: SlotVegetacao,
    origin: Vec3,
    yaw: number,
    riseM: number,
    length: number,
    width: number,
    dropM: number,
    rachisSegs: number,
    stations: number,
    twist: number,
    rng: () => number,
  ): void {
    const dirHoriz: Vec3 = [Math.cos(yaw), Math.sin(yaw), 0];
    const side0: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
    const rachisPts: Vec3[] = [];
    const rachisRads: number[] = [];
    for (let i = 0; i <= rachisSegs; i++) {
      const t = i / rachisSegs;
      // Alcance horizontal amplo (4,5-5,2 m -> copa 9-10 m) curvando suavemente nas pontas
      const horizDist = length * (t * (1.0 - 0.04 * t));
      const zArc = riseM * Math.sin(t * Math.PI * 0.62) - dropM * Math.pow(t, 2.2);
      rachisPts.push([
        origin[0] + dirHoriz[0] * horizDist,
        origin[1] + dirHoriz[1] * horizDist,
        origin[2] + zArc,
      ]);
      rachisRads.push(Math.max(0.008, 0.044 * (1 - 0.80 * t)));
    }
    this.addTaperedTube(rachisSlot, rachisPts, rachisRads, rachisSegs >= 7 ? 5 : 3, 1.0, 0.8);

    const planes = [0.68, 0.08, -0.58]; // 3 planos reais (superior, lateral e pendente)
    for (let k = 0; k < stations; k++) {
      const t = 0.08 + 0.88 * (k / Math.max(1, stations - 1));
      const idxF = t * rachisSegs;
      const idx0 = Math.min(rachisSegs - 1, Math.floor(idxF));
      const frac = idxF - idx0;
      const pt = mix3(rachisPts[idx0], rachisPts[idx0 + 1], frac);
      const fwdR = norm3(sub3(rachisPts[idx0 + 1], rachisPts[idx0]));
      const env = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.96);
      const fanLen = width * (0.48 + 0.68 * env);
      const fanWid = fanLen * 0.82;
      const roll = twist * t;
      const sideRot = norm3([side0[0] * Math.cos(roll), side0[1] * Math.cos(roll), Math.sin(roll)]);
      const upR = norm3(cross3(fwdR, sideRot));

      for (const side of [-1, 1] as const) {
        for (let pIdx = 0; pIdx < planes.length; pIdx++) {
          if (stations <= 5 && pIdx === 1) continue;
          const elev = planes[pIdx] + (rng() - 0.5) * 0.14;
          const sweepDir = norm3(
            add3(
              add3(scale3(sideRot, side * Math.cos(elev)), scale3(upR, Math.sin(elev))),
              scale3(fwdR, 0.34 + 0.18 * rng()),
            ),
          );
          const cardRight = norm3(add3(scale3(fwdR, 0.92), scale3(upR, side * 0.18 * (pIdx - 1))));
          this.addCuppedLeafCard(
            leafSlot,
            add3(pt, scale3(sideRot, side * rachisRads[idx0] * 0.6)),
            sweepDir,
            cardRight,
            fanLen * (0.90 + 0.22 * rng()),
            fanWid * (0.92 + 0.18 * rng()),
            0.14 + rng() * 0.08,
            0.16 + Math.max(0, -planes[pIdx]) * 0.26,
            origin,
            0.18,
            pickQuadUvRect(rng),
          );
        }
      }
    }
  }

  /** Fronde arqueada 3D de palmeira em perfil em V invertido com caimento progressivo. */
  addArchedPalmFrond(
    slot: SlotVegetacao,
    origin: Vec3,
    yaw: number,
    pitchStart: number,
    length: number,
    width: number,
    archDrop: number,
    segs: number,
    twist: number,
  ): void {
    const dirHoriz: Vec3 = [Math.cos(yaw), Math.sin(yaw), 0];
    const side0: Vec3 = [-Math.sin(yaw), Math.cos(yaw), 0];
    const rows: [number, number, number][] = [];

    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      // Trajetória parabólica natural: sobe no pitchStart e arqueia suavemente para baixo
      const horizDist = length * (t - 0.1 * t * t);
      const zArc = length * (Math.tan(pitchStart) * t - archDrop * t * t);
      const center: Vec3 = [
        origin[0] + dirHoriz[0] * horizDist,
        origin[1] + dirHoriz[1] * horizDist,
        origin[2] + zArc,
      ];
      const hw = width * 0.5 * (0.28 + 0.72 * Math.sin(Math.pow(t, 0.72) * Math.PI * 0.96));
      const vFold = hw * 0.28;
      const roll = twist * t;
      const side = norm3([
        side0[0] * Math.cos(roll),
        side0[1] * Math.cos(roll),
        Math.sin(roll),
      ]);
      const upVec = norm3([-dirHoriz[0] * zArc * 0.35, -dirHoriz[1] * zArc * 0.35, 1]);

      const pL = add3(center, add3(scale3(side, -hw), scale3(upVec, -vFold)));
      const pR = add3(center, add3(scale3(side, hw), scale3(upVec, -vFold)));
      const nL = norm3(add3(upVec, scale3(side, -0.35)));
      const nC = upVec;
      const nR = norm3(add3(upVec, scale3(side, 0.35)));

      const iL = this.pushV(pL, nL, 0.0, t, -1, Math.min(0.92, t * 0.85), Math.min(0.95, 0.25 + 0.70 * t));
      const iC = this.pushV(center, nC, 0.5, t, -1, Math.min(0.92, t * 0.85), Math.min(0.95, 0.20 + 0.65 * t));
      const iR = this.pushV(pR, nR, 1.0, t, -1, Math.min(0.92, t * 0.85), Math.min(0.95, 0.25 + 0.70 * t));
      rows.push([iL, iC, iR]);
    }

    for (let i = 0; i < segs; i++) {
      const a = rows[i];
      const b = rows[i + 1];
      this.tri(slot, a[0], b[0], b[1]);
      this.tri(slot, a[0], b[1], a[1]);
      this.tri(slot, a[1], b[1], b[2]);
      this.tri(slot, a[1], b[2], a[2]);
    }
  }

  addLathePot(slotVaso: SlotVegetacao, slotSolo: SlotVegetacao, rBase: number, rTop: number, hPot: number, segs: number): void {
    const profile: [number, number][] = [
      [rBase * 0.85, 0],
      [rBase, 0.02],
      [rTop * 0.96, hPot * 0.86],
      [rTop * 1.06, hPot * 0.90],
      [rTop * 1.06, hPot],
      [rTop * 0.90, hPot],
      [rTop * 0.88, hPot * 0.85],
    ];
    const rings: number[][] = [];
    for (let p = 0; p < profile.length; p++) {
      const [r, z] = profile[p];
      const ring: number[] = [];
      const prev = profile[Math.max(0, p - 1)];
      const next = profile[Math.min(profile.length - 1, p + 1)];
      const dr = next[0] - prev[0];
      const dz = next[1] - prev[1];
      for (let s = 0; s <= segs; s++) {
        const a = (s / segs) * Math.PI * 2;
        const n = norm3([Math.cos(a) * dz, Math.sin(a) * dz, -dr]);
        ring.push(this.pushV([Math.cos(a) * r, Math.sin(a) * r, z], n, s / segs, p / (profile.length - 1), 0, 0, 0));
      }
      rings.push(ring);
    }
    for (let p = 0; p < rings.length - 1; p++) {
      for (let s = 0; s < segs; s++) {
        this.tri(slotVaso, rings[p][s], rings[p][s + 1], rings[p + 1][s + 1]);
        this.tri(slotVaso, rings[p][s], rings[p + 1][s + 1], rings[p + 1][s]);
      }
    }
    // Disco de terra interna
    const zSoil = hPot * 0.86;
    const rSoil = rTop * 0.89;
    const center = this.pushV([0, 0, zSoil], [0, 0, 1], 0.5, 0.5, 0, 0, 0);
    const soilRing: number[] = [];
    for (let s = 0; s <= segs; s++) {
      const a = (s / segs) * Math.PI * 2;
      soilRing.push(this.pushV([Math.cos(a) * rSoil, Math.sin(a) * rSoil, zSoil], [0, 0, 1], 0.5 + 0.5 * Math.cos(a), 0.5 + 0.5 * Math.sin(a), 0, 0, 0));
    }
    for (let s = 0; s < segs; s++) {
      this.tri(slotSolo, center, soilRing[s], soilRing[s + 1]);
    }
  }

  addIcoSphereDot(slot: SlotVegetacao, center: Vec3, radius: number): void {
    const pts: Vec3[] = [
      [0, 0, 1],
      [0.894, 0, 0.447],
      [0.276, 0.851, 0.447],
      [-0.724, 0.526, 0.447],
      [-0.724, -0.526, 0.447],
      [0.276, -0.851, 0.447],
      [0, 0, -1],
    ];
    const base = pts.map((p) => this.pushV(add3(center, scale3(p, radius)), p, 0.5, 0.5));
    for (let i = 1; i <= 5; i++) {
      const next = i === 5 ? 1 : i + 1;
      this.tri(slot, base[0], base[i], base[next]);
      this.tri(slot, base[6], base[next], base[i]);
    }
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
      for (let i = 0; i < list.length; i++) indices[cursor++] = list[i];
      groups.push({ start, count: list.length, slot });
    }
    const min: [number, number, number] = [Infinity, Infinity, Infinity];
    const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.pos.length; i += 3) {
      min[0] = Math.min(min[0], this.pos[i]);
      min[1] = Math.min(min[1], this.pos[i + 1]);
      min[2] = Math.min(min[2], this.pos[i + 2]);
      max[0] = Math.max(max[0], this.pos[i]);
      max[1] = Math.max(max[1], this.pos[i + 1]);
      max[2] = Math.max(max[2], this.pos[i + 2]);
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
      const x = this.pos[i * 3];
      const y = this.pos[i * 3 + 1];
      const z = this.pos[i * 3 + 2];
      const hNorm = Math.max(0, Math.min(1, (z - min[2]) / hSpan));
      const rNorm = Math.max(0, Math.min(1, Math.hypot(x, y) / maxR));
      const tw = this.ww[i * 4];
      const bw = this.ww[i * 4 + 1];
      const lw = this.ww[i * 4 + 2];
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

function addSprayCluster(
  builder: ConstrutorMalha,
  slot: SlotVegetacao,
  tip: Vec3,
  branchDir: Vec3,
  crownCenter: Vec3,
  cardLen: number,
  cardWid: number,
  cardsCount: number,
  rng: () => number,
  domeBlend = 0.65,
  scatterR = 0.0,
  useQuadAtlas = false,
): void {
  const b = norm3(branchDir);
  for (let c = 0; c < cardsCount; c++) {
    const yaw = (c / cardsCount) * Math.PI * 2 + (rng() - 0.5) * 0.65;
    const tilt = -0.14 + rng() * 0.92;
    const dir: Vec3 = norm3([
      Math.cos(yaw) * Math.cos(tilt) + b[0] * 0.28,
      Math.sin(yaw) * Math.cos(tilt) + b[1] * 0.28,
      Math.sin(tilt) + b[2] * 0.22,
    ]);
    const right = norm3(cross3(dir, [0, 0, 1]));
    const rightEff = len3(right) > 1e-4 ? right : ([1, 0, 0] as Vec3);
    const rollAng = (rng() - 0.5) * 0.9;
    const rotRight = norm3(add3(scale3(rightEff, Math.cos(rollAng)), scale3(cross3(dir, rightEff), Math.sin(rollAng))));
    const jr = scatterR > 0 ? (rng() - 0.5) * scatterR : 0;
    const ja = rng() * Math.PI * 2;
    const centerShift: Vec3 = [Math.cos(ja) * jr, Math.sin(ja) * jr, (rng() - 0.45) * scatterR * 0.6];
    const offset = add3(scale3(dir, -cardLen * (0.14 + rng() * 0.14)), centerShift);
    const scale = 0.84 + rng() * 0.38;
    const uvRect: UvRect = useQuadAtlas && slot === 'folha' ? pickQuadUvRect(rng) : [0, 0, 1, 1];
    builder.addCuppedLeafCard(
      slot,
      add3(tip, offset),
      dir,
      rotRight,
      cardLen * scale,
      cardWid * scale,
      0.34 + rng() * 0.22,
      -0.28 + rng() * 0.42,
      crownCenter,
      domeBlend,
      uvRect,
    );
  }
}

/** Cacho terminal volumoso de flores 3D individuais em trombeta (Ipê-amarelo). */
function addTrumpetFlowerCacho(
  builder: ConstrutorMalha,
  center: Vec3,
  axis: Vec3,
  crownCenter: Vec3,
  nFlores: number,
  radius: number,
  detail: 0 | 1 | 2,
  rng: () => number,
): void {
  const ax = norm3(axis);
  for (let i = 0; i < nFlores; i++) {
    const f = (i + 0.5) / nFlores;
    const phi = i * 2.399963 + (rng() - 0.5) * 0.45;
    const cosTh = Math.max(-0.35, 1.0 - 1.38 * f);
    const sinTh = Math.sqrt(Math.max(0, 1.0 - cosTh * cosTh));
    const radialDir: Vec3 = [Math.cos(phi) * sinTh, Math.sin(phi) * sinTh, cosTh];
    const dir = norm3(mix3(radialDir, ax, 0.25));
    const ref: Vec3 = Math.abs(dir[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    const side = norm3(cross3(dir, ref));
    const baseOff = add3(scale3(dir, radius * (0.18 + 0.62 * Math.sqrt(f))), scale3(side, (rng() - 0.5) * radius * 0.45));
    const bOrigin = add3(center, baseOff);
    const flowerScale = detail === 2 ? 4.2 + rng() * 0.9 : detail === 1 ? 2.5 + rng() * 0.6 : 1.85 + rng() * 0.55;
    builder.addTrumpetBlossom('flor', bOrigin, dir, flowerScale, detail, crownCenter);
  }
}

function buildArvoreLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  const skelRng = mulberry32(hashSeed(sp.id, variacao, 0));
  const rng = mulberry32(hashSeed(sp.id, variacao, lod));
  const builder = new ConstrutorMalha();
  const R = D * 0.5;
  const trunkR = sp.troncoDiametroM * 0.5 * Math.pow(H / sp.alturaPadraoM, 0.85);
  const crownCenter: Vec3 = [0, 0, H * 0.64];
  const isJabu = sp.id === 'jabuticabeira';
  const isIpe = sp.id === 'ipe_amarelo' || sp.id === 'ipe_roxo';
  const isIpeAmarelo = sp.id === 'ipe_amarelo';
  const useQuadAtlas = isIpe;

  // Todos os LODs compartilham o mesmo tronco-base (seg=12, segs curva=4) para zero auto-interseção com o TLAS (LOD1) a 40 m
  const radialSeg = 12;
  const branchRadial = lod === 2 ? 3 : lod === 1 ? 4 : 6;
  // Ipê: tronco único forte ramificando estritamente acima de 2,2 m
  const splitZ = isJabu ? H * 0.18 : isIpe ? Math.max(2.35, H * 0.31) : H * 0.32;

  const leanX = (skelRng() - 0.5) * H * 0.045;
  const leanY = (skelRng() - 0.5) * H * 0.045;
  const swayX = (skelRng() - 0.5) * H * 0.025;
  const swayY = (skelRng() - 0.5) * H * 0.025;
  const rawTrunkPts: Vec3[] = [
    [0, 0, 0],
    [swayX * 0.6, swayY * 0.6, splitZ * 0.36],
    [leanX * 0.65 + swayX * 0.4, leanY * 0.65 + swayY * 0.4, splitZ * 0.72],
    [leanX, leanY, splitZ * 1.04],
  ];
  const rawTrunkRads = [trunkR * 1.35, trunkR * 0.96, trunkR * 0.82, trunkR * 0.68];
  const trunkCurve = sampleCurve(rawTrunkPts, rawTrunkRads, 4);
  builder.addTaperedTube('casca', trunkCurve.pts, trunkCurve.rads, radialSeg, 2.0, 0.48, isJabu ? 0.14 : 0.36);

  const nPrimary = lod === 2 ? (isIpeAmarelo ? 6 : 5) : isJabu ? 5 : isIpeAmarelo ? 7 : isIpe ? 5 : 7;
  const forkTop: Vec3 = rawTrunkPts[rawTrunkPts.length - 1];
  const forkStart: Vec3 = isIpe
    ? [leanX * 0.9, leanY * 0.9, Math.max(2.22, splitZ * 0.92)]
    : rawTrunkPts[2];

  if (isJabu && lod <= 1) {
    const nFrutos = lod === 0 ? 52 : 22;
    for (let f = 0; f < nFrutos; f++) {
      const zF = H * (0.14 + rng() * 0.32);
      const aF = rng() * Math.PI * 2;
      const rF = trunkR * (0.68 + 0.12 * (1 - zF / H));
      builder.addIcoSphereDot('fruto', [leanX * 0.6 + Math.cos(aF) * rF, leanY * 0.6 + Math.sin(aF) * rF, zF], 0.022);
    }
  }

  const blossomProb = sp.texturaFlor ? Math.max(0, Math.min(1, sp.razaoFlores * floracao)) : 0;
  const flowerDetail: 0 | 1 | 2 = lod === 0 ? 0 : lod === 1 ? 1 : 2;
  const cardBaseLen = lod === 0 ? Math.min(0.86, R * 0.29) : lod === 1 ? Math.min(1.28, R * 0.46) : R * 0.96;
  const cardsPerTwig = isIpeAmarelo ? (lod === 0 ? 2 : 1) : lod === 0 ? 6 : lod === 1 ? 4 : 3;
  const nSec = lod === 0 ? (isIpeAmarelo ? 6 : 4) : lod === 1 ? (isIpeAmarelo ? 4 : 3) : (isIpeAmarelo ? 3 : 2);
  const nTer = lod === 0 ? (isIpeAmarelo ? 5 : 4) : lod === 1 ? (isIpeAmarelo ? 4 : 3) : (isIpeAmarelo ? 3 : 2);
  const pCurveSegs = lod === 0 ? 4 : lod === 1 ? 2 : 1;
  const sCurveSegs = lod === 0 ? 3 : 2;

  for (let p = 0; p < nPrimary; p++) {
    const phi = p * 2.399963 + variacao * 1.15 + (skelRng() - 0.5) * 0.24;
    const forkT = 0.25 + 0.75 * (p / Math.max(1, nPrimary - 1));
    const pOrigin = mix3(forkStart, forkTop, forkT);
    const horizSpread = R * (isIpe ? 0.86 : 0.68) * (0.86 + 0.18 * skelRng());
    const zRise = (H - pOrigin[2]) * (isIpeAmarelo ? 0.34 + 0.24 * skelRng() : isIpe ? 0.42 + 0.26 * skelRng() : 0.56 + 0.30 * skelRng());
    const pMidJitter = skelRng() - 0.5;
    // Sai aberto cedo para formar copa larga arredondada e sem feixe vertical fechado
    const pMid1: Vec3 = [
      pOrigin[0] + Math.cos(phi) * horizSpread * (isIpe ? 0.48 : 0.30),
      pOrigin[1] + Math.sin(phi) * horizSpread * (isIpe ? 0.48 : 0.30),
      pOrigin[2] + zRise * 0.28,
    ];
    const pMid2: Vec3 = [
      pOrigin[0] + Math.cos(phi + 0.16 * pMidJitter) * horizSpread * 0.76,
      pOrigin[1] + Math.sin(phi + 0.16 * pMidJitter) * horizSpread * 0.76,
      pOrigin[2] + zRise * 0.72,
    ];
    const pEnd: Vec3 = [
      pOrigin[0] + Math.cos(phi) * horizSpread,
      pOrigin[1] + Math.sin(phi) * horizSpread,
      Math.min(H * 0.82, pOrigin[2] + zRise),
    ];
    const pRad = trunkR * 0.44;
    const pCurve = sampleCurve([pOrigin, pMid1, pMid2, pEnd], [pRad, pRad * 0.76, pRad * 0.52, pRad * 0.28], pCurveSegs);
    builder.addTaperedTube('casca', pCurve.pts, pCurve.rads, branchRadial, 1.5, 0.5);

    for (let s = 0; s < nSec; s++) {
      const sSpanT = (isIpeAmarelo ? 0.14 : 0.30) + (isIpeAmarelo ? 0.86 : 0.70) * (s / Math.max(1, nSec - 1));
      const anchorIdx = Math.min(pCurve.pts.length - 1, Math.floor(sSpanT * (pCurve.pts.length - 1)));
      const anchor = pCurve.pts[anchorIdx];
      const sAngle = phi + (s - (nSec - 1) * 0.5) * 0.85 + (rng() - 0.5) * 0.32;
      const sLen = R * (0.36 + 0.22 * rng());
      const sUp = (H - anchor[2]) * (0.32 + 0.42 * rng());
      const sMid: Vec3 = [
        anchor[0] + Math.cos(sAngle) * sLen * 0.52,
        anchor[1] + Math.sin(sAngle) * sLen * 0.52,
        Math.min(H * 0.94, anchor[2] + sUp * 0.62),
      ];
      const sEnd: Vec3 = [
        anchor[0] + Math.cos(sAngle) * sLen,
        anchor[1] + Math.sin(sAngle) * sLen,
        Math.min(H * 0.96, anchor[2] + sUp),
      ];
      const sRadBase = pRad * (0.48 - 0.14 * sSpanT);
      const sCurve = sampleCurve([anchor, sMid, sEnd], [sRadBase, sRadBase * 0.62, sRadBase * 0.28], sCurveSegs);
      builder.addTaperedTube('casca', sCurve.pts, sCurve.rads, Math.max(3, branchRadial - 1), 1.0, 0.6);

      if (isIpeAmarelo) {
        if (blossomProb > 0.15) {
          addTrumpetFlowerCacho(builder, sMid, sub3(sMid, anchor), crownCenter, lod === 0 ? 8 : 6, 0.13, flowerDetail, rng);
          addTrumpetFlowerCacho(builder, sEnd, sub3(sEnd, sMid), crownCenter, lod === 0 ? 11 : 7, 0.15, flowerDetail, rng);
        }
        if (lod <= 1 && (blossomProb < 0.7 || rng() < 0.24)) {
          addSprayCluster(builder, 'folha', sMid, sub3(sMid, anchor), crownCenter, cardBaseLen * 0.65, cardBaseLen * 0.56, 2, rng, 0.55, cardBaseLen * 0.20, true);
        }
      } else if (lod <= 1) {
        addSprayCluster(
          builder,
          'folha',
          sMid,
          sub3(sMid, anchor),
          crownCenter,
          cardBaseLen * 1.05,
          cardBaseLen * 0.88,
          lod === 0 ? 5 : 3,
          rng,
          0.55,
          cardBaseLen * 0.38,
          useQuadAtlas,
        );
      }

      for (let t = 0; t < nTer; t++) {
        const tAngle = sAngle + (t - (nTer - 1) * 0.5) * 0.80 + (rng() - 0.5) * 0.36;
        const tLen = R * (0.18 + 0.15 * rng());
        const tStart = mix3(anchor, sEnd, 0.32 + 0.68 * (t / Math.max(1, nTer - 1)));
        const tMid: Vec3 = [
          tStart[0] + Math.cos(tAngle) * tLen * 0.5,
          tStart[1] + Math.sin(tAngle) * tLen * 0.5,
          Math.min(H * 0.97, tStart[2] + tLen * 0.28),
        ];
        const tTip: Vec3 = [
          tStart[0] + Math.cos(tAngle) * tLen,
          tStart[1] + Math.sin(tAngle) * tLen,
          Math.min(H * 0.98, tStart[2] + tLen * (0.20 + 0.36 * rng())),
        ];
        if (lod === 0) {
          builder.addTaperedTube('casca', [tStart, tMid, tTip], [sRadBase * 0.38, sRadBase * 0.22, sRadBase * 0.10], 3, 1.0, 0.8);
        }
        if (isIpeAmarelo) {
          // Ipê-amarelo floresce quase sem folhas: poucos brotos verdes nos ramos internos + cachos densos presos diretamente nos raminhos terminais
          if (rng() < (lod === 2 ? 0.10 : 0.22)) {
            addSprayCluster(builder, 'folha', tStart, sub3(tTip, tStart), crownCenter, cardBaseLen * 0.68, cardBaseLen * 0.58, cardsPerTwig, rng, 0.60, cardBaseLen * 0.20, true);
          }
          if (blossomProb > 0) {
            addTrumpetFlowerCacho(builder, tTip, sub3(tTip, tStart), crownCenter, lod === 0 ? 11 : lod === 1 ? 8 : 6, 0.14, flowerDetail, rng);
            addTrumpetFlowerCacho(builder, tMid, sub3(tTip, tStart), crownCenter, lod === 0 ? 8 : 6, 0.12, flowerDetail, rng);
            if (lod === 0) {
              // Raminho lateral curto com cacho cheio, preenchendo a cúpula sem nenhuma flor solta no ar
              const bSideYaw = tAngle + (t % 2 === 0 ? 0.85 : -0.85);
              const bTip: Vec3 = [
                tMid[0] + Math.cos(bSideYaw) * 0.34,
                tMid[1] + Math.sin(bSideYaw) * 0.34,
                Math.min(H * 0.98, tMid[2] + 0.18),
              ];
              builder.addTaperedTube('casca', [tMid, bTip], [sRadBase * 0.18, sRadBase * 0.08], 3, 1.0, 0.9);
              addTrumpetFlowerCacho(builder, bTip, sub3(bTip, tMid), crownCenter, 7, 0.13, flowerDetail, rng);
            }
          }
        } else {
          // Folhagem verde estrutural densa no ramo terminal
          addSprayCluster(
            builder,
            'folha',
            mix3(tStart, tTip, 0.65),
            sub3(tTip, tStart),
            crownCenter,
            cardBaseLen,
            cardBaseLen * 0.84,
            cardsPerTwig,
            rng,
            0.62,
            cardBaseLen * 0.34,
            useQuadAtlas,
          );
          // Pompons terminais concentrados de flores agrupadas nas pontas externas dos galhos
          const isOuterTip = s >= 1 && t >= nTer - 2;
          if (blossomProb > 0 && (isOuterTip ? rng() < blossomProb * 1.15 : rng() < blossomProb * 0.55)) {
            addSprayCluster(
              builder,
              'flor',
              tTip,
              sub3(tTip, tStart),
              crownCenter,
              cardBaseLen * 0.86,
              cardBaseLen * 0.78,
              lod === 0 ? 7 : lod === 1 ? 5 : 3,
              rng,
              0.70,
              cardBaseLen * 0.16,
              false,
            );
          }
        }
      }
    }
  }
  // Líder central ascendente + galhos superiores fechando toda a cúpula arredondada sem depressão em V
  const leaderMid: Vec3 = [forkTop[0] + leanX * 0.15, forkTop[1] + leanY * 0.15, H * 0.58];
  const leaderTop: Vec3 = [forkTop[0] + leanX * 0.25, forkTop[1] + leanY * 0.25, H * 0.78];
  const leaderCurve = sampleCurve([forkTop, leaderMid, leaderTop], [trunkR * 0.44, trunkR * 0.30, trunkR * 0.18], lod === 0 ? 3 : 2);
  builder.addTaperedTube('casca', leaderCurve.pts, leaderCurve.rads, branchRadial, 1.2, 0.5);
  if (isIpeAmarelo) {
    if (blossomProb > 0.15) {
      addTrumpetFlowerCacho(builder, leaderTop, [0, 0, 1], crownCenter, lod === 0 ? 11 : 7, 0.24, flowerDetail, rng);
    }
    if (lod === 0) {
      addSprayCluster(builder, 'folha', leaderMid, [0, 0, 1], crownCenter, cardBaseLen * 0.75, cardBaseLen * 0.65, 2, rng, 0.58, cardBaseLen * 0.25, true);
    }
  } else {
    addSprayCluster(builder, 'folha', leaderMid, [0, 0, 1], crownCenter, cardBaseLen * 1.10, cardBaseLen * 0.92, cardsPerTwig, rng, 0.60, cardBaseLen * 0.42, useQuadAtlas);
    addSprayCluster(builder, 'folha', leaderTop, [0, 0, 1], crownCenter, cardBaseLen * 1.12, cardBaseLen * 0.94, cardsPerTwig + 1, rng, 0.65, cardBaseLen * 0.45, useQuadAtlas);
  }

  const nApex = lod === 2 ? (isIpeAmarelo ? 8 : 4) : isIpeAmarelo ? 16 : 6;
  for (let a = 0; a < nApex; a++) {
    const aPhi = a * 2.399963 + variacao + 0.5;
    const aReach = R * (a === 0 ? 0.10 : 0.22 + 0.52 * (a / nApex));
    const apexMid: Vec3 = [leaderTop[0] + Math.cos(aPhi) * aReach * 0.48, leaderTop[1] + Math.sin(aPhi) * aReach * 0.48, H * 0.84];
    const apexTop: Vec3 = [leaderTop[0] + Math.cos(aPhi) * aReach, leaderTop[1] + Math.sin(aPhi) * aReach, H * (a === 0 ? 0.99 : 0.88 + 0.10 * rng())];
    const apexCurve = sampleCurve([leaderMid, apexMid, apexTop], [trunkR * 0.26, trunkR * 0.16, trunkR * 0.08], lod === 0 ? 3 : 2);
    builder.addTaperedTube('casca', apexCurve.pts, apexCurve.rads, Math.max(3, branchRadial - 1), 1.0, 0.6);
    if (isIpeAmarelo && blossomProb > 0.15) {
      addTrumpetFlowerCacho(builder, apexMid, [Math.cos(aPhi), Math.sin(aPhi), 0.7], crownCenter, lod === 0 ? 11 : 7, 0.14, flowerDetail, rng);
      addTrumpetFlowerCacho(builder, apexTop, [0, 0, 1], crownCenter, lod === 0 ? 14 : 9, 0.15, flowerDetail, rng);
      if (lod === 0) {
        const subTip: Vec3 = [apexTop[0] + Math.cos(aPhi + 0.7) * 0.36, apexTop[1] + Math.sin(aPhi + 0.7) * 0.36, Math.min(H * 0.99, apexTop[2] - 0.10)];
        builder.addTaperedTube('casca', [apexMid, subTip], [trunkR * 0.12, trunkR * 0.05], 3, 1.0, 0.9);
        addTrumpetFlowerCacho(builder, subTip, sub3(subTip, apexMid), crownCenter, 10, 0.14, flowerDetail, rng);
      }
    } else {
      addSprayCluster(builder, 'folha', apexMid, [Math.cos(aPhi), Math.sin(aPhi), 0.7], crownCenter, cardBaseLen * 1.12, cardBaseLen * 0.92, cardsPerTwig, rng, 0.65, cardBaseLen * 0.42, useQuadAtlas);
      addSprayCluster(builder, 'folha', apexTop, [0, 0, 1], crownCenter, cardBaseLen * 1.08, cardBaseLen * 0.90, cardsPerTwig, rng, 0.68, cardBaseLen * 0.36, useQuadAtlas);
      if (blossomProb > 0.15) {
        addSprayCluster(builder, 'flor', add3(apexTop, [0, 0, 0.10]), [Math.cos(aPhi) * 0.3, Math.sin(aPhi) * 0.3, 1], crownCenter, cardBaseLen * 0.90, cardBaseLen * 0.82, lod === 0 ? 7 : 4, rng, 0.72, cardBaseLen * 0.18, false);
      }
    }
  }

  // Ipê-amarelo: ramos baixos-médios fechando a saia da cúpula dourada sem vão em V
  if (isIpeAmarelo && blossomProb > 0.15) {
    const nSkirt = lod === 2 ? 5 : 7;
    for (let k = 0; k < nSkirt; k++) {
      const kAng = (k / nSkirt) * Math.PI * 2 + variacao * 0.4 + 0.35;
      const skStart = mix3(forkTop, leaderMid, 0.45);
      const skMid: Vec3 = [skStart[0] + Math.cos(kAng) * R * 0.44, skStart[1] + Math.sin(kAng) * R * 0.44, H * 0.47];
      const skEnd: Vec3 = [skStart[0] + Math.cos(kAng) * R * 0.76, skStart[1] + Math.sin(kAng) * R * 0.76, H * (0.43 + 0.08 * rng())];
      builder.addTaperedTube('casca', [skStart, skMid, skEnd], [trunkR * 0.24, trunkR * 0.15, trunkR * 0.07], Math.max(3, branchRadial - 1), 1.0, 0.7);
      addTrumpetFlowerCacho(builder, skMid, sub3(skMid, skStart), crownCenter, lod === 0 ? 8 : 6, 0.14, flowerDetail, rng);
      addTrumpetFlowerCacho(builder, skEnd, sub3(skEnd, skMid), crownCenter, lod === 0 ? 11 : 7, 0.15, flowerDetail, rng);
    }
  }

  return builder.build();
}

function buildPalmeiraLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
): GeometriaMalhaVegetacao {
  const skelRng = mulberry32(hashSeed(sp.id, variacao, 0));
  const rng = mulberry32(hashSeed(sp.id, variacao, lod));
  const builder = new ConstrutorMalha();
  const R = D * 0.5;
  const radialSeg = lod === 0 ? 14 : lod === 1 ? 8 : 5;
  const segsPerFrond = lod === 0 ? 9 : lod === 1 ? 6 : 3;

  if (sp.id === 'areca_bambu') {
    const nCanes = lod === 0 ? 8 : lod === 1 ? 5 : 4;
    for (let c = 0; c < nCanes; c++) {
      const ang = (c / nCanes) * Math.PI * 2 + variacao * 0.8 + (skelRng() - 0.5) * 0.35;
      const dist0 = c === 0 ? 0.0 : 0.06 + skelRng() * 0.10;
      const ch = H * (c === 0 ? 0.96 : 0.52 + 0.44 * skelRng());
      const spread = R * 0.24 * (0.3 + 0.7 * (ch / H));
      const p0: Vec3 = [Math.cos(ang) * dist0, Math.sin(ang) * dist0, 0];
      const p1: Vec3 = [p0[0] + Math.cos(ang) * spread * 0.45, p0[1] + Math.sin(ang) * spread * 0.45, ch * 0.52];
      const p2: Vec3 = [p0[0] + Math.cos(ang) * spread, p0[1] + Math.sin(ang) * spread, ch * 0.84];
      const rStem = sp.troncoDiametroM * 0.5 * (0.7 + 0.35 * (ch / H));
      const cCurve = sampleCurve([p0, p1, p2], [rStem * 1.1, rStem * 0.85, rStem * 0.55], lod === 2 ? 2 : 3);
      builder.addTaperedTube('casca', cCurve.pts, cCurve.rads, Math.max(4, radialSeg - 6), 1.0, 1.2);
      const nF = lod === 0 ? 6 : 4;
      for (let f = 0; f < nF; f++) {
        const yaw = ang + (f / nF) * Math.PI * 2 + (rng() - 0.5) * 0.4;
        const tier = f % 3;
        const pitch = tier === 0 ? 0.88 : tier === 1 ? 0.52 : 0.25;
        const flen = R * (0.70 + 0.28 * rng());
        builder.addArchedPalmFrond('folha', p2, yaw, pitch, flen, flen * 0.40, 0.48, segsPerFrond, (rng() - 0.5) * 0.35);
      }
    }
    return builder.build();
  }

  // Palmeira de tronco único: todos os LODs (0, 1, 2) usam exatamente a mesma geometria de tronco/palmito (seg=16, anéis=14) para zero tronco preto a 40 m no BVH (LOD1)
  const isImperial = sp.id === 'palmeira_imperial';
  const hasCapitel = Boolean(sp.texturaCapitel);
  const trunkTopZ = isImperial ? H * 0.70 : hasCapitel ? H * 0.72 : H * 0.82;
  const bendX = (skelRng() - 0.5) * (sp.id === 'jeriva' ? H * 0.08 : H * 0.022);
  const bendY = (skelRng() - 0.5) * (sp.id === 'jeriva' ? H * 0.08 : H * 0.022);
  const trunkR = sp.troncoDiametroM * 0.5 * Math.pow(H / sp.alturaPadraoM, 0.78);
  const palmRadialSeg = 16;

  const nRings = 14;
  const pts: Vec3[] = [];
  const rads: number[] = [];
  for (let i = 0; i <= nRings; i++) {
    const t = i / nRings;
    pts.push([bendX * Math.sin(t * Math.PI * 0.65), bendY * Math.sin(t * Math.PI * 0.65), trunkTopZ * t]);
    const entasis = isImperial ? Math.sin(t * Math.PI) * 0.08 : 0;
    const baseBulb = Math.pow(Math.max(0, 1 - t * 4.5), 2) * (isImperial ? 0.48 : 0.28);
    rads.push(trunkR * (1 + baseBulb + entasis - 0.32 * t));
  }
  builder.addTaperedTube('casca', pts, rads, palmRadialSeg, 2.0, 0.45, 0.0);

  let crownOrigin = pts[pts.length - 1];
  if (hasCapitel) {
    // Palmito verde-liso bem visível (1,9-2,15 m na adulta de 18,5 m) entre o topo do tronco e a copa
    const capH = isImperial ? Math.max(1.80, Math.min(2.25, H * 0.115)) : Math.max(1.55, Math.min(2.10, H * 0.105));
    const capMid: Vec3 = [crownOrigin[0] + bendX * 0.04, crownOrigin[1] + bendY * 0.04, trunkTopZ + capH * 0.48];
    const capTop: Vec3 = [crownOrigin[0] + bendX * 0.08, crownOrigin[1] + bendY * 0.08, trunkTopZ + capH];
    const trunkTopR = rads[rads.length - 1];
    const capCurve = sampleCurve([crownOrigin, capMid, capTop], [trunkTopR * 0.98, trunkTopR * 1.10, trunkTopR * 0.86], 4);
    builder.addTaperedTube('capitel', capCurve.pts, capCurve.rads, palmRadialSeg, 1.0, 0.9);
    crownOrigin = capTop;
  }

  const totalFronds = lod === 0 ? (isImperial ? 24 : 20) : lod === 1 ? 16 : isImperial ? 12 : 10;
  const frondLen = R * (isImperial ? 1.06 : 1.06);
  const frondWid = frondLen * (isImperial ? 0.33 : 0.34);
  const stations = lod === 0 ? 13 : lod === 1 ? 9 : 6;

  for (let f = 0; f < totalFronds; f++) {
    const tier = f / totalFronds;
    const yaw = f * 2.399963 + variacao * 1.3 + (rng() - 0.5) * 0.14;
    if (isImperial) {
      // Copa larga (8,5-10 m): folhas de 4,5-5,2 m saindo acima do palmito e abrindo amplamente em arco
      const isLower = tier < 0.34;
      const isMid = tier >= 0.34 && tier < 0.72;
      const isCenter = f === totalFronds - 1;
      const riseM = isCenter ? 3.45 : isLower ? 1.25 + rng() * 0.30 : isMid ? 2.15 + rng() * 0.40 : 3.05 + rng() * 0.40;
      const dropM = isCenter ? 0.45 : isLower ? 1.95 + rng() * 0.30 : isMid ? 1.50 + rng() * 0.30 : 0.95 + rng() * 0.25;
      const zOff = 0.08 + tier * 0.24;
      const fOrigin: Vec3 = [crownOrigin[0], crownOrigin[1], crownOrigin[2] + zOff];
      const fLenEff = frondLen * (isCenter ? 0.62 : isLower ? 0.98 + 0.10 * rng() : isMid ? 0.94 + 0.10 * rng() : 0.74 + 0.12 * rng());
      builder.addPlumosePalmFrond(
        'capitel',
        'folha',
        fOrigin,
        yaw,
        riseM,
        fLenEff,
        frondWid * (lod === 2 ? 1.48 : 1.0),
        dropM,
        lod === 0 ? 10 : lod === 1 ? 6 : 4,
        stations,
        (rng() - 0.5) * 0.30,
        rng,
      );
    } else {
      const pitch = tier < 0.24 ? -0.02 + rng() * 0.18 : tier < 0.64 ? 0.40 + rng() * 0.24 : tier < 0.90 ? 0.84 + rng() * 0.22 : 1.22 + rng() * 0.14;
      const archDrop = tier < 0.24 ? 0.72 : tier < 0.64 ? 0.52 : tier < 0.90 ? 0.36 : 0.22;
      const zOff = (tier - 0.10) * (hasCapitel ? 0.24 : 0.12);
      const fOrigin: Vec3 = [crownOrigin[0], crownOrigin[1], crownOrigin[2] + zOff];
      const fLenEff = frondLen * (tier < 0.82 ? 0.92 + 0.16 * rng() : 0.70 + 0.16 * rng());
      builder.addArchedPalmFrond('folha', fOrigin, yaw, pitch, fLenEff, frondWid, archDrop, segsPerFrond, (rng() - 0.5) * 0.42);
    }
  }
  return builder.build();
}

function buildArbustoLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  const skelRng = mulberry32(hashSeed(sp.id, variacao, 0));
  const rng = mulberry32(hashSeed(sp.id, variacao, lod));
  const builder = new ConstrutorMalha();
  const R = D * 0.5;
  const crownCenter: Vec3 = [0, 0, H * 0.48];

  if (sp.id === 'dracena') {
    const canes = lod === 0 ? 4 : 2;
    for (let c = 0; c < canes; c++) {
      const yaw0 = (c / canes) * Math.PI * 2 + variacao * 0.9;
      const ch = H * (c === 0 ? 0.94 : 0.54 + 0.26 * skelRng());
      const spread = c === 0 ? 0.04 : R * 0.30;
      const p0: Vec3 = [Math.cos(yaw0) * 0.03, Math.sin(yaw0) * 0.03, 0];
      const p1: Vec3 = [Math.cos(yaw0) * spread * 0.6, Math.sin(yaw0) * spread * 0.6, ch * 0.42];
      const p2: Vec3 = [Math.cos(yaw0) * spread, Math.sin(yaw0) * spread, ch * 0.72];
      const cCurve = sampleCurve([p0, p1, p2], [0.038, 0.030, 0.022], lod === 0 ? 3 : 2);
      builder.addTaperedTube('casca', cCurve.pts, cCurve.rads, lod === 0 ? 6 : 4, 1.0, 0.8);
      const blades = lod === 0 ? 26 : lod === 1 ? 16 : 9;
      for (let b = 0; b < blades; b++) {
        const tier = b / blades;
        const yaw = b * 2.399963 + c;
        const pitch = 0.18 + tier * 0.88;
        const bLen = R * (0.68 + 0.26 * rng());
        builder.addCuppedLeafCard(
          'folha',
          add3(p2, [0, 0, tier * 0.16]),
          [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)],
          [-Math.sin(yaw), Math.cos(yaw), 0],
          bLen,
          0.115,
          0.32,
          0.35 * (1 - tier),
          p2,
          0.25,
        );
      }
    }
    return builder.build();
  }

  // Arbustos ramificados (Clúsia densa arredondada sem vão oco e com caules lenhosos orgânicos ramificados)
  const isClusia = sp.id === 'clusia';
  const useQuadAtlas = isClusia;
  const nStems = lod === 0 ? (isClusia ? 7 : 8) : lod === 1 ? 5 : 4;
  const stemR = sp.troncoDiametroM * 0.48;
  const cardsPerTip = lod === 0 ? (isClusia ? 8 : 5) : lod === 1 ? 5 : 4;
  const cardLen = lod === 0 ? Math.min(0.45, R * 0.50) : lod === 1 ? R * 0.68 : R * 1.08;
  const blossomProb = sp.texturaFlor ? Math.max(0, Math.min(1, sp.razaoFlores * floracao)) : 0;

  if (isClusia) {
    // Base curta enraizada abrindo diretamente em vários caules lenhosos sinuosos sem haste comprida nua
    builder.addTaperedTube('casca', [[0, 0, 0], [0, 0, H * 0.05]], [stemR * 1.45, stemR * 1.15], 6, 1.0, 0.6);
    // Núcleo interno denso contínuo cobrindo toda a faixa média (0.20 H .. 0.86 H) sem faixa vazia no meio
    const coreN = lod === 0 ? 15 : lod === 1 ? 9 : 6;
    for (let i = 0; i < coreN; i++) {
      const f = i / Math.max(1, coreN - 1);
      const cAng = i * 2.399963 + variacao;
      const cRad = R * (0.12 + 0.34 * ((i % 3) / 2));
      const cZ = H * (0.20 + 0.66 * f);
      addSprayCluster(
        builder,
        'folha',
        [Math.cos(cAng) * cRad, Math.sin(cAng) * cRad, cZ],
        [Math.cos(cAng), Math.sin(cAng), 0.30],
        crownCenter,
        cardLen * 1.04,
        cardLen * 0.92,
        lod === 0 ? 4 : 3,
        rng,
        0.58,
        cardLen * 0.24,
        true,
      );
    }
  }

  for (let s = 0; s < nStems; s++) {
    const yaw = (s / nStems) * Math.PI * 2 + variacao * 0.7 + (skelRng() - 0.5) * 0.32;
    const radOut = R * (s === 0 ? 0.16 : isClusia ? 0.64 + 0.22 * skelRng() : 0.52 + 0.28 * skelRng());
    const tipZ = H * (0.56 + 0.38 * (s === 0 ? 1 : skelRng()));
    const base: Vec3 = isClusia
      ? [Math.cos(yaw) * 0.04, Math.sin(yaw) * 0.04, H * 0.03]
      : [Math.cos(yaw) * 0.05, Math.sin(yaw) * 0.05, 0];
    const crookYaw = yaw + (s % 2 === 0 ? 0.38 : -0.38);
    const mid: Vec3 = [
      Math.cos(crookYaw) * radOut * (isClusia ? 0.72 : 0.64),
      Math.sin(crookYaw) * radOut * (isClusia ? 0.72 : 0.64),
      tipZ * (isClusia ? 0.44 : 0.38),
    ];
    const tip: Vec3 = [Math.cos(yaw) * radOut, Math.sin(yaw) * radOut, tipZ];
    const stCurve = sampleCurve([base, mid, tip], [stemR, stemR * 0.62, stemR * 0.28], 3);
    builder.addTaperedTube('casca', stCurve.pts, stCurve.rads, 6, 1.0, 0.8);

    // Folhagem contínua ao longo de todo o caule lenhoso (base, meio e alto sem faixa vazia)
    const fracs = isClusia ? [0.16, 0.34, 0.52, 0.70, 0.88] : lod <= 1 ? [0.32, 0.58] : [0.50];
    for (const ft of fracs) {
      const idxF = ft * (stCurve.pts.length - 1);
      const i0 = Math.min(stCurve.pts.length - 2, Math.floor(idxF));
      const pUse = mix3(stCurve.pts[i0], stCurve.pts[i0 + 1], idxF - i0);
      addSprayCluster(
        builder,
        'folha',
        pUse,
        [Math.cos(yaw), Math.sin(yaw), 0.34],
        crownCenter,
        cardLen * 0.96,
        cardLen * 0.88,
        lod === 0 ? 4 : 3,
        rng,
        0.58,
        cardLen * 0.24,
        useQuadAtlas,
      );
    }

    const nTwigs = lod === 0 ? (isClusia ? 5 : 4) : lod === 1 ? 3 : 2;
    for (let k = 0; k < nTwigs; k++) {
      const kAng = yaw + (k - (nTwigs - 1) * 0.5) * 0.72 + (rng() - 0.5) * 0.35;
      const kR = R * (0.22 + 0.16 * rng());
      const twigOrigin = mix3(mid, tip, 0.18 + 0.82 * (k / Math.max(1, nTwigs - 1)));
      const twigTip: Vec3 = [
        twigOrigin[0] + Math.cos(kAng) * kR,
        twigOrigin[1] + Math.sin(kAng) * kR,
        Math.min(H * 0.98, twigOrigin[2] + H * (0.14 + 0.22 * rng())),
      ];
      if (lod === 0 && isClusia) {
        builder.addTaperedTube('casca', [twigOrigin, twigTip], [stemR * 0.32, stemR * 0.14], 3, 1.0, 0.9);
      }
      const useFl = blossomProb > 0 && rng() < blossomProb;
      addSprayCluster(builder, 'folha', twigTip, sub3(twigTip, twigOrigin), crownCenter, cardLen, cardLen * 0.90, cardsPerTip, rng, 0.62, cardLen * 0.28, useQuadAtlas);
      if (useFl) {
        addSprayCluster(builder, 'flor', add3(twigTip, [0, 0, cardLen * 0.10]), sub3(twigTip, twigOrigin), crownCenter, cardLen * 0.92, cardLen * 0.84, lod === 0 ? 4 : 2, rng, 0.62, cardLen * 0.18, false);
      }
    }
  }
  if (isClusia && lod <= 1) {
    // Coroa superior fechada para leitura compacta e orgânica em todos os ângulos
    addSprayCluster(builder, 'folha', [0, 0, H * 0.82], [0, 0, 1], crownCenter, cardLen * 1.08, cardLen * 0.94, lod === 0 ? 10 : 6, rng, 0.68, R * 0.42, true);
  }
  return builder.build();
}

function buildForracaoLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  const rng = mulberry32(hashSeed(sp.id, variacao, lod));
  const builder = new ConstrutorMalha();
  const R = D * 0.5;
  const crownCenter: Vec3 = [0, 0, -0.35];
  const count = lod === 0 ? 22 : lod === 1 ? 12 : 6;
  const cLen = Math.min(0.28, R * 0.72) * (lod === 0 ? 1 : 1.35);

  for (let i = 0; i < count; i++) {
    const r = R * 0.78 * Math.sqrt(i / count);
    const th = i * 2.399963 + variacao;
    const base: Vec3 = [Math.cos(th) * r, Math.sin(th) * r, 0.01];
    const yaw = th + (rng() - 0.5) * 0.9;
    const pitch = sp.id === 'barba_de_serpente' ? 0.52 + rng() * 0.45 : 0.18 + rng() * 0.28;
    builder.addCuppedLeafCard(
      'folha',
      base,
      [Math.cos(yaw) * Math.cos(pitch), Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch)],
      [-Math.sin(yaw), Math.cos(yaw), 0],
      cLen * (0.85 + 0.3 * rng()),
      cLen * (sp.id === 'barba_de_serpente' ? 0.38 : 0.78),
      0.24,
      0.32,
      crownCenter,
      0.45,
    );
    if (sp.texturaFlor && floracao > 0 && rng() < sp.razaoFlores * floracao) {
      builder.addCuppedLeafCard(
        'flor',
        [base[0], base[1], H * (0.6 + 0.35 * rng())],
        [Math.cos(yaw + 1.0), Math.sin(yaw + 1.0), 0.75],
        [-Math.sin(yaw + 1.0), Math.cos(yaw + 1.0), 0],
        cLen * 0.45,
        cLen * 0.45,
        0.15,
        0.0,
        crownCenter,
        0.4,
      );
    }
  }
  return builder.build();
}

function buildVasoLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
): GeometriaMalhaVegetacao {
  const rng = mulberry32(hashSeed(sp.id, variacao, lod));
  const builder = new ConstrutorMalha();
  const R = D * 0.5;
  const potH = Math.min(0.40, H * 0.32);
  const potR = Math.min(0.24, Math.max(0.14, R * 0.42));
  builder.addLathePot('vaso', 'solo', potR * 0.72, potR, potH, lod === 0 ? 18 : lod === 1 ? 12 : 8);

  const zStart = potH * 0.85;
  const leafSpanH = H - zStart;
  const nBlades = lod === 0 ? 18 : lod === 1 ? 11 : 6;

  if (sp.id === 'espada_de_sao_jorge') {
    for (let i = 0; i < nBlades; i++) {
      const th = i * 2.399963 + variacao;
      const rad = potR * 0.58 * Math.sqrt(i / nBlades);
      const base: Vec3 = [Math.cos(th) * rad, Math.sin(th) * rad, zStart];
      const lean = 0.08 + rng() * 0.14;
      const bLen = leafSpanH * (0.68 + 0.36 * rng());
      builder.addCuppedLeafCard(
        'folha',
        base,
        [Math.cos(th) * lean, Math.sin(th) * lean, 1],
        [-Math.sin(th), Math.cos(th), 0],
        bLen,
        0.095,
        0.26,
        0.0,
        [0, 0, zStart],
        0.15,
      );
    }
    return builder.build();
  }

  if (sp.id === 'samambaia') {
    const segs = lod === 0 ? 6 : 4;
    for (let i = 0; i < nBlades; i++) {
      const th = i * 2.399963 + variacao;
      const pitch = 0.18 + (i / nBlades) * 0.72;
      const fLen = R * (0.78 + 0.25 * rng());
      builder.addArchedPalmFrond('folha', [Math.cos(th) * potR * 0.3, Math.sin(th) * potR * 0.3, zStart + 0.04], th, pitch, fLen, 0.22, 0.82, segs, (rng() - 0.5) * 0.35);
    }
    return builder.build();
  }

  // Costela-de-adão: hastes arqueadas e amplas folhas fenestradas voltadas para a luz
  for (let i = 0; i < Math.min(nBlades, lod === 0 ? 12 : lod === 1 ? 8 : 5); i++) {
    const th = i * 2.399963 + variacao;
    const base: Vec3 = [Math.cos(th) * potR * 0.25, Math.sin(th) * potR * 0.25, zStart];
    const hStem = leafSpanH * (0.45 + 0.45 * rng());
    const reach = R * (0.42 + 0.38 * rng());
    const tip: Vec3 = [Math.cos(th) * reach, Math.sin(th) * reach, zStart + hStem];
    builder.addTaperedTube('casca', [base, mix3(base, tip, 0.55), tip], [0.014, 0.011, 0.008], lod === 0 ? 5 : 3, 1.0, 1.0);
    const lLen = R * (0.46 + 0.22 * rng());
    builder.addCuppedLeafCard(
      'folha',
      tip,
      [Math.cos(th), Math.sin(th), -0.18 + rng() * 0.3],
      [-Math.sin(th), Math.cos(th), 0],
      lLen,
      lLen * 0.86,
      0.24,
      0.42,
      [0, 0, zStart],
      0.25,
    );
  }
  return builder.build();
}

function buildLod(
  sp: EspecieVegetacao,
  H: number,
  D: number,
  variacao: number,
  lod: 0 | 1 | 2,
  floracao: number,
): GeometriaMalhaVegetacao {
  switch (sp.grupo) {
    case 'arvores':
      return buildArvoreLod(sp, H, D, variacao, lod, floracao);
    case 'palmeiras':
      return buildPalmeiraLod(sp, H, D, variacao, lod);
    case 'arbustos':
      return buildArbustoLod(sp, H, D, variacao, lod, floracao);
    case 'forracoes':
      return buildForracaoLod(sp, H, D, variacao, lod, floracao);
    case 'vasos':
      return buildVasoLod(sp, H, D, variacao, lod);
  }
}

export function gerarMalhaVegetacao(opts: OpcoesGeracaoVegetacao): MalhaVegetacaoCompleta {
  const sp = obterEspecieVegetacao(opts.especieId);
  const idade: IdadeVegetacao = opts.idade ?? 'adulta';
  const f = fatoresDeIdade(idade);
  const alturaM = Math.max(sp.alturaMinM * 0.5, Math.min(sp.alturaMaxM * 1.4, opts.alturaM ?? sp.alturaPadraoM * f.scaleH));
  const diametroCopaM = Math.max(0.25, opts.diametroCopaM ?? sp.diametroCopaM * f.scaleCopa * (alturaM / (sp.alturaPadraoM * f.scaleH)));
  const variacao = Math.abs(Math.floor(opts.variacao ?? 0)) % 3;
  const floracao = opts.floracao ?? 1.0;

  return {
    especieId: sp.id,
    variacao,
    idade,
    alturaM,
    diametroCopaM,
    lod0: buildLod(sp, alturaM, diametroCopaM, variacao, 0, floracao),
    lod1: buildLod(sp, alturaM, diametroCopaM, variacao, 1, floracao),
    lod2: buildLod(sp, alturaM, diametroCopaM, variacao, 2, floracao),
  };
}
