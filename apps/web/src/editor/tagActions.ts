import { areaPlanOf, beamMidPoint, caixaChamadaMm, defaultTagFamilyIdOf, duplicateMarks, elementTagText, etiquetaAutomaticaInforma, isBeam, isColumn, isElementoEstrutural, isFooting, isOpening, isWall, markAssignments, mepTagCategoryOf, newId, planAnnotationsOf, posicionarChamadasArmadura, sectionAnnotationsOf, TAG_FAMILY_PADRAO, tagFamiliesOf, type Element, type ElementTag, type Id, type Project } from '@hestia/model';
import { levelFrames, openingTagPoint, pointAt } from '@hestia/engine';
import { editor } from './controller.ts';
import { useUi } from './state.ts';
import { planViewIdDe } from './viewIdentity.ts';

function levelOf(p: Project, element: Element): Id | null {
  if ('levelId' in element) return element.levelId;
  if (isOpening(element)) { const host = p.elements[element.hostId]; return isWall(host) ? host.levelId : null; }
  return null;
}

function center(p: Project, element: Element): { x: number; y: number } {
  if (isWall(element)) {
    if (Math.abs(element.sag) > 1e-4) {
      const f = levelFrames(p, element.levelId).find((x) => x.wall.id === element.id);
      if (f) return pointAt(f, f.length / 2, f.sMid);
    }
    return { x: (element.a.x + element.b.x) / 2, y: (element.a.y + element.b.y) / 2 };
  }
  if (isOpening(element)) {
    const host = p.elements[element.hostId];
    if (isWall(host)) {
      const f = levelFrames(p, host.levelId).find((x) => x.wall.id === host.id);
      if (f) return pointAt(f, element.offset, f.sMid);
      const dx = host.b.x - host.a.x; const dy = host.b.y - host.a.y; const len = Math.hypot(dx, dy) || 1; return { x: host.a.x + dx * element.offset / len, y: host.a.y + dy * element.offset / len };
    }
  }
  if (element.kind === 'room') return element.point;
  if (element.kind === 'component') return { x: element.x, y: element.y };
  // Estruturais: centro real do elemento (antes caíam todos em 0,0 e as etiquetas empilhavam na origem).
  if (isColumn(element) || isFooting(element)) return { x: element.at.x, y: element.at.y };
  if (isBeam(element)) return beamMidPoint(element);
  if ('boundary' in element && (element.boundary?.length ?? 0) > 0) {
    const b = element.boundary!;
    return { x: b.reduce((s, q) => s + q.x, 0) / b.length, y: b.reduce((s, q) => s + q.y, 0) / b.length };
  }
  return { x: 0, y: 0 };
}

/** Ponto inicial da etiqueta: esquadria no lugar inteligente (fora do arco); o resto, no centro do elemento. */
function tagStart(p: Project, element: Element, planId?: Id): { x: number; y: number } {
  return (isOpening(element) ? openingTagPoint(p, element.id, { planId }) : null) ?? center(p, element);
}

export interface TagAllOptions {
  categories?: ReadonlySet<string>;
  familiesByCategory?: Readonly<Record<string, Id>>;
  orientation?: 'horizontal' | 'vertical';
  leader?: boolean;
}

function activeViewTagContext(p: Project): { levelId: Id; planId?: Id; sectionId?: Id; existing: Set<Id> } {
  const st = useUi.getState();
  const levelId = st.levelId;
  // Planta dona das anotações: a de área ou a de disciplina (0060 §5); a padrão usa as do nível.
  const pvId = planViewIdDe(st);
  const pv = pvId ? (p.planViews ?? []).find((x) => x.id === pvId && x.levelId === levelId) : undefined;
  const planId = pv ? pv.id : st.planKind === 'area' && st.areaPlanId ? st.areaPlanId : undefined;
  const sectionId = st.view === 'section' && st.sectionId ? st.sectionId : undefined;
  const currentTags = sectionId
    ? sectionAnnotationsOf(p.views.find((v) => v.id === sectionId)).tags
    : pv
      ? planAnnotationsOf(pv).tags
    : planId
      ? (areaPlanOf(p, planId) ? planAnnotationsOf(areaPlanOf(p, planId)!).tags : [])
      : (p.levels.find((x) => x.id === levelId)?.tags ?? []);
  return { levelId, planId, sectionId, existing: new Set(currentTags.map((x) => x.hostId)) };
}

/** Categoria de etiqueta de um componente MEP, derivada da família dele; null nas demais peças. */
function categoriaMepDe(p: Project, element: Element): ReturnType<typeof mepTagCategoryOf> {
  return element.kind === 'component' ? mepTagCategoryOf(p.componentFamilies?.[element.familyId]) : null;
}

/**
 * Quantidade de elementos ainda sem etiqueta por categoria na vista ativa: `element.kind` para a arquitetura e a
 * categoria elétrica/hidráulica (`mepTomada`, `mepTubo`…) para os componentes MEP.
 */
