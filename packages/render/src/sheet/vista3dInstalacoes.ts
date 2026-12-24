import { disciplineOfElement, isComponent, planOf, projectSheets, type GraphicsCategory, type Id, type Project } from '@hestia/model';

/** Categorias que saem do primeiro plano do isométrico de instalações: o edifício não esconde tubos e aparelhos. */
const CATEGORIAS_DO_EDIFICIO: readonly GraphicsCategory[] = [
  'wall', 'door', 'window', 'floor', 'slab', 'roof', 'stair', 'railing', 'brise', 'vegetacao', 'mass', 'site', 'lot',
  'room', 'annotation', 'generic', 'column', 'beam', 'footing', 'ceiling', 'ramp', 'pool', 'component',
];

/** O projeto tem alguma instalação (tubulação, aparelho, dispositivo ou equipamento MEP)? */
function temInstalacoes(p: Project): boolean {
  return Object.values(p.elements).some((e) => {
    if (!isComponent(e)) return false;
    const d = disciplineOfElement(e, p);
    return d !== 'arquitetura' && d !== 'estrutura';
  });
}

/** Vistas de papel/diagrama que identificam uma prancha de instalações mesmo sem disciplina gravada. */
function vistaDeInstalacoes(view: { kind: string }): boolean {
  return view.kind === 'mepLegend' || view.kind === 'loadSchedule' || view.kind === 'mepTable'
    || view.kind === 'tabelaDimensionamentoHidraulico' || view.kind === 'unifilar' || view.kind === 'esquemaQuadro'
    || view.kind === 'preventivoTable' || view.kind === 'preventivoNotes';
}

/** A vista 3D está numa prancha de instalações (pela disciplina, por planta MEP ou por legenda/tabela/diagrama nela)? */
export function emPranchaDeInstalacoes(p: Project, viewportId: Id): boolean {
  const s = projectSheets(p).find((x) => x.viewports.some((v) => v.id === viewportId));
  if (!s) return false;
  if (/hidr|sanit|plumb|eletr|electr|prevent|inc[êe]nd|fire|mep|instal|hvac|clima|g[áa]s/i.test(s.discipline ?? '')) return true;
  return s.viewports.some((v) => {
    if (vistaDeInstalacoes(v.view)) return true;
    if (v.view.kind !== 'plan') return false;
    const d = planOf(p, v.view.levelId, v.view.planId).discipline;
    return d !== 'arquitetura' && d !== 'estrutura';
  });
}

/** No isométrico de instalações com tubos/aparelhos, tira o edifício da frente; nas demais vistas, mantém as escolhas. */
export function overridesDaVista3d(p: Project, isometrico: boolean, overrides: NonNullable<Project['view3d']>['overrides']): NonNullable<Project['view3d']>['overrides'] {
  if (!isometrico || !temInstalacoes(p)) return overrides;
  const out = { ...overrides };
  for (const cat of CATEGORIAS_DO_EDIFICIO) out[cat] = { ...out[cat], visible: false };
  return out;
}
