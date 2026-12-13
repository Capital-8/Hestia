import type { Vec2 } from '@hestia/geom';
import { formatQuantity, unitsOf, type Id } from '@hestia/model';
import { t as translate } from './i18n.ts';
import type { DrawState } from './stairDraw.ts';
import { chainAt, leftSide, nearestPickLine, offsetChain, PICK_PX, pickLinesOf } from './stairPickLines.ts';
import { chainItems, curveItems } from './stairPreview.ts';
import { activeTone } from './stairView.ts';
import type { StairToolOptions } from './stairSketchState.ts';
import type { PickHit } from './stairToolTypes.ts';
import { DEFAULT_SNAP, type PreviewItem, type ToolEnv } from './types.ts';

/*
 * "Pegar linhas" do croqui da escada (planta): a linha sob o cursor e a prévia do que entraria no croqui. Fica fora da
 * ferramenta só para o arquivo dela caber no limite de linhas; o comportamento é o mesmo.
 */

type Estado = Pick<DrawState, 'pick' | 'submode'>;

/** A linha pegável sob `raw` (e a corrente, se "Corrente" está ligada), com o deslocamento aplicado do lado do cursor. */
export function pickAtDoCroqui(env: ToolEnv, opts: StairToolOptions, stairId: Id | null, raw: Vec2): PickHit | null {
  const sn = { ...DEFAULT_SNAP, ...env.options().snap };
  const lines = pickLinesOf(env.project(), env.levelId(), sn, stairId ?? undefined);
  const idx = nearestPickLine(lines, raw, PICK_PX * env.metersPerPixel());
  if (idx < 0) return null;
  const off = Math.abs(opts.pickOffset ?? 0);
  const picked = opts.pickChain ? chainAt(lines, idx) : { curves: [lines[idx]!.curve], closed: false };
  const result = offsetChain(picked.curves, leftSide(lines[idx]!.curve, raw) * off, picked.closed);
  const what = picked.curves.length > 1 ? `${picked.curves.length} segmentos (corrente)` : '1 segmento';
  const shift = off > 0 ? ` · ${formatQuantity(unitsOf(env.project()), 'length', off)}` : '';
  return { sources: picked.curves, result, label: result ? `${what}${shift}` : translate(env.lang?.() ?? 'pt', 'tl_msg_offset_impossible') };
}

/** Prévia de "Pegar linhas": a linha que seria pega em destaque, e o que entraria no croqui (tracejado, no tom do sub-modo). */
export function pickPreviewDoCroqui(env: ToolEnv, st: Estado, opts: StairToolOptions, stairId: Id | null, raw: Vec2): PreviewItem[] {
  if (!st.pick) return [];
  const hit = pickAtDoCroqui(env, opts, stairId, raw);
  if (!hit) return [];
  const out: PreviewItem[] = [];
  for (const c of hit.sources) out.push(...curveItems(c, undefined));
  if (hit.result) out.push(...chainItems(hit.result, activeTone(st.submode), true));
  out.push({ kind: 'label', at: raw, text: hit.label });
  return out;
}
