import type { Vec2 } from '@hestia/geom';
import { isBeam, isComponent, isWall, unitsOf, type Beam, type Wall } from '@hestia/model';
import { moveWalls, selectedMovables, selectedViews, transformViews } from './edit.ts';
import { fmtM } from './gestoDeslocamento.ts';
import { moveGrids, selectedGrids } from './gridGeom.ts';
import { parseQuantityText } from './numeric.ts';
import type { PreviewItem, ToolEnv } from './types.ts';
import { refuseMoveOverlap } from './wallOverlapGuard.ts';

/* Arrasto direto de peças pelo Selecionar: a gravação, a distância à vista e digitada, e a parede ou viga única. */

/** A única seleção é uma parede (aberturas e pluralidades não entram na cota temporária). */
export function paredeUnica(env: ToolEnv): Wall | null {
  const sel = env.selection();
  const w = sel.length === 1 ? env.project().elements[sel[0]!] : undefined;
  return isWall(w) ? w : null;
}

export function vigaUnica(env: ToolEnv): Beam | null {
  const sel = env.selection();
  const b = sel.length === 1 ? env.project().elements[sel[0]!] : undefined;
  return isBeam(b) ? b : null;
}

/** Distância percorrida junto do cursor (digitar um número e Enter fixa o valor). */
export const rotuloDoArrasto = (env: ToolEnv, at: Vec2, d: Vec2): PreviewItem => ({ kind: 'label', at, text: fmtM(unitsOf(env.project()), Math.hypot(d.x, d.y)) });

/** O deslocamento `d` com o comprimento digitado; null se o texto não vale. */
export function deltaDigitado(env: ToolEnv, text: string, d: Vec2): Vec2 | null {
  const v = parseQuantityText(text, unitsOf(env.project()), 'length');
  const atual = Math.hypot(d.x, d.y);
  return v === null || atual < 1e-9 ? null : { x: (d.x * v) / atual, y: (d.y * v) / atual };
}

/** Grava o arrasto direto; `soltarComponentes` grava as peças de família. */
export function concluirArrastoDireto(env: ToolEnv, d: Vec2, alt: boolean, soltarComponentes: (() => void) | null): void {
  const pr = env.project();
  const sel = env.selection();
  const els = selectedMovables(pr, sel);
  const views = selectedViews(pr, sel);
  const grids = selectedGrids(pr, sel);
  const comps = sel.some((id) => isComponent(pr.elements[id]));
  if (!(els.length || views.length || grids.length || comps) || !(d.x || d.y)) return;
  // Decisão 0044: as setas também não deixam uma parede em cima de outra.
  if (els.length && refuseMoveOverlap(env, els, { kind: 'translate', d })) return;
  if (els.length) moveWalls(env, els, d, true, alt);
  if (views.length) transformViews(env, views, { kind: 'translate', d });
  if (grids.length) env.transaction('Mover grade', () => moveGrids(env, grids, d, false));
  if (comps) soltarComponentes?.();
}
