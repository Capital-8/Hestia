import { ConstrutorMalha } from './construtorMalha.ts';
import {
  add3,
  cross3,
  len3,
  mix3,
  norm3,
  sampleCurve,
  scale3,
  sub3,
  type SlotVegetacao,
  type UvRect,
  type Vec3,
} from './geradorBase.ts';

/** Nível de detalhe: 0 perto, 1 meia distância, 2 longe. */
export type Lod = 0 | 1 | 2;

const RECTS: readonly UvRect[] = [
  [0.004, 0.004, 0.496, 0.496],
  [0.504, 0.004, 0.996, 0.496],
  [0.004, 0.504, 0.496, 0.996],
  [0.504, 0.504, 0.996, 0.996],
];

/** Um dos quatro raminhos do atlas; o quarto (folha velha) aparece pouco. */
export function quadrante(r: number): UvRect {
  return RECTS[r < 0.32 ? 0 : r < 0.64 ? 1 : r < 0.93 ? 2 : 3]!;
}

export interface Cartao {
  slot: SlotVegetacao;
  /** Centro do raminho. */
  c: Vec3;
  /** Da base para a ponta. */
  dir: Vec3;
  /** Largura do raminho (perpendicular a `dir`). */
  lado: Vec3;
  comp: number;
  larg: number;
  uv: UvRect;
  /** Centro usado para as normais de volume (a copa sombreia como massa, não como chapas soltas). */
  centro: Vec3;
  volume: number;
  /** Só dois triângulos, dobrados na diagonal (copas com muitas cartelas). */
  diagonal?: boolean;
  /** A frente da cartela olha para fora da massa: o verso não vira a normal para longe de quem vê. */
  paraFora?: boolean;
}

export class ConstrutorNovas extends ConstrutorMalha {
  readonly lod: Lod;

  constructor(lod: Lod) {
    super();
    this.lod = lod;
  }

  /** Acesso direto à malha para os geradores que montam os próprios anéis. */
  vertice(p: Vec3, n: Vec3, u: number, v: number, galho: number, folha: number): number {
    return this.pushV(p, n, u, v, -1, galho, folha);
  }

  triangulo(slot: SlotVegetacao, a: number, b: number, c: number): void {
    this.tri(slot, a, b, c);
  }

  /** Cartela de raminho: dobrada no meio perto e a meia distância; um retângulo só ao longe. */
  cartao(k: Cartao, escala = 1): void {
    const f = norm3(k.dir);
    let r = norm3(sub3(k.lado, scale3(f, k.lado[0] * f[0] + k.lado[1] * f[1] + k.lado[2] * f[2])));
    if (len3(sub3(k.lado, scale3(f, 0))) < 1e-6) r = [1, 0, 0];
    let up = norm3(cross3(r, f));
    const fora = k.paraFora ? sub3(k.c, k.centro) : ([0, 0, 1] as Vec3);
    if (up[0] * fora[0] + up[1] * fora[1] + up[2] * fora[2] < 0) {
      up = scale3(up, -1);
      r = scale3(r, -1);
    }
    const comp = k.comp * escala;
    const hw = k.larg * escala * 0.5;
    const base = sub3(k.c, scale3(f, comp * 0.5));
    const [u0, v0, u1, v1] = k.uv;
    const um = (u0 + u1) * 0.5;
    const normal = (p: Vec3): Vec3 => norm3(mix3(up, norm3(sub3(p, k.centro)), k.volume));
    const v = (p: Vec3, u: number, t: number, peso: number): number => this.pushV(p, normal(p), u, t, -1, -1, peso);
    const ponta = add3(base, scale3(f, comp));
    if (this.lod === 2) {
      const a = v(add3(base, scale3(r, -hw)), u0, v0, 0.35);
      const b = v(add3(base, scale3(r, hw)), u1, v0, 0.35);
      const c = v(add3(ponta, scale3(r, hw)), u1, v1, 1);
      const d = v(add3(ponta, scale3(r, -hw)), u0, v1, 1);
      this.tri(k.slot, a, b, c);
      this.tri(k.slot, a, c, d);
      return;
    }
    const asa = scale3(up, hw * 0.34);
    if (k.diagonal) {
      const a = v(add3(base, scale3(r, -hw)), u0, v0, 0.35);
      const b = v(add3(add3(base, scale3(r, hw)), asa), u1, v0, 0.35);
      const c = v(add3(ponta, scale3(r, hw)), u1, v1, 1);
      const d = v(add3(add3(ponta, scale3(r, -hw)), asa), u0, v1, 1);
      this.tri(k.slot, a, b, c);
      this.tri(k.slot, a, c, d);
      return;
    }
    const bl = v(add3(add3(base, scale3(r, -hw * 0.94)), asa), u0, v0, 0.35);
    const bc = v(base, um, v0, 0.35);
    const br = v(add3(add3(base, scale3(r, hw * 0.94)), asa), u1, v0, 0.35);
    const queda = scale3(up, -comp * 0.09);
    const tl = v(add3(add3(add3(ponta, scale3(r, -hw * 0.94)), asa), queda), u0, v1, 1);
    const tc = v(add3(ponta, queda), um, v1, 1);
    const tr = v(add3(add3(add3(ponta, scale3(r, hw * 0.94)), asa), queda), u1, v1, 1);
    this.tri(k.slot, bl, bc, tc);
    this.tri(k.slot, bl, tc, tl);
    this.tri(k.slot, bc, br, tr);
    this.tri(k.slot, bc, tr, tc);
  }

