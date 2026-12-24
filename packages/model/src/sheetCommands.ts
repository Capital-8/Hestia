import type { ProjectTitleData } from './sheet.ts';
import { ehDetalhePreventivoId, valorDetalhePreventivoIssue } from './detalhesPreventivo.ts';
import { ehArmaduraDetailPart, ehArmaduraDetailKind, resolverElementoDetalheArmadura } from './detalheArmadura.ts';
import { newId } from './ids.ts';
import { projectSheets, sheetIssue, sheetOf, sheetView3DCameraIssue, viewportIssue, type Sheet, type SheetViewport, type SheetViewSource } from './sheet.ts';
import type { Id, Project } from './types.ts';
import { t as translate, type Lang } from './i18n.ts';
import { BUILTIN_PREFIX, allStampTemplates, isCustomFieldKey, mapStampFieldRefs, sheetTemplateIssue, stampFieldsIssue, stampImageIssue, stampTemplateIssue, type ProjectStampField, type SheetTemplate, type StampTemplate } from './stamp.ts';

/**
 * Comandos de pranchas (decisão 0022). Recusam com mensagem pt-BR e não alteram o projeto. Mudar tamanho, orientação ou
 * margem revalida todas as vistas: a mudança é recusada se alguma vista ficaria fora da folha.
 */
export type SheetCommand =
  | { type: 'addSheet'; sheet: Sheet }
  | { type: 'updateSheet'; id: Id; patch: Partial<Omit<Sheet, 'id' | 'viewports'>> }
  | { type: 'removeSheet'; id: Id }
  | { type: 'setSheetOrder'; ids: Id[] }
  | { type: 'addViewport'; sheetId: Id; viewport: SheetViewport }
  | { type: 'updateViewport'; sheetId: Id; id: Id; patch: Partial<Omit<SheetViewport, 'id'>> }
  | { type: 'removeViewport'; sheetId: Id; id: Id }
  /** Cria ou substitui um modelo de carimbo do projeto (os embutidos não se alteram). */
  | { type: 'upsertStampTemplate'; template: StampTemplate }
  | { type: 'setTitleData'; data: ProjectTitleData }
  /** Grava a lista de campos criados pelo usuário (cria, renomeia, preenche e exclui; o excluído sai dos selos). */
  | { type: 'setStampFields'; fields: ProjectStampField[] }
  /** Remove um modelo de carimbo; recusa se um modelo de prancha ou uma prancha ainda o usa. */
  | { type: 'removeStampTemplate'; id: Id }
  | { type: 'upsertSheetTemplate'; template: SheetTemplate }
  | { type: 'removeSheetTemplate'; id: Id };

/** Remove as viewports cuja fonte não existe mais (usado ao apagar planta de área ou nível, no mesmo comando). */
export function dropOrphanViewports(p: Project): void {
  if (!p.sheets?.some((s) => s.viewports.some((v) => viewSourceIssue(p, v.view)))) return;
  p.sheets = p.sheets.map((s) => (s.viewports.some((v) => viewSourceIssue(p, v.view)) ? { ...s, viewports: s.viewports.filter((v) => !viewSourceIssue(p, v.view)) } : s));
}

type SourceProject = Pick<Project, 'levels' | 'views'> & Partial<Pick<Project, 'areaPlans' | 'planViews' | 'elements' | 'componentFamilies'>>;

