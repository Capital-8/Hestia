/**
 * Linha do tempo e interpolação pura de câmera e hora para **Vídeo por cenas** e **transição
 * suave ao clicar numa cena** (`G-video`).
 *
 * A matemática (Catmull-Rom para posição, smoothstep, quaternion SLERP para orientação e
 * interpolação de hora com wrap de 24 h) espelha 1:1 a do backend Rust (`job/video.rs`) para que
 * a prévia em tempo real bata com o vídeo offline frame a frame.
 */

import type { RenderSavedView, RenderVideoClip, RenderVideoSettings, RenderVideoTransition } from '@hestia/model';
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

/** Ponto-chave resolvido na linha do tempo (cena + instante de início em segundos). */
export interface KeyframeVideo {
  slot: number;
  timestampS: number;
  durationS: number;
  transition: RenderVideoTransition;
  animateHour: boolean;
  camera: SceneCamera;
  hour?: number;
}

export interface EstadoFrameVideo {
  camera: SceneCamera;
  hour?: number;
  clipIndex: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function smoothstep(t: number): number {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function mul(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

function length(v: Vec3): number {
  return Math.hypot(v.x, v.y, v.z);
}

function normalize(v: Vec3, fallback: Vec3 = { x: 0, y: 0, z: 1 }): Vec3 {
  const len = length(v);
  return len > 1e-6 ? mul(v, 1 / len) : { ...fallback };
}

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
function quatDeCamera(cam: Pick<SceneCamera, 'position' | 'target' | 'up'>): Quat {
  const f = normalize(sub(cam.target, cam.position), { x: 0, y: 0, z: -1 });
  const r = normalize(cross(f, cam.up), { x: 1, y: 0, z: 0 });
  const u = normalize(cross(r, f), { x: 0, y: 1, z: 0 });
  // Matriz de base com colunas (r, u, -f) -> quaternion.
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

function forwardUpDeQuat(q: Quat): { forward: Vec3; up: Vec3 } {
  const { x, y, z, w } = q;
  // Segunda coluna (up) e -terceira coluna (forward = -col2) da matriz R(q).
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

/** Duração de um segmento entre `clip[i]` e a próxima cena (`hold` na última cena também soma `durationS`). */
function duracaoSegmento(clips: readonly RenderVideoClip[], index: number): number {
  const clip = clips[index];
  if (!clip) return 0;
  if (clips.length === 1) return Math.max(0.25, clip.durationS);
  if (index === clips.length - 1) return clip.transition === 'hold' ? Math.max(0.25, clip.durationS) : 0;
  return Math.max(0.25, clip.durationS);
}

/** Duração total da sequência de clipes em segundos. */
export function duracaoTotalVideo(clips: readonly RenderVideoClip[]): number {
  let total = 0;
  for (let i = 0; i < clips.length; i += 1) total += duracaoSegmento(clips, i);
  return total;
}

/** Total de quadros para `durationSeconds × fps` (mínimo 1 quando há duração > 0). */
export function totalQuadrosVideo(durationSeconds: number, fps: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || !Number.isFinite(fps) || fps <= 0) return 0;
  return Math.max(1, Math.round(durationSeconds * fps));
}

/** Nome padronizado da sequência PNG (`frame_00001.png` em base 1). */
export function nomeQuadroPng(frame1Based: number): string {
  const n = Math.max(1, Math.trunc(frame1Based));
  return `frame_${String(n).padStart(5, '0')}.png`;
}

/** Resolve clipes do vídeo cruzando com `RenderSavedView[]`; clipes cujo slot não existe são ignorados. */
export function resolverClipesPadrao(views: readonly RenderSavedView[], video?: RenderVideoSettings): RenderVideoClip[] {
  const mapa = new Set(views.map((v) => v.slot));
  if (video && video.clips.length > 0) {
    const validos = video.clips.filter((c) => mapa.has(c.slot));
    if (validos.length > 0) return validos;
  }
  return views.map((v) => ({ slot: v.slot, durationS: 4, transition: 'smooth', animateHour: false }));
}

/** Constrói keyframes com timestamps monotônicos prontos para prévia e `render.video.request`. */
export function construirKeyframesDeVideo(
  views: readonly RenderSavedView[],
  clips: readonly RenderVideoClip[],
): KeyframeVideo[] {
  const porSlot = new Map(views.map((v) => [v.slot, v]));
  const resolvidos = clips.filter((c) => porSlot.has(c.slot));
  const out: KeyframeVideo[] = [];
  let tempo = 0;
  for (let i = 0; i < resolvidos.length; i += 1) {
    const c = resolvidos[i]!;
    const v = porSlot.get(c.slot)!;
    const dur = duracaoSegmento(resolvidos, i);
    out.push({
      slot: v.slot,
      timestampS: tempo,
      durationS: dur,
      transition: c.transition,
      animateHour: c.animateHour === true,
      camera: {
        projection: v.camera.projection,
        position: { ...v.camera.position },
        target: { ...v.camera.target },
        up: { ...v.camera.up },
        fovY: v.camera.fovY,
        orthoHeight: v.camera.orthoHeight,
        near: v.camera.near,
        far: v.camera.far,
      },
      ...(v.atmosphere ? { hour: v.atmosphere.timeOfDay } : {}),
    });
    tempo += dur;
  }
  return out;
}

/** Transição suave direta entre duas câmeras `a -> b` em `u ∈ [0, 1]` (para clique em cena). */
export function interpolarTransicaoCamera(a: SceneCamera, b: SceneCamera, u: number): SceneCamera {
  const s = smoothstep(u);
  const pos = add(mul(a.position, 1 - s), mul(b.position, s));
  const q = slerpQuat(quatDeCamera(a), quatDeCamera(b), s);
  const { forward, up } = forwardUpDeQuat(q);
  const distA = Math.max(0.01, length(sub(a.target, a.position)));
  const distB = Math.max(0.01, length(sub(b.target, b.position)));
  const dist = distA + (distB - distA) * s;
  return {
    projection: b.projection,
    position: pos,
    target: add(pos, mul(forward, dist)),
    up,
    fovY: a.fovY + (b.fovY - a.fovY) * s,
    orthoHeight: a.orthoHeight + (b.orthoHeight - a.orthoHeight) * s,
    near: a.near + (b.near - a.near) * s,
    far: a.far + (b.far - a.far) * s,
  };
}

/** Avalia câmera e hora interpoladas no instante `timeS` da sequência de keyframes. */
export function interpolarCameraEmTempo(keyframes: readonly KeyframeVideo[], timeS: number): EstadoFrameVideo | null {
  if (keyframes.length === 0) return null;
  if (keyframes.length === 1) {
    const k = keyframes[0]!;
    return { camera: k.camera, ...(k.hour !== undefined ? { hour: k.hour } : {}), clipIndex: 0 };
  }
  const t = Math.max(0, timeS);
  let idx = keyframes.length - 1;
  for (let i = 0; i < keyframes.length - 1; i += 1) {
    const cur = keyframes[i]!;
    const end = cur.timestampS + cur.durationS;
    if (t < end || i === keyframes.length - 1) {
      idx = i;
      break;
    }
  }
  const k1 = keyframes[idx]!;
  if (idx >= keyframes.length - 1) {
    return { camera: k1.camera, ...(k1.hour !== undefined ? { hour: k1.hour } : {}), clipIndex: idx };
  }
  const k2 = keyframes[idx + 1]!;
  const span = Math.max(1e-4, k1.durationS);
  const u = clamp((t - k1.timestampS) / span, 0, 1);

  if (k1.transition === 'cut' || k1.transition === 'hold') {
    const targetKey = k1.transition === 'cut' && u >= 1 ? k2 : k1;
    return { camera: targetKey.camera, ...(targetKey.hour !== undefined ? { hour: targetKey.hour } : {}), clipIndex: idx };
  }

  const s = smoothstep(u);
  const k0 = keyframes[Math.max(0, idx - 1)]!;
  const k3 = keyframes[Math.min(keyframes.length - 1, idx + 2)]!;
  const pos = catmullRomVec3(k0.camera.position, k1.camera.position, k2.camera.position, k3.camera.position, s);
  const q = slerpQuat(quatDeCamera(k1.camera), quatDeCamera(k2.camera), s);
  const { forward, up } = forwardUpDeQuat(q);
  const dist1 = Math.max(0.01, length(sub(k1.camera.target, k1.camera.position)));
  const dist2 = Math.max(0.01, length(sub(k2.camera.target, k2.camera.position)));
  const dist = dist1 + (dist2 - dist1) * s;
  const fovY = k1.camera.fovY + (k2.camera.fovY - k1.camera.fovY) * s;
  const orthoHeight = k1.camera.orthoHeight + (k2.camera.orthoHeight - k1.camera.orthoHeight) * s;
  const near = k1.camera.near + (k2.camera.near - k1.camera.near) * s;
  const far = k1.camera.far + (k2.camera.far - k1.camera.far) * s;
  const hour =
    k1.animateHour && k1.hour !== undefined && k2.hour !== undefined
      ? interpolarHora(k1.hour, k2.hour, s)
      : k1.hour;

  return {
    camera: {
      projection: k1.camera.projection,
      position: pos,
      target: add(pos, mul(forward, dist)),
      up,
      fovY,
      orthoHeight,
      near,
      far,
    },
    ...(hour !== undefined ? { hour } : {}),
    clipIndex: idx,
  };
}
