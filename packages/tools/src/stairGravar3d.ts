import { analyzeDraft, partsFromComponents } from './stairSketchState.ts';
import { createStairFromComponents, draftStair, stairLimits, type StairCommandResult, type StairCreateOptions } from './stairCommands.ts';
import { makeStair, newId, unitsOf, type Id, type StairLanding, type StairRun } from '@hestia/model';
import type { ToolEnv } from './types.ts';

/*
 * Gravação do traço 3D da escada em UMA transação da sessão: `addStair` no primeiro lance e `updateElements` nos
 * seguintes. O lance parcial (ainda encadeando) fica sem nível de topo, com a altura do próprio lance.
 */

/** O que gravar: componentes, opções completas e se o lance parcial fica sem nível de topo. */
export interface GravacaoEscada3d {
  components: Array<StairRun | StairLanding>;
  opts: StairCreateOptions;
  stairId: Id | null;
  session: object;
  /** Lance ainda sem a altura toda (encadeando): topo = base + `opts.height`. */
  semTopo: boolean;
}

export function gravarEscada3d(env: ToolEnv, g: GravacaoEscada3d, undoLabel: string): { id: Id } | { error: string } {
  const p = env.project();
  const typeId = g.opts.typeId ?? '';
  const type = p.stairTypes[typeId];
  if (!type) return { error: 'O projeto não tem tipo de escada.' };
  const levelId = g.opts.levelId;
  if (!levelId) return { error: 'Sem nível para a escada.' };
  const baseOffset = g.opts.baseOffset ?? 0;
  if (g.semTopo) {
    const H = g.opts.height ?? 0;
    const report = analyzeDraft(partsFromComponents(g.components), { H, maxRiser: type.maxRiser, minRunWidth: type.minRunWidth }, unitsOf(p));
    if (report.errors > 0) return { error: report.firstError ?? 'Croqui inválido.' };
    const id = g.stairId ?? newId('st');
    const stair = makeStair({
      id, typeId, levelId, topLevelId: null, baseOffset, topOffset: 0, height: H,
      components: g.components, mark: g.opts.mark ?? '', comments: g.opts.comments ?? '',
    });
    env.transaction(undoLabel, () => {
      if (g.stairId) env.exec({ type: 'updateElements', ids: [id], patch: { components: g.components, topLevelId: null, topOffset: 0, height: H, baseOffset } });
      else env.exec({ type: 'addStair', stair });
    }, g.session);
    if (!g.stairId) env.setSelection([id]);
    return { id };
  }
  const ref = draftStair(p, g.opts, levelId);
  if (!ref) return { error: 'O projeto não tem tipo de escada.' };
  const report = analyzeDraft(partsFromComponents(g.components), stairLimits(p, ref), unitsOf(p));
  if (report.errors > 0) return { error: report.firstError ?? 'Croqui inválido.' };
  if (g.stairId) {
    env.transaction(undoLabel, () => env.exec({
      type: 'updateElements',
      ids: [g.stairId!],
      patch: { components: g.components, topLevelId: ref.topLevelId, baseOffset: ref.baseOffset, topOffset: ref.topOffset, height: ref.height },
    }), g.session);
    return { id: g.stairId };
  }
  let out: StairCommandResult | undefined;
  env.transaction(undoLabel, () => { out = createStairFromComponents(env, g.components, g.opts); }, g.session);
  if (!out) return { error: 'Não foi possível gravar a escada.' };
  return 'error' in out ? out : { id: out.id };
}
