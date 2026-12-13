import { pointInRing } from '@hestia/geom';
import { isRoof, wallsOnLevel, type Id, type Roof } from '@hestia/model';
import { resolveRoofs, roofTopAt } from '@hestia/engine';
import { editor } from '../../../editor/controller.ts';
import { useI18n } from '../../../editor/i18n.ts';
import { useUi } from '../../../editor/state.ts';
import { t } from '../model.ts';
import { ctxNow, type ActionDef } from './ctx.ts';

/** Telhados da seleção. */
const telhadosDaSelecao = (c: ReturnType<typeof ctxNow>): Roof[] =>
  c.selection.map((id) => c.p.elements[id]).filter(isRoof);

/** Paredes do nível do telhado cujo eixo cai sob alguma água (e que ainda não estão anexadas a ele). */
function paredesSobTelhado(p: ReturnType<typeof ctxNow>['p'], roof: Roof): Id[] {
  const rs = resolveRoofs(p, roof.levelId).filter((r) => r.roofId === roof.id);
  if (!rs.length) return [];
  return wallsOnLevel(p, roof.levelId)
    .filter((w) => w.attachTopToRoof !== true || w.attachTopRoofId !== roof.id)
    .filter((w) => {
      const at = { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 };
      if (!pointInRing(at, roof.boundary)) return false;
      return rs.some((r) => roofTopAt(r, at) !== null);
    })
    .map((w) => w.id);
}

/**
 * Anexar paredes de baixo (oferta depois de criar ou mover telhado): pega as paredes do nível que ficam sob as águas do
 * telhado selecionado e liga o topo delas à face inferior, num só passo de desfazer. Nunca roda sozinho: é um clique.
 */
export const telhadoActions = {
  attachWallsBelowRoof: {
    label: t('Anexar paredes de baixo', 'Attach Walls Below'),
    icon: 'attachroof',
    hint: t('Anexa o topo das paredes que ficam sob o telhado selecionado. Um clique; Ctrl+Z desfaz.', 'Attaches the top of the walls under the selected roof. One click; Ctrl+Z undoes.'),
    run: () => {
      const c = ctxNow();
      const roofs = telhadosDaSelecao(c);
      const itens = roofs.flatMap((r) => paredesSobTelhado(c.p, r).map((id) => ({ roofId: r.id, id })));
      if (!itens.length) {
        useUi.setState({ status: { key: 'edc_attach_roof_walls_none' } });
        return;
      }
      const lang = useI18n.getState().lang;
      editor.store.transaction('edc_undo_attach_roof_walls', () => {
        for (const it of itens) {
          editor.store.exec({
            type: 'updateElements',
            ids: [it.id],
            patch: { attachTopToRoof: true, attachTopRoofId: it.roofId, attachTopRoofFull: true, attachTopToFloor: false, attachTopToCeilingId: undefined },
          }, undefined, lang);
        }
      });
      useUi.setState({ status: { key: 'edc_attach_roof_walls_done', args: { n: itens.length } } });
    },
    disabled: (c) => (telhadosDaSelecao(c).length > 0 ? false : t('Selecione o telhado.', 'Select the roof.')),
  },
} satisfies Record<string, ActionDef>;
