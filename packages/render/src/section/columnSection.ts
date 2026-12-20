import type { SectionView } from '@hestia/model';
import { projetarSecaoHorizontalPilar } from '../armaduras/secaoPilar.ts';
import { opsDePrimitivasPlanta } from '../plan/armadurasPlanta.ts';
import type { PlanDrawList } from '../plan/types.ts';
import type { SectionInput } from './build.ts';

export function buildColumnSectionDrawList(input: Omit<SectionInput, 'section'> & { view: SectionView }): PlanDrawList {
  const { project: p, theme, viewport: v, view } = input;
  const secao = projetarSecaoHorizontalPilar(p, view.columnId ?? '', {
    ...(view.cutOffsetM !== undefined ? { cutOffsetM: view.cutOffsetM } : {}),
    escala: 20,
  });
  if (input.hidden?.has(view.columnId ?? '')) return { background: theme.bg, fills: [], strokes: [], labels: [] };
  const ops = opsDePrimitivasPlanta(secao.primitivas, secao.chamadas, {
    escala: secao.escala,
    zoom: v.zoom,
    theme,
  });
  return { background: theme.bg, fills: ops.fills, strokes: ops.strokes, labels: ops.labels };
}
