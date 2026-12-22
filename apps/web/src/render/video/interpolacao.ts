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
  RenderVideoSettings,
  RenderVideoTransition,
} from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';
import {
  adicionarKeyframeDaCamera,
  atualizarDuracaoTrecho,
  converterCenasParaKeyframes,
  duplicarKeyframe,
  estimarTempoExportacaoVideo,
  moverTempoKeyframe,
  removerKeyframe,
  reordenarKeyframe,
  resolverClipesPadrao,
  totalQuadrosVideo,
} from './timelineKeyframes.ts';

import {
  add,
  aplicarEasing,
  catmullRomVec3,
  clamp,
  forwardUpDeQuat,
  interpolarHora,
  length,
  mul,
  quatDeCamera,
  slerpQuat,
  smoothstep,
  sub,
  type Quat,
  type Vec3,
} from './math3d.ts';

export type { Quat, Vec3 };
export {
  adicionarKeyframeDaCamera,
  aplicarEasing,
  atualizarDuracaoTrecho,
  catmullRomVec3,
  converterCenasParaKeyframes,
  duplicarKeyframe,
  estimarTempoExportacaoVideo,
  interpolarHora,
  moverTempoKeyframe,
  removerKeyframe,
  reordenarKeyframe,
  resolverClipesPadrao,
  slerpQuat,
  smoothstep,
  totalQuadrosVideo,
};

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
  date?: string;
  focusDistanceM?: number;
  apertureFStop?: number;
  thumb?: string;
}

export interface EstadoFrameVideo {
  camera: SceneCamera;
  hour?: number;
  date?: string;
  focusDistanceM?: number;
  apertureFStop?: number;
  clipIndex: number;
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

/** Nome padronizado da sequência PNG (`frame_00001.png` em base 1). */
export function nomeQuadroPng(frame1Based: number): string {
  const n = Math.max(1, Math.trunc(frame1Based));
  return `frame_${String(n).padStart(5, '0')}.png`;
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
      ...(v.atmosphere ? { hour: v.atmosphere.timeOfDay, date: v.atmosphere.date } : {}),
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
      ...(k.date !== undefined ? { date: k.date } : {}),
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

function diasCivisDeData(data?: string): number | undefined {
  if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data)) return undefined;
  const [y, m, d] = data.split('-').map(Number);
  if (y === undefined || m === undefined || d === undefined) return undefined;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return undefined;
  return Math.floor(dt.getTime() / 86_400_000);
}

function dataDeDiasCivis(dias: number): string {
  const dt = new Date(Math.trunc(dias) * 86_400_000);
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Avalia trilha contínua de data e hora sem salto na meia-noite nem entre meses. */
export function interpolarTrilhaDataHora(
  keyframes: readonly KeyframeVideo[],
  timeS: number,
  idxAtual?: number,
  sTrecho?: number,
): { date?: string; hour?: number } {
  if (!keyframes.some((k) => k.date !== undefined)) {
    const hour = interpolarTrilhaHora(keyframes, timeS, idxAtual, sTrecho);
    return hour !== undefined ? { hour } : {};
  }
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
    return { ...(k1.date !== undefined ? { date: k1.date } : {}), ...(k1.hour !== undefined ? { hour: k1.hour } : {}) };
  }
  if (!k1.animateHour && k1.transition === 'smooth') {
    return { ...(k1.date !== undefined ? { date: k1.date } : {}), ...(k1.hour !== undefined ? { hour: k1.hour } : {}) };
  }
  let prev: { t: number; day: number; hour: number } | null = null;
  let lastDays: number | undefined;
  let lastHour = 12;
  for (let i = 0; i <= idx; i += 1) {
    const k = keyframes[i]!;
    const d = diasCivisDeData(k.date);
    if (d !== undefined) lastDays = d;
    if (k.hour !== undefined) lastHour = k.hour;
    if ((k.date !== undefined || k.hour !== undefined) && lastDays !== undefined) {
      prev = { t: k.timestampS, day: lastDays, hour: lastHour };
    }
  }
  let next: { t: number; day: number; hour: number } | null = null;
  let nextDays = lastDays;
  let nextHour = lastHour;
  for (let i = idx + 1; i < keyframes.length; i += 1) {
    const k = keyframes[i]!;
    const d = diasCivisDeData(k.date);
    if (d !== undefined) nextDays = d;
    if (k.hour !== undefined) nextHour = k.hour;
    if ((k.date !== undefined || k.hour !== undefined) && nextDays !== undefined) {
      next = { t: k.timestampS, day: nextDays, hour: nextHour };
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
    if (Math.abs(prev.hour - next.hour) < 1e-6 && prev.day !== next.day) {
      const day = Math.round(prev.day + (next.day - prev.day) * u);
      const hour = Math.min(24 - 1e-9, Math.max(0, prev.hour));
      return { date: dataDeDiasCivis(day), hour };
    }
    const th0 = prev.day * 24 + prev.hour;
    const th1 = next.day * 24 + next.hour;
    const totalH = th0 + (th1 - th0) * u;
    const day = Math.floor(totalH / 24);
    const hour = Math.min(24 - 1e-9, Math.max(0, totalH - day * 24));
    return { date: dataDeDiasCivis(day), hour };
  }
  const single = prev ?? next;
  if (!single) return {};
  return { date: dataDeDiasCivis(single.day), hour: Math.min(24 - 1e-9, Math.max(0, single.hour)) };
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
      ...(k.date !== undefined ? { date: k.date } : {}),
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
      ...(k1.date !== undefined ? { date: k1.date } : {}),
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
    const dataHora = interpolarTrilhaDataHora(keyframes, t, idx, u);
    const foco = interpolarTrilhaFoco(keyframes, t);
    return {
      camera: targetKey.camera,
      ...dataHora,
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
  const dataHora = interpolarTrilhaDataHora(keyframes, t, idx, s);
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
    ...dataHora,
    ...foco,
    clipIndex: idx,
  };
}
