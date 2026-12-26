import type { KeyframeVideo } from './interpolacao.ts';
import { interpolarHora, smoothstep } from './math3d.ts';

/*
 * Trilhas contínuas de hora, data e foco sobre os keyframes de `interpolacao.ts`.
 */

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