export function untaggedCountsByCategory(): Record<string, number> {
  const p = editor.project;
  const { levelId, existing } = activeViewTagContext(p);
  const counts: Record<string, number> = {};
  for (const e of Object.values(p.elements)) {
    if (e.kind === 'room' || levelOf(p, e) !== levelId || existing.has(e.id)) continue;
    const key = e.kind === 'component' ? categoriaMepDe(p, e) : e.kind;
    if (!key || (e.kind === 'component' && !etiquetaAutomaticaInforma(p, e))) continue;
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** Equivalente a Tag All Not Tagged: cria etiquetas associativas, uma por elemento ainda sem etiqueta na vista. */
export function tagAllNotTagged(opts?: TagAllOptions): number {
  const p = editor.project;
  const st = useUi.getState();
  const { levelId, planId, sectionId, existing } = activeViewTagContext(p);
  const property = st.options.tagProperty ?? 'type';
  const orientation = opts?.orientation ?? st.options.tagOrientation ?? 'horizontal';
  const leader = opts?.leader ?? false;
  const baseFamilyId = st.options.tagFamilyId ?? defaultTagFamilyIdOf(p.settings);
  const fams = tagFamiliesOf(p.settings);
  const openingFallback = fams.some((f) => f.id === 'tagfam_marca') ? 'tagfam_marca' : baseFamilyId;
  const markFamily = fams.find((f) => f.id === 'tagfam_marca')?.id;
  const alvos = Object.values(p.elements)
    .filter((e) => {
      if (e.kind === 'room' || levelOf(p, e) !== levelId || existing.has(e.id)) return false;
      if (e.kind === 'component' && !etiquetaAutomaticaInforma(p, e)) return false;
      const key = e.kind === 'component' ? categoriaMepDe(p, e) : e.kind;
      return key !== null && (!opts?.categories || opts.categories.has(key));
    });
  const itemsParciais = alvos.map((e) => {
    const key = e.kind === 'component' ? categoriaMepDe(p, e) : e.kind;
    const estrutural = isElementoEstrutural(e);
    let familyId = opts?.familiesByCategory?.[key ?? '']
      ?? (isOpening(e) && baseFamilyId === TAG_FAMILY_PADRAO ? openingFallback : baseFamilyId);
    // Estrutural mostra a MARCA estrutural (não o código do tipo): usa a família com {mark} ou o token `mark`.
    if (estrutural) {
      const escolhida = fams.find((f) => f.id === familyId);
      if (!escolhida || !escolhida.format.includes('{mark}')) familyId = markFamily ?? '';
    }
    const propertyItem: ElementTag['property'] = estrutural ? 'mark' : property;
    return { id: newId('tag'), hostId: e.id, at: tagStart(p, e, planId), property: propertyItem, ...(familyId ? { familyId } : {}), orientation, leader };
  });
  if (!itemsParciais.length) { useUi.setState({ status: { key: 'edc_all_tagged' } }); return 0; }
  // Espalha as etiquetas novas (afastamento em passos de papel) para não empilharem sobre o mesmo ponto nem sobre
  // as etiquetas já existentes na vista.
  const planViewAtiva = planId ? (p.planViews ?? []).find((x) => x.id === planId && x.levelId === levelId) : undefined;
  const existentesTags = sectionId
    ? sectionAnnotationsOf(p.views.find((v) => v.id === sectionId)).tags
    : planViewAtiva
      ? planAnnotationsOf(planViewAtiva).tags
      : planId
        ? (areaPlanOf(p, planId) ? planAnnotationsOf(areaPlanOf(p, planId)!).tags : [])
        : (p.levels.find((x) => x.id === levelId)?.tags ?? []);
  const escala = editor.viewScale();
  const obstaculos = existentesTags
    .filter((tg) => !itemsParciais.some((it) => it.id === tg.id))
    .map((tg) => {
      const texto = elementTagText(p, tg) || ' ';
      const box = caixaChamadaMm(texto, 1.6);
      const mPorMm = escala / 1000;
      return { x: tg.at.x, y: tg.at.y, hw: (box.w / 2) * mPorMm, hh: (box.h / 2) * mPorMm };
    });
  const posicoes = posicionarChamadasArmadura(
    itemsParciais.map((it) => {
      const texto = elementTagText(p, { ...it, at: { x: 0, y: 0 } } as ElementTag) || ' ';
      return { id: it.id, ancora: it.at, texto };
    }),
    { escala, fontMm: 1.6, obstaculos },
  );
  const items: ElementTag[] = itemsParciais.map((it) => ({ ...it, at: posicoes.get(it.id) ?? it.at }));
  editor.store.transaction('edc_undo_tag_all', () => {
    for (const item of items) editor.store.exec({ type: 'addTag', levelId, ...(planId ? { planId } : {}), ...(sectionId ? { sectionId } : {}), item });
  });
  const key = items.length === 1 ? 'edc_tags_created_one' : 'edc_tags_created_many';
  useUi.setState({ status: { key, args: { n: items.length } } });
  return items.length;
}

/** Numera marcas (P01, J01…) de portas e janelas sem marca e avisa caso existam marcas repetidas. */
export function numberOpeningMarks(renumber = false): number {
  const p = editor.project;
  const assignments = markAssignments(p, { onlyEmpty: !renumber });
  if (assignments.length > 0) {
    editor.store.exec({ type: 'setMarks', assignments }, 'Numerar marcas');
  }
  const dups = duplicateMarks(editor.project);
  if (dups.size > 0) {
    useUi.setState({ status: { key: 'tg_msg_marks_duplicates', args: { marks: [...dups.keys()].join(', ') } } });
    return assignments.length;
  }
  if (assignments.length === 0) {
    useUi.setState({ status: { key: 'tg_msg_marks_none' } });
    return 0;
  }
  useUi.setState({ status: { key: renumber ? 'tg_msg_marks_renumbered' : 'tg_msg_marks_done', args: { n: assignments.length } } });
  return assignments.length;
}
