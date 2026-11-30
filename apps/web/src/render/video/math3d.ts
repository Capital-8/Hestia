import type { RenderVideoEasing } from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface Quat {
  x: number;
  y: number;
  z: number;
  w: number;
}

export const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

export function smoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

/** Curva de suavização idêntica à do backend Rust (`apply_easing`). */
export function aplicarEasing(u: number, easing: RenderVideoEasing | 'smooth' = 'ease-in-out'): number {
  const t = clamp(u, 0, 1);
  switch (easing) {
    case 'linear':
      return t;
    case 'ease-in':
      return t * t * t;
    case 'ease-out': {
      const inv = 1 - t;
      return 1 - inv * inv * inv;
    }
    case 'ease-in-out':
    case 'smooth':
    default:
      return smoothstep(t);
  }
}

export const sub = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
export const add = (a: Vec3, b: Vec3): Vec3 => ({ x: a.x + b.x, y: a.y + b.y, z: a.z + b.z });
export const mul = (a: Vec3, s: number): Vec3 => ({ x: a.x * s, y: a.y * s, z: a.z * s });
export const length = (v: Vec3): number => Math.hypot(v.x, v.y, v.z);

const cross = (a: Vec3, b: Vec3): Vec3 => ({
  x: a.y * b.z - a.z * b.y,
  y: a.z * b.x - a.x * b.z,
  z: a.x * b.y - a.y * b.x,
});

const normalize = (v: Vec3, fallback: Vec3 = { x: 0, y: 0, z: 1 }): Vec3 => {
  const len = length(v);
  return len > 1e-6 ? mul(v, 1 / len) : { ...fallback };
};

/** Catmull-Rom uniforme para 4 pontos de controle (`p1 -> p2` em `u ∈ [0,1]`). */
export function catmullRomVec3(p0: Vec3, p1: Vec3, p2: Vec3, p3: Vec3, u: number): Vec3 {
  const t = clamp(u, 0, 1);
  const t2 = t * t;
  const t3 = t2 * t;
  return {
    x: 0.5 * (2 * p1.x + (-p0.x + p2.x) * t + (2 * p0.x - 5 * p1.x + 4 * p2.x - p3.x) * t2 + (-p0.x + 3 * p1.x - 3 * p2.x + p3.x) * t3),
    y: 0.5 * (2 * p1.y + (-p0.y + p2.y) * t + (2 * p0.y - 5 * p1.y + 4 * p2.y - p3.y) * t2 + (-p0.y + 3 * p1.y - 3 * p2.y + p3.y) * t3),
    z: 0.5 * (2 * p1.z + (-p0.z + p2.z) * t + (2 * p0.z - 5 * p1.z + 4 * p2.z - p3.z) * t2 + (-p0.z + 3 * p1.z - 3 * p2.z + p3.z) * t3),
  };
}

/** Constrói quaternion de orientação a partir de `(position, target, up)`. */
export function quatDeCamera(cam: Pick<SceneCamera, 'position' | 'target' | 'up'>): Quat {
  const f = normalize(sub(cam.target, cam.position), { x: 0, y: 0, z: -1 });
  const r = normalize(cross(f, cam.up), { x: 1, y: 0, z: 0 });
  const u = normalize(cross(r, f), { x: 0, y: 1, z: 0 });
  const b0 = r.x, b1 = u.x, b2 = -f.x;
  const c0 = r.y, c1 = u.y, c2 = -f.y;
  const d0 = r.z, d1 = u.z, d2 = -f.z;
  const trace = b0 + c1 + d2;
  let q: Quat;
  if (trace > 0) {
    const s = Math.sqrt(trace + 1) * 2;
    q = { w: 0.25 * s, x: (d1 - c2) / s, y: (b2 - d0) / s, z: (c0 - b1) / s };
  } else if (b0 > c1 && b0 > d2) {
    const s = Math.sqrt(1 + b0 - c1 - d2) * 2;
    q = { w: (d1 - c2) / s, x: 0.25 * s, y: (b1 + c0) / s, z: (b2 + d0) / s };
  } else if (c1 > d2) {
    const s = Math.sqrt(1 + c1 - b0 - d2) * 2;
    q = { w: (b2 - d0) / s, x: (b1 + c0) / s, y: 0.25 * s, z: (c2 + d1) / s };
  } else {
    const s = Math.sqrt(1 + d2 - b0 - c1) * 2;
    q = { w: (c0 - b1) / s, x: (b2 + d0) / s, y: (c2 + d1) / s, z: 0.25 * s };
  }
  const qLen = Math.hypot(q.x, q.y, q.z, q.w) || 1;
  return { x: q.x / qLen, y: q.y / qLen, z: q.z / qLen, w: q.w / qLen };
}

export function forwardUpDeQuat(q: Quat): { forward: Vec3; up: Vec3 } {
  const { x, y, z, w } = q;
  const up: Vec3 = {
    x: 2 * (x * y - z * w),
    y: 1 - 2 * (x * x + z * z),
    z: 2 * (y * z + x * w),
  };
  const back: Vec3 = {
    x: 2 * (x * z + y * w),
    y: 2 * (y * z - x * w),
    z: 1 - 2 * (x * x + y * y),
  };
  return { forward: normalize(mul(back, -1)), up: normalize(up) };
}

export function slerpQuat(a: Quat, bIn: Quat, t: number): Quat {
  let b = bIn;
  let cos = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w;
  if (cos < 0) {
    cos = -cos;
    b = { x: -b.x, y: -b.y, z: -b.z, w: -b.w };
  }
  const u = clamp(t, 0, 1);
  if (cos > 0.9995) {
    const q = {
      x: a.x + (b.x - a.x) * u,
      y: a.y + (b.y - a.y) * u,
      z: a.z + (b.z - a.z) * u,
      w: a.w + (b.w - a.w) * u,
    };
    const n = Math.hypot(q.x, q.y, q.z, q.w) || 1;
    return { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n };
  }
  const theta0 = Math.acos(clamp(cos, -1, 1));
  const sin0 = Math.sin(theta0);
  const s0 = Math.sin((1 - u) * theta0) / sin0;
  const s1 = Math.sin(u * theta0) / sin0;
  return {
    x: s0 * a.x + s1 * b.x,
    y: s0 * a.y + s1 * b.y,
    z: s0 * a.z + s1 * b.z,
    w: s0 * a.w + s1 * b.w,
  };
}

/** Interpola hora do dia `0..24` pelo menor caminho quando cruza a meia-noite (`|Δh| > 12`). */
export function interpolarHora(h0: number, h1: number, t: number): number {
  let diff = h1 - h0;
  if (diff > 12) diff -= 24;
  else if (diff < -12) diff += 24;
  const h = h0 + diff * clamp(t, 0, 1);
  return ((h % 24) + 24) % 24;
}
