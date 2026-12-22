import type {
  RenderSavedView,
  RenderVideoClip,
  RenderVideoKeyframe,
  RenderVideoQuality,
  RenderVideoSettings,
} from '@hestia/model';
import type { SceneCamera } from '@hestia/plugin-api';

const clamp = (v: number, min: number, max: number): number => Math.max(min, Math.min(max, v));

const cloneCamera = (cam: SceneCamera): SceneCamera => ({
  projection: cam.projection,
  position: { ...cam.position },
  target: { ...cam.target },
  up: { ...cam.up },
  fovY: cam.fovY,
  orthoHeight: cam.orthoHeight,
  near: cam.near,
  far: cam.far,
});

/** Total de quadros para `durationSeconds × fps` (mínimo 1 quando há duração > 0). */
export function totalQuadrosVideo(durationSeconds: number, fps: number): number {
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0 || !Number.isFinite(fps) || fps <= 0) return 0;
  return Math.max(1, Math.round(durationSeconds * fps));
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

/** Converte cenas salvas em pontos-chave diretos da timeline com um clique (`G-profissional`). */
export function converterCenasParaKeyframes(
  views: readonly RenderSavedView[],
  duracaoPadraoS = 4,
): RenderVideoKeyframe[] {
  const step = Math.max(0.25, duracaoPadraoS);
  return views.map((v, i) => ({
    id: `kf-scene-${v.slot}-${i + 1}`,
    // units-ok: tempo de video em segundos
    timeS: Number((i * step).toFixed(2)),
    sourceSlot: v.slot,
    ...(v.name ? { name: v.name } : {}),
    easing: 'ease-in-out' as const,
    transition: 'smooth' as const,
    camera: cloneCamera(v.camera),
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
    date?: string;
    focusDistanceM?: number;
    apertureFStop?: number;
    duracaoPadraoS?: number;
    thumb?: string;
  } = {},
): RenderVideoKeyframe[] {
  const sorted = [...keyframes].sort((a, b) => a.timeS - b.timeS);
  const last = sorted[sorted.length - 1];
  const step = Math.max(0.25, opts.duracaoPadraoS ?? 4);
  // units-ok: tempo de video em segundos
  const nextTime = last ? Number((last.timeS + step).toFixed(2)) : 0;
  const idx = sorted.length + 1;
  const novo: RenderVideoKeyframe = {
    id: `kf-${Date.now().toString(36)}-${idx}`,
    timeS: nextTime,
    ...(opts.name ? { name: opts.name } : {}),
    easing: 'ease-in-out',
    transition: 'smooth',
    camera: cloneCamera(camera),
    ...(opts.hour !== undefined ? { hour: opts.hour } : {}),
    ...(opts.date !== undefined ? { date: opts.date } : {}),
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
  // units-ok: tempo de video em segundos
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
  // units-ok: tempo de video em segundos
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
    // units-ok: tempo de video em segundos
    timeS: Number((orig.timeS + step).toFixed(2)),
    ...(orig.name ? { name: `${orig.name} (2)` } : {}),
  };
  const next: RenderVideoKeyframe[] = [];
  for (let i = 0; i < sorted.length; i += 1) {
    const cur = sorted[i]!;
    if (i <= idx) next.push(cur);
    if (i === idx) next.push(clone);
    // units-ok: tempo de video em segundos
    if (i > idx) next.push({ ...cur, timeS: Number((cur.timeS + step).toFixed(2)) });
  }
  return next;
}

/** Remove um keyframe pelo id mantendo a ordenação crescente no tempo. */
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