/** Motivo de recusa de uma fonte de vista SEM olhar `planId` (nível ou seção que precisa existir), ou null. */
export function viewSourceBaseIssue(p: SourceProject, view: SheetViewSource, lang: Lang = 'pt'): string | null {
  if (view.kind === 'plan' && !p.levels.some((l) => l.id === view.levelId)) return translate(lang, 'md_level_missing');
  if (view.kind === 'planoEmergencia' && !p.levels.some((l) => l.id === view.levelId)) return translate(lang, 'md_level_missing');
  if (view.kind === 'detalhePreventivo') {
    if (!ehDetalhePreventivoId(view.detalhe)) return translate(lang, 'md_prev_detalhe_missing');
    for (const [k, v] of Object.entries(view.valores ?? {})) {
      const motivo = valorDetalhePreventivoIssue(view.detalhe, k, v, lang);
      if (motivo) return motivo;
    }
  }
  if (view.kind === 'mepLegend' && view.levelId !== undefined && !p.levels.some((l) => l.id === view.levelId)) return translate(lang, 'md_level_missing');
  if (view.kind === 'areaTable' && view.levelId !== undefined && !p.levels.some((l) => l.id === view.levelId)) return translate(lang, 'md_level_missing');
  if (view.kind === 'areaPlan' && !(p.areaPlans ?? []).some((a) => a.id === view.planId)) return translate(lang, 'md_area_plan_missing');
  if (view.kind === 'section' && !p.views.some((v) => v.id === view.sectionId)) return translate(lang, 'md_cmd_section_missing');
  if (view.kind === 'armaduraDetail' && view.desenho !== undefined) {
    // Composição do detalhamento: basta o elemento estrutural (inclusive laje e escada) existir.
    const e = view.elementId !== undefined ? p.elements?.[view.elementId] : undefined;
    if (typeof view.desenho !== 'string' || view.desenho === '' || view.elementId === undefined) return translate(lang, 'md_cmd_armadura_detail_missing');
    if (p.elements !== undefined && (!e || !['column', 'beam', 'footing', 'pile', 'slab', 'stair', 'ramp'].includes(e.kind))) return translate(lang, 'md_cmd_armadura_detail_missing');
  } else if (view.kind === 'armaduraDetail') {
    if (view.part !== undefined && !ehArmaduraDetailPart(view.part)) return translate(lang, 'md_cmd_armadura_detail_missing');
    if (view.elementKind !== undefined && !ehArmaduraDetailKind(view.elementKind)) return translate(lang, 'md_cmd_armadura_detail_missing');
    const hasSelector = view.elementId !== undefined || (typeof view.marca === 'string' && view.marca.trim() !== '');
    if (!hasSelector) return translate(lang, 'md_cmd_armadura_detail_missing');
    // Sem `elements` na fonte (validação parcial) só a forma do seletor vale; com elementos, o elemento/marca precisa existir.
    if (p.elements !== undefined && !resolverElementoDetalheArmadura(p as Pick<Project, 'elements'>, view)) {
      return translate(lang, 'md_cmd_armadura_detail_missing');
    }
  }
  // Quadros de especificação e notas gerais do preventivo não dependem de elemento: sempre válidos (o equipamento é conferido antes).
  // Diagrama unifilar: o quadro citado precisa continuar existindo; sem `quadroId` é o quadro virtual "Sem quadro".
  if (view.kind === 'unifilar' && view.quadroId !== undefined && p.elements !== undefined && p.elements[view.quadroId]?.kind !== 'component') {
    return translate(lang, 'md_cmd_panel_missing');
  }
  if (view.kind === 'esquemaQuadro' && p.elements !== undefined && p.elements[view.quadroId]?.kind !== 'component') {
    return translate(lang, 'md_cmd_panel_missing');
  }
  // Detalhe de família (D6b): a instância e o detalhe da família dela precisam existir. Sem `elements` na fonte não há o que conferir.
  if (view.kind === 'familyDetail' && p.elements !== undefined) {
    const c = p.elements[view.componentId];
    const familia = c?.kind === 'component' ? p.componentFamilies?.[c.familyId] : undefined;
    if (!familia || !(familia.detalhes ?? []).some((d) => d.id === view.detailId)) return 'Detalhe de família inexistente';
  }
  if (view.kind === '3d' && view.camera !== undefined) return sheetView3DCameraIssue(view.camera);
  if (view.kind === 'preventivoTable' && !['central', 'sirene', 'acionador', 'detector', 'cabo', 'luminaria'].includes(view.equipamento)) return 'Equipamento do quadro de especificação inválido';
  if (view.kind === 'freeText' && !(Number.isFinite(view.sizeMm) && view.sizeMm > 0)) return translate(lang, 'md_cmd_viewport_label_size');
  if (view.kind === 'freeImage') return stampImageIssue(view.src, lang);
  return null;
}

