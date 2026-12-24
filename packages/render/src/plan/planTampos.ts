import type { MultiPolygon } from '@hestia/geom';
import { type PecaResolvida } from '@hestia/engine';
import { type Component } from '@hestia/model';
import { mix } from './color.ts';
import { anelDaPecaEmPlanta, anelRetangulo, corDoPapel } from './planComponentsGeo.ts';
import type { FillOp, PlanTheme, StrokeOp } from './types.ts';

/* Tampos e recortes (cuba, cooktop) dos móveis em planta. */

/** Cota mínima e máxima aproximada dos recortes de tampo quando há peça tampo explícita. */
const RECORTE_REGEX = /cuba|cooktop|recorte/i;

function desenharRecorte(
  c: Component,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  strokes: StrokeOp[],
): void {
  if (x1 - x0 <= 1e-4 || y1 - y0 <= 1e-4) return;
  strokes.push({ pts: anelRetangulo(c, x0, y0, x1, y1), closed: true, widthPx: 1, color, alpha: 0.85 });
  const margem = Math.min(0.02, Math.min(x1 - x0, y1 - y0) * 0.15);
  if (x1 - x0 > 2 * margem + 0.04 && y1 - y0 > 2 * margem + 0.04) {
    strokes.push({
      pts: anelRetangulo(c, x0 + margem, y0 + margem, x1 - margem, y1 - margem),
      closed: true,
      widthPx: 0.8,
      color,
      alpha: 0.55,
    });
  }
}

export function desenharTamposERecortes(
  c: Component,
  pecas: readonly PecaResolvida[],
  theme: PlanTheme,
  fills: FillOp[],
  strokes: StrokeOp[],
  sombreado: boolean,
  soRecortes = false,
): void {
  const tampos = pecas.filter((q) => !q.vazio && q.papel === 'tampo');
  const tampoPolys: MultiPolygon = [];
  for (const t of tampos) {
    if (!soRecortes) {
      const ring = anelDaPecaEmPlanta(c, t);
      tampoPolys.push([ring]);
      strokes.push({ pts: ring, closed: true, widthPx: 1, color: theme.inkSoft, alpha: 0.9 });
    }
    if (t.eixo === 'z') {
      const [ox, oy] = t.origem;
      for (const u of t.usinagens) {
        if (u.tipo !== 'recorte') continue;
        desenharRecorte(c, ox + u.u, oy + u.v, ox + u.u + u.comprimento, oy + u.v + u.largura, theme.inkSoft, strokes);
      }
    }
  }
  if (tampoPolys.length > 0) {
    // Sombreado: cor do acabamento do tampo (da primeira peça tampo); senão o tom fixo de antes.
    const corTampo = sombreado ? corDoPapel(c, 'tampo', tampos[0]!.material ?? undefined) : undefined;
    fills.push({ polygons: tampoPolys, color: corTampo ?? mix(theme.bg, '#8c6a4a', 0.14), alpha: corTampo ? 1 : 0.85 });
  }

  // Peças explícitas de recorte/cuba/cooktop ou genéricas sobre o tampo (inclusive peças vazias `vazio: true`).
  const tampoZMin = tampos.length > 0 ? Math.min(...tampos.map((t) => t.origem[2])) - 0.05 : -Infinity;
  for (const q of pecas) {
    const nomeado = RECORTE_REGEX.test(q.id) || RECORTE_REGEX.test(q.nome);
    // Na projeção real a peça genérica é sólida e já foi desenhada; só vazios e peças de recorte seguem como recorte.
    const ehRecorte = q.vazio || nomeado || (q.papel === 'generica' && !soRecortes);
    if (!ehRecorte) continue;
    if (tampos.length > 0 && q.origem[2] + q.extensao[2] < tampoZMin) continue;
    const [ox, oy] = q.origem;
    const [ex, ey] = q.extensao;
    desenharRecorte(c, ox, oy, ox + ex, oy + ey, theme.inkSoft, strokes);
  }
}
