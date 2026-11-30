import { dist, type Vec2 } from '@hestia/geom';
import { formatQuantity, sectionLabelOf, sectionPoints, SECTION_MIN_LENGTH, unitsOf, type Id, type Project, type SectionView } from '@hestia/model';
import type { GripHold } from './selectGrips.ts';
import { langOf, t as translate } from './i18n.ts';
import type { PreviewItem, ToolEnv } from './types.ts';

/** Alça de extremidade de uma linha de corte/elevação: `end` é a ponta `a` ou `b`; `at` é o ponto medido (segue a parede, se presa). */
export interface SectionMarkGrip {
  id: Id;
  end: 'a' | 'b';
  at: Vec2;
}

/** Vistas selecionadas cuja marca está visível na planta. */
const selectedMarks = (p: Project, ids: Id[]): SectionView[] => p.views.filter((v) => ids.includes(v.id) && v.mark?.visible !== false);

/** Alça (extremidade) de uma das vistas `ids` sob o cursor, ou null. A alça tem prioridade sobre o arrasto da linha inteira. */
export function sectionMarkGripAt(p: Project, ids: Id[], at: Vec2, mpp: number): SectionMarkGrip | null {
  const tol = 9 * mpp;
  for (const v of selectedMarks(p, ids)) {
    const pts = sectionPoints(p, v);
    if (dist(pts.a, at) <= tol) return { id: v.id, end: 'a', at: pts.a };
    if (dist(pts.b, at) <= tol) return { id: v.id, end: 'b', at: pts.b };
  }
  return null;
}

/** Quadrados das alças nas duas pontas de cada linha de corte/elevação selecionada (mesmo desenho das demais alças). */
export function sectionMarkHandlePreview(p: Project, ids: Id[]): PreviewItem[] {
  return selectedMarks(p, ids).flatMap((v) => {
    const pts = sectionPoints(p, v);
    return [{ kind: 'point' as const, at: pts.a }, { kind: 'point' as const, at: pts.b }];
  });
}

/**
 * Grava só a ponta `end` em `to`, num único comando (um passo de desfazer). Como o `setA`/`setB` do painel de
 * propriedades, a ponta movida perde a associação com a parede (`refs`); a outra ponta, e a associação dela, ficam.
 */
export function moveSectionMarkEnd(env: Pick<ToolEnv, 'exec'>, view: SectionView, end: 'a' | 'b', to: Vec2): void {
  const refs = view.refs ? { ...view.refs, [end]: undefined } : undefined;
  env.exec({ type: 'updateView', id: view.id, patch: { [end]: to, refs } });
}

/**
 * Alça de extremidade da linha de corte/elevação: arrasta só essa ponta (captura e Shift ortogonal em relação à ponta
 * fixa), mostra a linha nova ao vivo e grava uma vez ao soltar. A mesma alça encurta ou estende a linha.
 */
export function sectionMarkHold(env: ToolEnv, g: SectionMarkGrip): GripHold {
  let point: Vec2 = g.at;
  const viewOf = (): SectionView | undefined => env.project().views.find((v) => v.id === g.id);
  return {
    at: g.at,
    keepsFocus: false,
    drag(_p, snap) {
      const v = viewOf();
      if (!v) return [];
      const pts = sectionPoints(env.project(), v);
      const other = g.end === 'a' ? pts.b : pts.a;
      point = snap({ from: other });
      const a = g.end === 'a' ? point : pts.a;
      const b = g.end === 'b' ? point : pts.b;
      const u = unitsOf(env.project());
      return [
        { kind: 'sectionLine', a, b, dashed: true, label: sectionLabelOf(v), elevation: v.kind === 'elevation' },
        { kind: 'label', at: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, text: formatQuantity(u, 'length', dist(a, b)) },
      ];
    },
    release() {
      if (dist(point, g.at) <= 1e-6) return;
      const v = viewOf();
      if (!v) return;
      const pts = sectionPoints(env.project(), v);
      const other = g.end === 'a' ? pts.b : pts.a;
      if (dist(point, other) < SECTION_MIN_LENGTH) {
        env.say(translate(langOf(env), 'tl_msg_section_zero_grip'));
        return;
      }
      moveSectionMarkEnd(env, v, g.end, point);
    },
  };
}