/** `planId` da vista de planta que não resolve (planta adicional inexistente ou de outro nível), ou null (decisão 0060 §6). */
export function viewPlanRefIssue(p: SourceProject, view: SheetViewSource, lang: Lang = 'pt'): string | null {
  if ((view.kind !== 'plan' && view.kind !== 'planoEmergencia') || view.planId === undefined) return null;
  const plan = (p.planViews ?? []).find((x) => x.id === view.planId);
  return plan && plan.levelId === view.levelId ? null : translate(lang, 'md_plan_view_missing');
}

/** Motivo de recusa de uma fonte de vista (nível, seção ou planta adicional que precisa existir), ou null. */
export function viewSourceIssue(p: SourceProject, view: SheetViewSource, lang: Lang = 'pt'): string | null {
  return viewSourceBaseIssue(p, view, lang) ?? viewPlanRefIssue(p, view, lang);
}

const refuse = (issue: string | null): void => {
  if (issue) throw new Error(issue);
};

function sheetRef(p: Project, id: Id, lang: Lang): Sheet {
  const s = sheetOf(p, id);
  if (!s) throw new Error(translate(lang, 'md_cmd_sheet_missing'));
  return s;
}

function setSheets(p: Project, next: Sheet[]): void {
  p.sheets = next;
}

