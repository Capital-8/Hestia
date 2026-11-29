/**
 * Linha do tempo e interpolação pura de câmera e hora para **Vídeo por cenas** e **transição
 * suave ao clicar numa cena** (`G-video`).
 *
 * A matemática (Catmull-Rom para posição, smoothstep, quaternion SLERP para orientação e
 * interpolação de hora com wrap de 24 h) espelha 1:1 a do backend Rust (`job/video.rs`) para que
 * a prévia em tempo real bata com o vídeo offline frame a frame.
 */

import type {
  RenderSavedView,
  RenderVideoClip,
  RenderVideoEasing,
  RenderVideoKeyframe,
  RenderVideoQuality,
  RenderVideoSettings,
  RenderVideoTransition,
} from '@hestia/model';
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

/** Ponto-chave resolvido na linha do tempo (cena ou keyframe direto + instante de início em segundos). */
export interface KeyframeVideo {
  id?: string;
  name?: string;
  slot: number;
  timestampS: number;
  durationS: number;
  transition: RenderVideoTransition;
  easing?: RenderVideoEasing;
  animateHour: boolean;
  camera: SceneCamera;
  hour?: number;
  focusDistanceM?: number;
  apertureFStop?: number;
  thumb?: string;
}

export interface EstadoFrameVideo {
  camera: SceneCamera;
  hour?: number;
  focusDistanceM?: number;
  apertureFStop?: number;
  clipIndex: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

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

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function mul(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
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

/** Constrói `KeyframeVideo[]` a partir dos keyframes diretos editáveis da timeline (`G-profissional`). */
export function construirKeyframesDiretos(
  keyframes: readonly RenderVideoKeyframe[],
  opts: { hourTrackEnabled?: boolean; dofTrackEnabled?: boolean } = {},
): KeyframeVideo[] {
  const sorted = [...keyframes].sort((a, b) => a.timeS - b.timeS);
  const hourEnabled = opts.hourTrackEnabled !== false;
  const dofEnabled = opts.dofTrackEnabled === true;
  return sorted.map((k, idx) => {
    const next = sorted[idx + 1];
    const span = next
      ? Math.max(0.25, next.timeS - k.timeS)
      : k.transition === 'hold'
        ? 2
        : 0;
    return {
      id: k.id,
      ...(k.name ? { name: k.name } : {}),
      slot: k.sourceSlot ?? idx + 1,
      timestampS: k.timeS,
      durationS: span,
      transition: k.transition ?? 'smooth',
      easing: k.easing ?? 'ease-in-out',
      animateHour: hourEnabled,
      camera: {
        projection: k.camera.projection,
        position: { ...k.camera.position },
        target: { ...k.camera.target },
        up: { ...k.camera.up },
        fovY: k.camera.fovY,
        orthoHeight: k.camera.orthoHeight,
        near: k.camera.near,
        far: k.camera.far,
      },
      ...(hourEnabled && k.hour !== undefined ? { hour: k.hour } : {}),
      ...(dofEnabled && k.focusDistanceM !== undefined ? { focusDistanceM: k.focusDistanceM } : {}),
      ...(dofEnabled && k.apertureFStop !== undefined ? { apertureFStop: k.apertureFStop } : {}),
      ...(k.thumb ? { thumb: k.thumb } : {}),
    };
  });
}

/** Resolve keyframes ativos do projeto: usa timeline direta quando presente, ou clipes legados por cenas. */
export function resolverKeyframesAtivos(
  views: readonly RenderSavedView[],
  video?: RenderVideoSettings,
): KeyframeVideo[] {
  if (video?.keyframes && video.keyframes.length > 0) {
    return construirKeyframesDiretos(video.keyframes, {
      hourTrackEnabled: video.hourTrackEnabled,
      dofTrackEnabled: video.dofTrackEnabled,
    });
  }
  const clipes = resolverClipesPadrao(views, video);
  return construirKeyframesDeVideo(views, clipes);
}

/** Duração total de uma lista resolvida de keyframes em segundos. */
export function duracaoTotalKeyframes(keyframes: readonly KeyframeVideo[]): number {
  if (keyframes.length === 0) return 0;
  if (keyframes.length === 1) return Math.max(0.25, keyframes[0]!.durationS || 4);
  const last = keyframes[keyframes.length - 1]!;
  return Math.max(0, last.timestampS + (last.transition === 'hold' ? last.durationS : 0));
}

/** Converte cenas salvas em pontos-chave diretos da timeline com um clique (`G-profissional`). */
export function converterCenasParaKeyframes(
  views: readonly RenderSavedView[],
  duracaoPadraoS = 4,
): RenderVideoKeyframe[] {
  const step = Math.max(0.25, duracaoPadraoS);
  return views.map((v, i) => ({
    id: `kf-scene-${v.slot}-${i + 1}`,
    timeS: Number((i * step).toFixed(2)),
    sourceSlot: v.slot,
    ...(v.name ? { name: v.name } : {}),
    easing: 'ease-in-out' as const,
    transition: 'smooth' as const,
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
    ...(v.thumb ? { thumb: v.thumb } : {}),
  }));
}

/** Adiciona um ponto de câmera ao final da timeline a partir da vista atual do render. */
export function adicionarKeyframeDaCamera(
  keyframes: readonly RenderVideoKeyframe[],
  camera: SceneCamera,
  opts: {
    name?: string;
    hour?: number;
    focusDistanceM?: number;
    apertureFStop?: number;
    duracaoPadraoS?: number;
    thumb?: string;
  } = {},
): RenderVideoKeyframe[] {
  const sorted = [...keyframes].sort((a, b) => a.timeS - b.timeS);
  const last = sorted[sorted.length - 1];
  const step = Math.max(0.25, opts.duracaoPadraoS ?? 4);
  const nextTime = last ? Number((last.timeS + step).toFixed(2)) : 0;
  const idx = sorted.length + 1;
  const novo: RenderVideoKeyframe = {
    id: `kf-${Date.now().toString(36)}-${idx}`,
    timeS: nextTime,
    ...(opts.name ? { name: opts.name } : {}),
    easing: 'ease-in-out',
    transition: 'smooth',
    camera: {
      projection: camera.projection,
      position: { ...camera.position },
      target: { ...camera.target },
      up: { ...camera.up },
      fovY: camera.fovY,
      orthoHeight: camera.orthoHeight,
      near: camera.near,
      far: camera.far,
    },
    ...(opts.hour !== undefined ? { hour: opts.hour } : {}),
    ...(opts.focusDistanceM !== undefined ? { focusDistanceM: opts.focusDistanceM } : {}),
    ...(opts.apertureFStop !== undefined ? { apertureFStop: opts.apertureFStop } : {}),
    ...(opts.thumb ? { thumb: opts.thumb } : {}),
  };
  return [...sorted, novo];
}

/** Move um keyframe no tempo preservando separação mínima de 0,25 s em relação aos vizinhos. */
export function moverTempoKeyframe(
  keyframes: readonly RenderVideoKeyframe[],
  id: string,
  novoTempoS: number,
): RenderVideoKeyframe[] {
  const sorted = [...keyframes].sort((a, b) => a.timeS - b.timeS);
  const idx = sorted.findIndex((k) => k.id === id);
  if (idx < 0) return sorted;
  const minT = idx === 0 ? 0 : sorted[idx - 1]!.timeS + 0.25;
  const maxT = idx === sorted.length - 1 ? 3600 : Math.max(minT, sorted[idx + 1]!.timeS - 0.25);
  const clamped = Number(clamp(novoTempoS, minT, maxT).toFixed(2));
  return sorted.map((k, i) => (i === idx ? { ...k, timeS: clamped } : k));
}

/** Altera a duração do trecho `[index -> index + 1]` deslocando os keyframes posteriores. */
export function atualizarDuracaoTrecho(
  keyframes: readonly RenderVideoKeyframe[],
  index: number,
  duracaoS: number,
): RenderVideoKeyframe[] {
  const sorted = [...keyframes].sort((a, b) => a.timeS - b.timeS);
  if (index < 0 || index >= sorted.length - 1) return sorted;
  const atual = sorted[index]!;
  const prox = sorted[index + 1]!;
  const novaDur = clamp(duracaoS, 0.25, 120);
  const delta = novaDur - (prox.timeS - atual.timeS);
  return sorted.map((k, i) => (i > index ? { ...k, timeS: Number(Math.max(0, k.timeS + delta).toFixed(2)) } : k));
}

/** Duplica um keyframe logo após o original, deslocando os posteriores. */
export function duplicarKeyframe(keyframes: readonly RenderVideoKeyframe[], id: string): RenderVideoKeyframe[] {
  const sorted = [...keyframes].sort((a, b) => a.timeS - b.timeS);
  const idx = sorted.findIndex((k) => k.id === id);
  if (idx < 0) return sorted;
  const orig = sorted[idx]!;
  const step = 2;
  const clone: RenderVideoKeyframe = {
    ...structuredClone(orig),
    id: `${orig.id}-copy-${sorted.length + 1}`,
    timeS: Number((orig.timeS + step).toFixed(2)),
    ...(orig.name ? { name: `${orig.name} (2)` } : {}),
  };
  const next: RenderVideoKeyframe[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const cur = sorted[i]!;
    if (i <= idx) next.push(cur);
    if (i === idx) next.push(clone);
    if (i > idx) next.push({ ...cur, timeS: Number((cur.timeS + step).toFixed(2)) });
  }
  return next;
}

/** Remove um keyframe pelo id (se remover o primeiro, realinha `t = 0` se desejado apenas mantém ordem). */
export function removerKeyframe(keyframes: readonly RenderVideoKeyframe[], id: string): RenderVideoKeyframe[] {
  return [...keyframes].filter((k) => k.id !== id).sort((a, b) => a.timeS - b.timeS);
}

/** Reordena pontos preservando os carimbos de tempo crescentes dos slots. */
export function reordenarKeyframe(
  keyframes: readonly RenderVideoKeyframe[],
  deIndex: number,
  paraIndex: number,
): RenderVideoKeyframe[] {
  const sorted = [...keyframes].sort((a, b) => a.timeS - b.timeS);
  if (
    deIndex < 0 ||
    paraIndex < 0 ||
    deIndex >= sorted.length ||
    paraIndex >= sorted.length ||
    deIndex === paraIndex
  ) {
    return sorted;
  }
  const times = sorted.map((k) => k.timeS);
  const reordered = [...sorted];
  const [moved] = reordered.splice(deIndex, 1);
  if (!moved) return sorted;
  reordered.splice(paraIndex, 0, moved);
  return reordered.map((k, i) => ({ ...k, timeS: times[i]! }));
}

/** Avalia trilha contínua de hora do dia sem cortes bruscos entre pontos com hora definida. */
export function interpolarTrilhaHora(
  keyframes: readonly KeyframeVideo[],
  timeS: number,
  idxAtual?: number,
  sTrecho?: number,
): number | undefined {
  if (keyframes.length === 0) return undefined;
  let idx = idxAtual;
  if (idx === undefined) {
    idx = keyframes.length - 1;
    for (let i = 0; i < keyframes.length - 1; i += 1) {
      if (timeS < keyframes[i + 1]!.timestampS) {
        idx = i;
        break;
      }
    }
  }
  const k1 = keyframes[idx]!;
  if ((k1.transition === 'cut' || k1.transition === 'hold') && !k1.animateHour) {
    return k1.hour;
  }
  if (!k1.animateHour && k1.transition === 'smooth') {
    return k1.hour;
  }
  let prev: { t: number; h: number } | null = null;
  for (let i = 0; i <= idx; i += 1) {
    const h = keyframes[i]!.hour;
    if (h !== undefined) prev = { t: keyframes[i]!.timestampS, h };
  }
  let next: { t: number; h: number } | null = null;
  for (let i = idx + 1; i < keyframes.length; i += 1) {
    const h = keyframes[i]!.hour;
    if (h !== undefined) {
      next = { t: keyframes[i]!.timestampS, h };
      break;
    }
  }
  if (prev && next && next.t > prev.t) {
    const kNext = keyframes[idx + 1];
    const u =
      sTrecho !== undefined &&
      kNext &&
      Math.abs(prev.t - k1.timestampS) < 1e-6 &&
      Math.abs(next.t - kNext.timestampS) < 1e-6
        ? sTrecho
        : smoothstep((timeS - prev.t) / (next.t - prev.t));
    return interpolarHora(prev.h, next.h, u);
  }
  return prev?.h ?? next?.h;
}

/** Avalia trilha opcional de foco/abertura no instante `timeS`. */
export function interpolarTrilhaFoco(
  keyframes: readonly KeyframeVideo[],
  timeS: number,
): { focusDistanceM?: number; apertureFStop?: number } {
  const evalScalar = (pick: (k: KeyframeVideo) => number | undefined): number | undefined => {
    let prev: { t: number; v: number } | null = null;
    let next: { t: number; v: number } | null = null;
    for (const k of keyframes) {
      const v = pick(k);
      if (v === undefined) continue;
      if (k.timestampS <= timeS) prev = { t: k.timestampS, v };
      else if (!next) {
        next = { t: k.timestampS, v };
        break;
      }
    }
    if (prev && next && next.t > prev.t) {
      const u = smoothstep((timeS - prev.t) / (next.t - prev.t));
      return prev.v + (next.v - prev.v) * u;
    }
    return prev?.v ?? next?.v;
  };
  const focusDistanceM = evalScalar((k) => k.focusDistanceM);
  const apertureFStop = evalScalar((k) => k.apertureFStop);
  return {
    ...(focusDistanceM !== undefined ? { focusDistanceM } : {}),
    ...(apertureFStop !== undefined ? { apertureFStop } : {}),
  };
}

/** Estima tempo total de exportação em segundos a partir de resolução, fps, qualidade e amostras. */
export function estimarTempoExportacaoVideo(opts: {
  width: number;
  height: number;
  fps: number;
  durationS: number;
  quality: RenderVideoQuality;
  samplesPerFrame?: number;
}): { totalFrames: number; estimatedSeconds: number } {
  const totalFrames = totalQuadrosVideo(opts.durationS, opts.fps);
  if (totalFrames === 0) return { totalFrames: 0, estimatedSeconds: 0 };
  const pixelsFactor = Math.max(0.4, (opts.width * opts.height) / (1920 * 1080));
  const samples = opts.quality === 'fast' ? 2 : Math.max(1, opts.samplesPerFrame ?? 16);
  const perFrameS = (0.075 * samples + (opts.quality === 'final' ? 0.25 : 0.04)) * pixelsFactor;
  return {
    totalFrames,
    estimatedSeconds: Math.max(1, Math.round(totalFrames * perFrameS)),
  };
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

/** Avalia câmera, hora e foco interpolados no instante `timeS` da sequência de keyframes. */
export function interpolarCameraEmTempo(keyframes: readonly KeyframeVideo[], timeS: number): EstadoFrameVideo | null {
  if (keyframes.length === 0) return null;
  if (keyframes.length === 1) {
    const k = keyframes[0]!;
    return {
      camera: k.camera,
      ...(k.hour !== undefined ? { hour: k.hour } : {}),
      ...(k.focusDistanceM !== undefined ? { focusDistanceM: k.focusDistanceM } : {}),
      ...(k.apertureFStop !== undefined ? { apertureFStop: k.apertureFStop } : {}),
      clipIndex: 0,
    };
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
    return {
      camera: k1.camera,
      ...(k1.hour !== undefined ? { hour: k1.hour } : {}),
      ...(k1.focusDistanceM !== undefined ? { focusDistanceM: k1.focusDistanceM } : {}),
      ...(k1.apertureFStop !== undefined ? { apertureFStop: k1.apertureFStop } : {}),
      clipIndex: idx,
    };
  }
  const k2 = keyframes[idx + 1]!;
  const span = Math.max(1e-4, k1.durationS);
  const u = clamp((t - k1.timestampS) / span, 0, 1);

  if (k1.transition === 'cut' || k1.transition === 'hold') {
    const targetKey = k1.transition === 'cut' && u >= 1 ? k2 : k1;
    const hour = interpolarTrilhaHora(keyframes, t, idx, u);
    const foco = interpolarTrilhaFoco(keyframes, t);
    return {
      camera: targetKey.camera,
      ...(hour !== undefined ? { hour } : {}),
      ...foco,
      clipIndex: idx,
    };
  }

  const s = aplicarEasing(u, k1.easing ?? 'ease-in-out');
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
  const hour = interpolarTrilhaHora(keyframes, t, idx, s);
  const foco = interpolarTrilhaFoco(keyframes, t);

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
    ...foco,
    clipIndex: idx,
  };
}
