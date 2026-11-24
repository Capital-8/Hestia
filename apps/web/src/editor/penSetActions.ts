import {
  graphicsOf,
  levelGraphicsOf,
  penSetById,
  sectionGraphicsOf,
  tDoModelo,
  type Id,
  type Project,
  type ProjectStore,
  type UserPenSet,
} from '@hestia/model';
import { editLevelGraphics, editProjectGraphics, editSectionGraphics, type GraphicsEdit } from './graphicsActions.ts';
import { t, useI18n, type Lang } from './i18n.ts';

const OK: GraphicsEdit = { ok: true, error: null };
const LABEL = 'eds_undo_apply_pen_set';

const messageOf = (e: unknown, lang: Lang): string =>
  e instanceof Error ? e.message : t(lang, 'eds_msg_graphics_invalid');

/** Primeiro id `ps_N` ainda livre no projeto. */
function firstFreePenSetId(p: Project): string {
  const used = p.penSets ?? {};
  for (let i = 1; ; i += 1) {
    const candidate = `ps_${i}`;
    if (!Object.prototype.hasOwnProperty.call(used, candidate)) return candidate;
  }
}

/**
 * Aplica um conjunto de penas embutido ou do usuário: copia os pesos de linha e os estilos por categoria para o projeto e
 * liga/desliga o estilo de prancha nas vistas. Tudo num único passo de desfazer; aplicar o mesmo conjunto de novo não
 * cria passo vazio.
 */
export function applyPenSet(store: ProjectStore, id: string): GraphicsEdit {
  const set = penSetById(id) ?? store.project.penSets?.[id];
  if (!set) return { ok: false, error: t(useI18n.getState().lang, 'eds_msg_graphics_invalid') };
  let result: GraphicsEdit = OK;
  store.transaction(LABEL, () => {
    const project = editProjectGraphics(store, { lineWeights: set.lineWeights, categories: set.categories }, LABEL);
    if (!project.ok) {
      result = project;
      return;
    }
    for (const level of store.project.levels) {
      const on = set.estiloPrancha || levelGraphicsOf(store.project, level.id).estiloPrancha === true;
      if (!on) continue;
      const r = editLevelGraphics(store, level.id, set.estiloPrancha ? { estiloPrancha: true, thinLines: false } : { estiloPrancha: false, thinLines: true }, LABEL);
      if (!r.ok) {
        result = r;
        return;
      }
    }
    const sectionOn = set.estiloPrancha || sectionGraphicsOf(store.project).estiloPrancha === true;
    if (sectionOn) {
      const r = editSectionGraphics(store, set.estiloPrancha ? { estiloPrancha: true, thinLines: false } : { estiloPrancha: false, thinLines: true }, LABEL);
      if (!r.ok) result = r;
    }
  });
  return result;
}

/**
 * Guarda o ajuste atual (pesos e estilos por categoria) como conjunto do usuário, no primeiro id `ps_N` livre. O estilo de
 * prancha fica ligado quando algum nível ou o corte já está com ele ligado.
 */
export function saveCurrentAsPenSet(store: ProjectStore, name: string): GraphicsEdit & { id: string | null } {
  const lang = useI18n.getState().lang;
  const g = graphicsOf(store.project);
  const id = firstFreePenSetId(store.project);
  const estiloPrancha =
    store.project.levels.some((l) => levelGraphicsOf(store.project, l.id).estiloPrancha === true)
    || sectionGraphicsOf(store.project).estiloPrancha === true;
  const penSet: UserPenSet = {
    id,
    name: name.trim(),
    lineWeights: g.lineWeights,
    categories: g.categories,
    estiloPrancha,
  };
  try {
    store.exec({ type: 'savePenSet', penSet }, 'eds_undo_save_pen_set', lang);
    return { ok: true, error: null, id };
  } catch (e) {
    return { ok: false, error: messageOf(e, lang), id: null };
  }
}

/** Remove um conjunto do usuário pelo id (id desconhecido recusa com a mensagem do modelo). */
export function deleteUserPenSet(store: ProjectStore, id: Id): GraphicsEdit {
  try {
    store.exec({ type: 'deletePenSet', id }, 'eds_undo_delete_pen_set', useI18n.getState().lang);
    return OK;
  } catch (e) {
    return { ok: false, error: messageOf(e, useI18n.getState().lang) };
  }
}

/** Renomeia um conjunto do usuário mantendo pesos, categorias e estilo de prancha. */
export function renameUserPenSet(store: ProjectStore, id: Id, name: string): GraphicsEdit {
  const lang = useI18n.getState().lang;
  const current = store.project.penSets?.[id];
  if (!current) return { ok: false, error: tDoModelo(lang, 'md_penset_missing') };
  const penSet: UserPenSet = { ...current, name: name.trim() };
  try {
    store.exec({ type: 'savePenSet', penSet }, 'eds_undo_rename_pen_set', lang);
    return OK;
  } catch (e) {
    return { ok: false, error: messageOf(e, lang) };
  }
}
