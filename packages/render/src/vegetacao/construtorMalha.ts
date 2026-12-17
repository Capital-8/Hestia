import {
  add3,
  cross3,
  mix3,
  norm3,
  pickQuadUvRect,
  scale3,
  sub3,
  type SlotVegetacao,
  type Vec3,
} from './geradorBase.ts';
import { ConstrutorMalhaBase } from './construtorBase.ts';

export class ConstrutorMalha extends ConstrutorMalhaBase {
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
        this.tri(slot, iBase, tips[i]!, tips[(i + 1) % 5]!);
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
      this.tri(slot, baseRing[i]!, baseRing[i + 1]!, midRing[i + 1]!);
      this.tri(slot, baseRing[i]!, midRing[i + 1]!, midRing[i]!);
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
        this.tri(slot, midRing[i]!, midRing[i + 1]!, topRing[i + 1]!);
        this.tri(slot, midRing[i]!, topRing[i + 1]!, topRing[i]!);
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
      const m0 = midRing[i]!;
      const m1 = midRing[i + 1]!;
      const o0 = outerRing[i * 2]!;
      const oP = outerRing[i * 2 + 1]!;
      const o1 = outerRing[i * 2 + 2]!;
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
      const pt = mix3(rachisPts[idx0]!, rachisPts[idx0 + 1]!, frac);
      const fwdR = norm3(sub3(rachisPts[idx0 + 1]!, rachisPts[idx0]!));
      const env = Math.sin(Math.pow(t, 0.72) * Math.PI * 0.96);
      const fanLen = width * (0.48 + 0.68 * env);
      const fanWid = fanLen * 0.82;
      const roll = twist * t;
      const sideRot = norm3([side0[0] * Math.cos(roll), side0[1] * Math.cos(roll), Math.sin(roll)]);
      const upR = norm3(cross3(fwdR, sideRot));

      for (const side of [-1, 1] as const) {
        for (let pIdx = 0; pIdx < planes.length; pIdx++) {
          if (stations <= 5 && pIdx === 1) continue;
          const elev = planes[pIdx]! + (rng() - 0.5) * 0.14;
          const sweepDir = norm3(
            add3(
              add3(scale3(sideRot, side * Math.cos(elev)), scale3(upR, Math.sin(elev))),
              scale3(fwdR, 0.34 + 0.18 * rng()),
            ),
          );
          const cardRight = norm3(add3(scale3(fwdR, 0.92), scale3(upR, side * 0.18 * (pIdx - 1))));
          this.addCuppedLeafCard(
            leafSlot,
            add3(pt, scale3(sideRot, side * rachisRads[idx0]! * 0.6)),
            sweepDir,
            cardRight,
            fanLen * (0.90 + 0.22 * rng()),
            fanWid * (0.92 + 0.18 * rng()),
            0.14 + rng() * 0.08,
            0.16 + Math.max(0, -planes[pIdx]!) * 0.26,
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
      const a = rows[i]!;
      const b = rows[i + 1]!;
      this.tri(slot, a[0]!, b[0]!, b[1]!);
      this.tri(slot, a[0]!, b[1]!, a[1]!);
      this.tri(slot, a[1]!, b[1]!, b[2]!);
      this.tri(slot, a[1]!, b[2]!, a[2]!);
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
      const [r, z] = profile[p]!;
      const ring: number[] = [];
      const prev = profile[Math.max(0, p - 1)]!;
      const next = profile[Math.min(profile.length - 1, p + 1)]!;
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
        this.tri(slotVaso, rings[p]![s]!, rings[p]![s + 1]!, rings[p + 1]![s + 1]!);
        this.tri(slotVaso, rings[p]![s]!, rings[p + 1]![s + 1]!, rings[p + 1]![s]!);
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
      this.tri(slotSolo, center, soilRing[s]!, soilRing[s + 1]!);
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
      this.tri(slot, base[0]!, base[i]!, base[next]!);
      this.tri(slot, base[6]!, base[next]!, base[i]!);
    }
  }
}