/** Aplica um comando de prancha sobre o rascunho do projeto. Lança Error em texto pt-BR se recusar. */
export function applySheetCommand(p: Project, c: SheetCommand, lang: Lang = 'pt'): void {
  switch (c.type) {
    case 'addSheet': {
      refuse(sheetIssue(c.sheet, lang));
      if (projectSheets(p).some((s) => s.id === c.sheet.id)) throw new Error(translate(lang, 'md_cmd_sheet_exists'));
      c.sheet.viewports.forEach((v) => refuse(viewportIssue(c.sheet, v, lang) ?? viewSourceIssue(p, v.view, lang)));
      setSheets(p, [...projectSheets(p), c.sheet]);
      break;
    }
    case 'updateSheet': {
      const old = sheetRef(p, c.id, lang);
      const next: Sheet = { ...old, ...c.patch, id: old.id, viewports: old.viewports };
      refuse(sheetIssue(next, lang));
      next.viewports.forEach((v) => refuse(viewportIssue(next, v, lang)));
      setSheets(p, projectSheets(p).map((s) => (s.id === c.id ? next : s)));
      break;
    }
    case 'removeSheet': {
      sheetRef(p, c.id, lang);
      setSheets(p, projectSheets(p).filter((s) => s.id !== c.id));
      break;
    }
    case 'setSheetOrder': {
      const all = projectSheets(p);
      if (new Set(c.ids).size !== c.ids.length) throw new Error(translate(lang, 'md_cmd_sheet_order_duplicate'));
      for (const id of c.ids) if (!all.some((s) => s.id === id)) throw new Error(translate(lang, 'md_cmd_sheet_order_missing'));
      const byId = new Map(all.map((s) => [s.id, s]));
      const ordered = c.ids.map((id) => byId.get(id)!);
      // Pranchas não citadas (ex.: criadas por outro caminho) ficam no fim, na ordem atual.
      setSheets(p, [...ordered, ...all.filter((s) => !c.ids.includes(s.id))]);
      break;
    }
    case 'addViewport': {
      const old = sheetRef(p, c.sheetId, lang);
      if (old.viewports.some((v) => v.id === c.viewport.id)) throw new Error(translate(lang, 'md_cmd_viewport_exists'));
      refuse(viewportIssue(old, c.viewport, lang) ?? viewSourceIssue(p, c.viewport.view, lang));
      setSheets(p, projectSheets(p).map((s) => (s.id === c.sheetId ? { ...s, viewports: [...s.viewports, c.viewport] } : s)));
      break;
    }
    case 'updateViewport': {
      const old = sheetRef(p, c.sheetId, lang);
      const cur = old.viewports.find((v) => v.id === c.id);
      if (!cur) throw new Error(translate(lang, 'md_view_missing'));
      const next: SheetViewport = { ...cur, ...c.patch, id: cur.id };
      refuse(viewportIssue(old, next, lang) ?? viewSourceIssue(p, next.view, lang));
      setSheets(p, projectSheets(p).map((s) => (s.id === c.sheetId ? { ...s, viewports: s.viewports.map((v) => (v.id === c.id ? next : v)) } : s)));
      break;
    }
    case 'setTitleData': {
      refuse(stampImageIssue(c.data.logo, lang));
      const clean = Object.fromEntries(Object.entries(c.data).filter(([, v]) => typeof v === 'string' && v.trim() !== '')) as ProjectTitleData;
      if (Object.keys(clean).length > 0) p.titleData = clean;
      else delete p.titleData;
      break;
    }
    case 'setStampFields': {
      refuse(stampFieldsIssue(c.fields, lang));
      const kept = new Set(c.fields.map((f) => f.id));
      const removed = new Set((p.stampFields ?? []).filter((f) => !kept.has(f.id)).map((f) => f.id));
      if (removed.size > 0 && p.stampTemplates) {
        p.stampTemplates = p.stampTemplates.map((t) => mapStampFieldRefs(t, (k) => (isCustomFieldKey(k) && removed.has(k.slice(k.indexOf(':') + 1)) ? undefined : k)));
      }
      const clean = c.fields.map((f) => ({ id: f.id, name: f.name.trim(), ...(f.value?.trim() ? { value: f.value } : {}) }));
      if (clean.length > 0) p.stampFields = clean;
      else delete p.stampFields;
      break;
    }
    case 'upsertStampTemplate': {
      if (c.template.id.startsWith(BUILTIN_PREFIX)) throw new Error(translate(lang, 'md_cmd_sheet_size_unknown'));
      refuse(stampTemplateIssue(c.template, lang));
      const all = p.stampTemplates ?? [];
      p.stampTemplates = all.some((t) => t.id === c.template.id) ? all.map((t) => (t.id === c.template.id ? c.template : t)) : [...all, c.template];
      break;
    }
    case 'removeStampTemplate': {
      const usedBySheet = projectSheets(p).some((s) => s.stamp?.templateId === c.id);
      const usedByTemplate = (p.sheetTemplates ?? []).some((t) => t.stampId === c.id);
      if (usedBySheet || usedByTemplate || !(p.stampTemplates ?? []).some((t) => t.id === c.id)) throw new Error(translate(lang, 'md_cmd_sheet_missing'));
      p.stampTemplates = (p.stampTemplates ?? []).filter((t) => t.id !== c.id);
      break;
    }
    case 'upsertSheetTemplate': {
      if (c.template.id.startsWith(BUILTIN_PREFIX)) throw new Error(translate(lang, 'md_cmd_sheet_size_unknown'));
      refuse(sheetTemplateIssue(c.template, allStampTemplates(p).some((t) => t.id === c.template.stampId), lang));
      const all = p.sheetTemplates ?? [];
      p.sheetTemplates = all.some((t) => t.id === c.template.id) ? all.map((t) => (t.id === c.template.id ? c.template : t)) : [...all, c.template];
      break;
    }
    case 'removeSheetTemplate': {
      if (!(p.sheetTemplates ?? []).some((t) => t.id === c.id)) throw new Error(translate(lang, 'md_cmd_sheet_missing'));
      p.sheetTemplates = (p.sheetTemplates ?? []).filter((t) => t.id !== c.id);
      break;
    }
    case 'removeViewport': {
      const old = sheetRef(p, c.sheetId, lang);
      if (!old.viewports.some((v) => v.id === c.id)) throw new Error(translate(lang, 'md_view_missing'));
      setSheets(p, projectSheets(p).map((s) => (s.id === c.sheetId ? { ...s, viewports: s.viewports.filter((v) => v.id !== c.id) } : s)));
      break;
    }
  }
}

/** Id novo de prancha ou vista (prefixos `sht` e `vpt`), para quem monta os comandos. */
export const newSheetId = (): Id => newId('sht');
export const newViewportId = (): Id => newId('vpt');
export const newStampTemplateId = (): Id => newId('stp');
export const newSheetTemplateId = (): Id => newId('stt');
