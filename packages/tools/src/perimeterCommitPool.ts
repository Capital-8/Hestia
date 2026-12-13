import type { Vec2 } from '@hestia/geom';
import { makePool, newId, poolTypes, poolTypeOf, type Command, type Id, type Pool, type Project } from '@hestia/model';
import type { CommitPerimeterOptions, CommitPerimeterResult } from './perimeterCommitTypes.ts';
import { pickTypeId } from './perimeterCommitShared.ts';
import { t as translate, type Lang } from './i18n.ts';

/** Internos padrão do tipo, com ids estáveis dentro da piscina nova. */
function internosDoTipo(typeId: string, p: Project, lang: Lang): Pool['internals'] {
  const type = poolTypeOf(p.poolTypes, typeId, lang);
  return type.defaultInternals?.map((i, k) => ({ ...i, id: `${i.kind}_${k + 1}` }));
}

/**
 * Contorno livre da piscina (item 2): grava o polígono desenhado no modo de perímetro. Ao editar, mantém id, nível e
 * tipo; só o contorno (e os furos) mudam. Sem tipo no projeto, usa os tipos prontos.
 */
export function commitPool(
  p: Project,
  editing: Id | undefined,
  outer: Vec2[],
  holes: Vec2[][],
  opts: CommitPerimeterOptions,
  lang: Lang = 'pt',
): CommitPerimeterResult {
  if (editing) {
    const el = p.elements[editing];
    if (!el || el.kind !== 'pool') return { ok: false, message: translate(lang, 'tl_msg_editing_not_found') };
    const cmd: Command = { type: 'updatePool', id: editing, patch: { shape: 'free', boundary: outer, holes: holes.length > 0 ? holes : undefined } };
    return { ok: true, id: editing, commands: [cmd], message: translate(lang, 'tl_msg_pool_updated') };
  }
  const levelId = opts.levelId;
  if (!levelId) return { ok: false, message: translate(lang, 'tl_msg_no_level') };
  if (!p.levels.some((l) => l.id === levelId)) return { ok: false, message: translate(lang, 'tl_msg_level_missing') };
  const types = p.poolTypes ?? Object.fromEntries(poolTypes(lang).map((t) => [t.id, t]));
  const typeId = pickTypeId(types, opts.typeId);
  if (!typeId) return { ok: false, message: translate(lang, 'tl_msg_no_pool_type') };
  const id = newId('piscina');
  const pool = makePool({
    id,
    levelId,
    typeId,
    shape: 'free',
    boundary: outer,
    ...(holes.length > 0 ? { holes } : {}),
    internals: internosDoTipo(typeId, p, lang),
    mark: opts.mark ?? '',
    comments: opts.comments ?? '',
  });
  return {
    ok: true,
    id,
    commands: [{ type: 'addPool', pool }],
    message: translate(lang, 'tl_msg_pool_created'),
  };
}