  /**
   * Galho curvo que afina. Menos anéis e lados ao longe; o caminho é o mesmo nos três níveis. `uvV` repete a casca ao
   * longo do galho.
   */
  galho(pts: readonly Vec3[], rads: readonly number[], lados: number, passos = 3, uvU = 1, uvV = 0.6, raiz = 0): void {
    const n = this.lod === 0 ? passos : this.lod === 1 ? Math.max(1, passos - 1) : 1;
    const curva = sampleCurve(pts, rads, n);
    const s = this.lod === 0 ? lados : this.lod === 1 ? Math.max(3, Math.ceil(lados * 0.65)) : Math.max(3, Math.ceil(lados * 0.4));
    this.addTaperedTube('casca', curva.pts, curva.rads, s, uvU, uvV, raiz);
  }

  /** Fruto oval (coco, manga) com a casca no slot do capitel. */
  fruto(centro: Vec3, raio: number, alongado: number): void {
    const seg = this.lod === 0 ? 8 : this.lod === 1 ? 5 : 4;
    const aneis = this.lod === 0 ? 6 : this.lod === 1 ? 4 : 3;
    const idx: number[][] = [];
    for (let i = 0; i <= aneis; i++) {
      const t = i / aneis;
      const th = t * Math.PI;
      const anel: number[] = [];
      for (let j = 0; j <= seg; j++) {
        const a = (j / seg) * Math.PI * 2;
        const n: Vec3 = [Math.sin(th) * Math.cos(a), Math.sin(th) * Math.sin(a), Math.cos(th)];
        const p: Vec3 = [centro[0] + n[0] * raio, centro[1] + n[1] * raio, centro[2] + n[2] * raio * alongado];
        anel.push(this.pushV(p, n, j / seg, t, -1, -1, 0.3));
      }
      idx.push(anel);
    }
    for (let i = 0; i < aneis; i++) {
      for (let j = 0; j < seg; j++) {
        this.tri('capitel', idx[i]![j]!, idx[i + 1]![j]!, idx[i + 1]![j + 1]!);
        this.tri('capitel', idx[i]![j]!, idx[i + 1]![j + 1]!, idx[i]![j + 1]!);
      }
    }
  }

  /** Maior largura (X ou Y) e altura do que foi desenhado. */
  caixa(): { largura: number; topo: number } {
    let x0 = 0;
    let x1 = 0;
    let y0 = 0;
    let y1 = 0;
    let z1 = 0;
    for (let i = 0; i < this.pos.length; i += 3) {
      x0 = Math.min(x0, this.pos[i]!);
      x1 = Math.max(x1, this.pos[i]!);
      y0 = Math.min(y0, this.pos[i + 1]!);
      y1 = Math.max(y1, this.pos[i + 1]!);
      z1 = Math.max(z1, this.pos[i + 2]!);
    }
    return { largura: Math.max(x1 - x0, y1 - y0), topo: z1 };
  }

  /** Ajusta a planta à altura e ao diâmetro pedidos (os mesmos fatores nos três níveis). */
  ajustar(fxy: number, fz: number): void {
    for (let i = 0; i < this.pos.length; i += 3) {
      this.pos[i] = this.pos[i]! * fxy;
      this.pos[i + 1] = this.pos[i + 1]! * fxy;
      this.pos[i + 2] = this.pos[i + 2]! * fz;
    }
  }
}

/** Direção unitária a partir do azimute e da elevação (rad). */
export function dirDe(azimute: number, elevacao: number): Vec3 {
  return [Math.cos(azimute) * Math.cos(elevacao), Math.sin(azimute) * Math.cos(elevacao), Math.sin(elevacao)];
}

/** Quantos cartões cada nível usa de um grupo e quanto eles crescem para manter a massa. */
export function reducao(lod: Lod, total: number): { n: number; escala: number } {
  if (lod === 0) return { n: total, escala: 1 };
  const n = Math.max(1, Math.round(total * (lod === 1 ? 0.45 : 0.17)));
  return { n, escala: Math.min(lod === 1 ? 1.4 : 2.1, Math.sqrt(total / n) * (lod === 1 ? 0.97 : 0.92)) };
}
