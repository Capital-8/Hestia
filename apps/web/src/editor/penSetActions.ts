import { levelGraphicsOf, penSetById, sectionGraphicsOf, type ProjectStore } from '@hestia/model';
import { editLevelGraphics, editProjectGraphics, editSectionGraphics, type GraphicsEdit } from './graphicsActions.ts';
import { t, useI18n } from './i18n.ts';

const OK: GraphicsEdit = { ok: true, error: null };
const LABEL = 'eds_undo_apply_pen_set';

/**
 * Aplica um conjunto de penas embutido: copia os pesos de linha e os estilos por categoria para o projeto e liga/desliga o
 * estilo de prancha nas vistas. Tudo num único passo de desfazer; aplicar o mesmo conjunto de novo não cria passo vazio.
 */
export function applyPenSet(store: ProjectStore, id: string): GraphicsEdit {
  const set = penSetById(id);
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
      const r = editLevelGraphics(store, level.id, { estiloPrancha: set.estiloPrancha }, LABEL);
      if (!r.ok) {
        result = r;
        return;
      }
    }
    const sectionOn = set.estiloPrancha || sectionGraphicsOf(store.project).estiloPrancha === true;
    if (sectionOn) {
      const r = editSectionGraphics(store, { estiloPrancha: set.estiloPrancha }, LABEL);
      if (!r.ok) result = r;
    }
  });
  return result;
}
