import {
  add3,
  cross3,
  mix3,
  norm3,
  scale3,
  sub3,
  type SlotVegetacao,
  type UvRect,
  type Vec3,
} from './geradorBase.ts';
import { ConstrutorMalhaBase } from './construtorBase.ts';

export class ConstrutorMalha extends ConstrutorMalhaBase {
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

  /**
   * Cartela dobrada em V ao meio (4 triângulos): `centro` no meio da cartela, `dir` ao longo (v) e `right` na largura.
   */
  addCartela(
    slot: SlotVegetacao,
    centro: Vec3,
    dir: Vec3,
    right: Vec3,
    len: number,
    width: number,
    dobra: number,
    centroCopa: Vec3,
    domo: number,
    uvRect: UvRect = [0, 0, 1, 1],
    plana = false,
  ): void {
    const f = norm3(dir);
    const r = norm3(right);
    const up = norm3(cross3(r, f));
    const hw = width * 0.5;
    const [u0, v0, u1, v1] = uvRect;
    const ids: number[] = [];
    for (let j = 0; j < 2; j++) {
      const meio = add3(centro, scale3(f, len * (j - 0.5)));
      for (let i = -1; i <= 1; i += plana ? 2 : 1) {
        const p = add3(meio, add3(scale3(r, i * hw * Math.cos(dobra)), scale3(up, Math.abs(i) * hw * Math.sin(dobra))));
        const local = norm3(add3(up, scale3(r, -i * Math.sin(dobra))));
        const n = domo > 0 ? norm3(mix3(local, norm3(sub3(p, centroCopa)), domo)) : local;
        ids.push(this.pushV(p, n, u0 + (u1 - u0) * (i + 1) * 0.5, v0 + (v1 - v0) * j, -1, -1, j === 0 ? 0.45 : 0.9));
      }
    }
    if (plana) {
      const [p, q, s, t] = ids as [number, number, number, number];
      this.tri(slot, p, q, t);
      this.tri(slot, p, t, s);
      return;
    }
    const [a, b, c, d, e, g] = ids as [number, number, number, number, number, number];
    this.tri(slot, a, b, e);
    this.tri(slot, a, e, d);
    this.tri(slot, b, c, g);
    this.tri(slot, b, g, e);
  }

  /**
   * Lâmina curva ao longo de uma linha central: `linhas` dá o ponto, o lado, a meia largura e a dobra de cada seção.
   * Com `colunas` = 3 a nervura do meio fica separada (dobra em V); com 2 é uma fita simples.
   */
  addLamina(
    slot: SlotVegetacao,
    linhas: readonly { readonly p: Vec3; readonly lado: Vec3; readonly meia: number; readonly dobra: number }[],
    colunas: 2 | 3,
    uvRect: UvRect = [0, 0, 1, 1],
  ): void {
    const n = linhas.length;
    if (n < 2) return;
    const [u0, v0, u1, v1] = uvRect;
    const aneis: number[][] = [];
    for (let k = 0; k < n; k++) {
      const s = linhas[k]!;
      const frente = norm3(sub3(linhas[Math.min(n - 1, k + 1)]!.p, linhas[Math.max(0, k - 1)]!.p));
      const lado = norm3(s.lado);
      let up = norm3(cross3(lado, frente));
      if (up[2] < 0) up = scale3(up, -1);
      const t = k / (n - 1);
      const anel: number[] = [];
      for (let c = 0; c < colunas; c++) {
        const i = colunas === 3 ? c - 1 : c * 2 - 1;
        const p = add3(s.p, add3(scale3(lado, i * s.meia), scale3(up, Math.abs(i) * s.dobra)));
        const nrm = norm3(add3(up, scale3(lado, -i * 0.3)));
        anel.push(this.pushV(p, nrm, u0 + (u1 - u0) * (i + 1) * 0.5, v0 + (v1 - v0) * t, -1, -1, 0.15 + 0.8 * t));
      }
      aneis.push(anel);
    }
    for (let k = 0; k < n - 1; k++) {
      const a = aneis[k]!;
      const b = aneis[k + 1]!;
      for (let c = 0; c < colunas - 1; c++) {
        this.tri(slot, a[c]!, a[c + 1]!, b[c + 1]!);
        this.tri(slot, a[c]!, b[c + 1]!, b[c]!);
      }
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
