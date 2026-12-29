import type { Ring } from '@hestia/geom';
import { hatchMinPitch } from '@hestia/model';
import { worldToScreen, type Viewport } from '../viewport.ts';
import { larguraEmPx } from './espessura.ts';
import { coberturaMediaHachura, HATCH_MIN_PX } from '../sheet/hatch.ts';
import { HATCH_MIN_PITCH_PX, hatchSegments, medidasDaHachura, POINT_FACTOR } from './hatch.ts';
import { hatchIsDense } from './hatchGen.ts';
import type { FillOp, PlanDrawList } from './types.ts';

function pathRings(ctx: CanvasRenderingContext2D, rings: Ring[], v: Viewport): void {
  for (const r of rings) {
    r.forEach((p, i) => {
      const s = worldToScreen(v, p);
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    });
    ctx.closePath();
  }
}

/**
 * Hachura vetorial: as mesmas linhas e pontos da GPU, traçados em pixels de tela (sem padrão rasterizado).
 * `solid` é só a cor de preenchimento, então não entra aqui.
 */
function drawHatch(ctx: CanvasRenderingContext2D, f: FillOp, v: Viewport): void {
  const hatch = f.hatch;
  if (!hatch) return;
  const alpha = hatch.alpha ?? 1;
  if (hatch.kind === 'solid') {
    ctx.beginPath();
    for (const poly of f.polygons) pathRings(ctx, poly, v);
    ctx.globalAlpha = alpha;
    ctx.fillStyle = hatch.color;
    ctx.fill('evenodd');
    return;
  }
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = hatch.color;
  ctx.lineCap = 'butt';
  const med = medidasDaHachura(hatch.papel, v.zoom, hatch.fina === true);
  const real = hatch.tamanho && Number.isFinite(hatch.tamanho.larguraM) && Number.isFinite(hatch.tamanho.alturaM) && hatch.tamanho.larguraM > 0 && hatch.tamanho.alturaM > 0 ? hatch.tamanho : undefined;
  // Padrão de tamanho real muito afastado: linhas a menos de 3 px são omitidas em vez de virar mancha.
  if (real) {
    const passo = hatchMinPitch(hatch.kind, real);
    if (passo > 0 && passo * v.zoom < HATCH_MIN_PITCH_PX) return;
  }
  const passoPx = med.espaco * v.zoom;
  if (!real && passoPx < HATCH_MIN_PX && hatchIsDense(hatch.kind)) {
    ctx.beginPath();
    for (const poly of f.polygons) pathRings(ctx, poly, v);
    ctx.globalAlpha = alpha * coberturaMediaHachura(hatch.kind, { lineMm: med.linhaPx, dotMm: med.pontoPx, pitchMm: passoPx });
    ctx.fillStyle = hatch.color;
    ctx.fill('evenodd');
    return;
  }
  const lado = POINT_FACTOR * med.pontoPx;
  const segmentosPorPoly = f.polygons.map((poly) => hatchSegments(poly, hatch.kind, real ? 1 : med.espaco, hatch.angulo ?? 0, real));
  for (const kind of ['line', 'dot'] as const) {
    // Os pontos dos padrões são menores que o traço grosso de `dots`; um padrão só usa um dos dois.
    ctx.lineWidth = kind === 'line' ? med.linhaPx : hatchIsDense(hatch.kind, real) ? lado : med.pontoPx;
    ctx.beginPath();
    for (const segments of segmentosPorPoly) {
      for (const s of segments) {
        if ((s.dot === true) !== (kind === 'dot')) continue;
        const a = worldToScreen(v, s.a);
        const b = worldToScreen(v, s.b);
        if (s.point) {
          const x = (a.x + b.x) / 2;
          ctx.moveTo(x - lado / 2, a.y);
          ctx.lineTo(x + lado / 2, a.y);
          continue;
        }
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
      }
    }
    ctx.stroke();
  }
}

function drawFill(ctx: CanvasRenderingContext2D, f: FillOp, v: Viewport): void {
  ctx.beginPath();
  for (const poly of f.polygons) pathRings(ctx, poly, v);
  ctx.globalAlpha = f.alpha;
  ctx.fillStyle = f.color;
  ctx.fill('evenodd');
  drawHatch(ctx, f, v);
}

/** Renderizador de planta em CPU (Canvas2D): usado só quando não há GPU disponível. */
/** Desenha a planta num canvas 2D, ajustando o tamanho do canvas à vista e ao pixel de tela (DPR). */
export function drawPlanOnCanvas(c: HTMLCanvasElement, dl: PlanDrawList, v: Viewport, dpr: number): void {
  const pw = Math.round(v.width * dpr);
  const ph = Math.round(v.height * dpr);
  if (c.width !== pw || c.height !== ph) {
    c.width = pw;
    c.height = ph;
  }
  const ctx = c.getContext('2d');
  if (ctx) drawPlanCpu(ctx, dl, v, dpr);
}

export function drawPlanCpu(ctx: CanvasRenderingContext2D, dl: PlanDrawList, v: Viewport, dpr: number): void {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.globalAlpha = 1;
  ctx.fillStyle = dl.background;
  ctx.fillRect(0, 0, v.width, v.height);
  for (const f of dl.fills) drawFill(ctx, f, v);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const s of dl.strokes) {
    if (s.pts.length < 2) continue;
    ctx.beginPath();
    s.pts.forEach((p, i) => {
      const sp = worldToScreen(v, p);
      if (i === 0) ctx.moveTo(sp.x, sp.y);
      else ctx.lineTo(sp.x, sp.y);
    });
    if (s.closed) ctx.closePath();
    ctx.globalAlpha = s.alpha;
    ctx.strokeStyle = s.color;
    ctx.lineWidth = larguraEmPx(s, v.zoom);
    ctx.setLineDash(s.dash ?? []);
    ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;
}
