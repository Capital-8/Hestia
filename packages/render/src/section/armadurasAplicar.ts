import type { SectionResult } from '@hestia/engine';
import { categoriaDoElemento, type GraphicsCategory, type Id, type Project, type SectionView } from '@hestia/model';
import { ESTILO_DETALHAMENTO, resolverEstiloDetalhamento } from '../armaduras/index.ts';
import { espessuraDePapel } from '../plan/espessura.ts';
import type { FillOp, LabelOp, PlanTheme, StrokeOp } from '../plan/types.ts';
import { ALPHA_CONTORNO_ISOLADO, opsDeArmadurasDaSecao, type SectionArmadurasOptions } from './armaduras.ts';

/** Espessura (mm de papel) do contorno do concreto realçado no corte quando as armaduras estão ligadas. */
export const LARGURA_CONTORNO_ARMADURA = ESTILO_DETALHAMENTO.linhas.contornoConcretoMm;

/**
 * Armaduras 2D (docs/plugins/22-armaduras-cortes.md): mesmas barras paramétricas do 3D/coleta projetadas em (t,z) da
 * vista. `off`/ausente não entra aqui (zero regressão). Em `isolar`, o desenho normal sai inteiro e ficam só as
 * armaduras com um contorno tênue da silhueta; em `sobrepor`, as barras entram por cima do desenho normal.
 * Acrescenta (ou, em `isolar`, substitui) nas listas de preenchimento, traço e rótulo que recebe.
 */
export function aplicarArmadurasNaSecao(a: {
  project: Project;
  section: SectionResult;
  view?: SectionView;
  armaduras?: SectionArmadurasOptions;
  hidden?: ReadonlySet<Id>;
  paint: Record<GraphicsCategory, { visible: boolean }>;
  hasCategoryHidden: boolean;
  scale: number;
  zoom: number;
  theme: PlanTheme;
  fills: FillOp[];
  strokes: StrokeOp[];
  labels: LabelOp[];
}): void {
  const opts = a.armaduras;
  const modo = opts?.modo;
  if (!opts || !modo || modo === 'off') return;
  const hiddenArmadura = new Set<Id>(a.hidden ?? []);
  for (const id of opts.hidden ?? []) hiddenArmadura.add(id);
  if (a.hasCategoryHidden) {
    for (const el of Object.values(a.project.elements)) {
      const cat = categoriaDoElemento(el, a.project) ?? 'component';
      if (!a.paint[cat].visible) hiddenArmadura.add(el.id);
    }
  }
  const ops = opsDeArmadurasDaSecao({
    project: a.project,
    section: a.section,
    view: a.view,
    opts: { ...opts, hidden: hiddenArmadura },
    scale: a.scale,
    zoom: a.zoom,
  });
  if (modo === 'isolar') {
    a.fills.length = 0;
    a.strokes.length = 0;
    a.labels.length = 0;
    for (const ring of a.section.silhouette.flatMap((p) => p)) {
      a.strokes.push({ pts: ring, closed: true, widthPx: 1, color: a.theme.inkSoft, alpha: ALPHA_CONTORNO_ISOLADO });
    }
  }
  // No corte, o contorno do concreto fica com traço mais grosso que o desenho normal e as barras (círculos cheios,
  // cor da camada) ficam por cima dele. Sem primitivas de armadura (tudo oculto/recortado) nada é acrescentado.
  if (ops.modo === 'corte' && (ops.fills.length > 0 || ops.strokes.length > 0)) {
    const cfgEstilo =
      a.view?.estiloDetalhamento || opts.estiloDetalhamento
        ? { ...(a.view?.estiloDetalhamento ?? {}), ...(opts.estiloDetalhamento ?? {}) }
        : undefined;
    const perfil = resolverEstiloDetalhamento(cfgEstilo, true);
    const espessura = espessuraDePapel(LARGURA_CONTORNO_ARMADURA, a.zoom, a.scale);
    const cor = perfil.monocromatico ? ESTILO_DETALHAMENTO.cores.monocromatico : a.theme.ink;
    for (const ring of a.section.silhouette.flatMap((p) => p)) {
      a.strokes.push({
        pts: ring,
        closed: true,
        ...espessura,
        color: cor,
        alpha: 1,
        role: 'armadura:contorno',
      });
    }
  }
  a.fills.push(...ops.fills);
  a.strokes.push(...ops.strokes);
}
