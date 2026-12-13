import { difference, multiArea } from '@hestia/geom';
import { isPool, poolDefaultMepPoints, poolOutline, poolPolygon, poolTypeOf, poolWaterPolygon, type Id, type Pool, type PoolType, type Project } from '@hestia/model';
import type { FloorOps } from './floors.ts';
import { mix } from './color.ts';
import { espessuraDeCorte, espessuraDeProjecao, type PlanPaint } from './style.ts';
import type { PlanTheme } from './types.ts';

/** Cor da água quando o material não está no projeto (azul transparente simples, sem shader). */
export const POOL_WATER_FALLBACK = '#3f9fd0';

/** Cor do revestimento quando o material não está no projeto. */
const POOL_LINING_FALLBACK = '#cfe3e8';

const materialColor = (p: Project, id: Id | undefined, fallback: string): string => (id ? p.materials[id]?.color ?? fallback : fallback);

/**
 * Desenho de planta da piscina (item 5): contorno externo, borda, linha d'água tracejada e símbolo dos pontos MEP. A
 * superfície da água é um preenchimento azul translúcido do material `mat_agua`; o shader de água fica para depois.
 * A parte sem desenho (contorno, água, quantitativos) mora no modelo e no motor; aqui só se pinta.
 */
export function poolOps(p: Project, levelId: Id, hidden: ReadonlySet<Id> | undefined, theme: PlanTheme, dark: boolean, paint: PlanPaint, scale = 100): FloorOps {
  const out: FloorOps = { fills: [], strokes: [], labels: [] };
  if (!paint.visible) return out;
  const corte = espessuraDeCorte(paint);
  const projecao = espessuraDeProjecao(paint);
  const base = dark ? theme.bg : '#ffffff';
  const ink = paint.color ?? theme.ink;
  const suave = mix(theme.ink, base, 0.35);
  for (const el of Object.values(p.elements)) {
    if (!isPool(el) || el.levelId !== levelId || hidden?.has(el.id)) continue;
    const type = poolTypeOf(p.poolTypes, el.typeId);
    const outer = poolOutline(el, type);
    if (outer.length < 3) continue;
    const waterPoly = poolWaterPolygon(el, type);
    const edgePoly = difference(poolPolygon(el, type), waterPoly);
    const waterId = type.waterMaterialId ?? 'mat_agua';
    const waterColor = materialColor(p, waterId, POOL_WATER_FALLBACK);
    if (edgePoly.length > 0) {
      out.fills.push({ polygons: edgePoly, color: materialColor(p, type.edgeMaterialId, POOL_LINING_FALLBACK), alpha: Math.max(0.15, paint.alpha) });
    }
    if (waterPoly.length > 0) {
      // Água: preenchimento translúcido, sempre atrás da borda e da linha d'água.
      out.fills.push({ polygons: waterPoly, color: waterColor, alpha: Math.min(0.85, Math.max(0.25, 0.55 * paint.alpha)), contour: false });
    }
    out.strokes.push({ pts: outer, closed: true, ...corte, color: ink, alpha: 1 });
    for (const poly of waterPoly) out.strokes.push({ pts: poly[0] ?? [], closed: true, ...projecao, color: suave, alpha: 0.9, dash: [6, 3] });
    // Símbolo: dreno de fundo no centro e iluminação no lado oposto, pequenos, sempre legíveis.
    for (const point of poolDefaultMepPoints(el, type)) {
      if (point.kind !== 'drain' && point.kind !== 'light') continue;
      const r = (point.kind === 'drain' ? 0.12 : 0.06) * (scale / 100);
      const ring = Array.from({ length: 12 }, (_, i) => ({ x: point.at.x + r * Math.cos((2 * Math.PI * i) / 12), y: point.at.y + r * Math.sin((2 * Math.PI * i) / 12) }));
      out.strokes.push({ pts: ring, closed: true, ...projecao, color: ink, alpha: 0.9 });
    }
    const label = el.mark || type.code || type.name;
    if (label) {
      out.labels.push({ at: centroid(outer), text: label, color: ink, fontPx: 10, center: true });
    }
  }
  return out;
}

/** Centro do contorno (média dos vértices), usado pelo rótulo e pelo símbolo. */
export function centroid(ring: readonly { x: number; y: number }[]): { x: number; y: number } {
  const n = Math.max(1, ring.length);
  return { x: ring.reduce((s, q) => s + q.x, 0) / n, y: ring.reduce((s, q) => s + q.y, 0) / n };
}

/** Seleção: contorno externo reforçado. */
export function poolSelectionOps(p: Project, levelId: Id, selection: readonly Id[], theme: PlanTheme): import('./types.ts').StrokeOp[] {
  const selected = new Set(selection);
  const out: import('./types.ts').StrokeOp[] = [];
  for (const el of Object.values(p.elements)) {
    if (!isPool(el) || el.levelId !== levelId || !selected.has(el.id)) continue;
    const outer = poolOutline(el, poolTypeOf(p.poolTypes, el.typeId));
    if (outer.length >= 3) out.push({ pts: outer, closed: true, widthPx: 3, color: theme.select, alpha: 1 });
  }
  return out;
}

/** Área em planta da piscina, para o teste e o rótulo. */
export const poolPlanArea = (p: Project, pool: Pool): number => multiArea(poolPolygon(pool, poolTypeOf(p.poolTypes, pool.typeId)));

export { type Pool, type PoolType };
