import type { Id, Project, SectionView } from './types.ts';
import { t, type Lang } from './i18n.ts';

/**
 * Cabeça e texto da linha de nível num corte/elevação (issue #47): deslocamento em metros, em `t` (`dx`, ao longo da
 * linha do corte) e `z` (`dy`, para cima), em relação à ponta da linha. `dy` ≠ 0 faz a linha dobrar até a cabeça (a
 * quebra/cotovelo); `dy` negativo põe a cabeça e o texto abaixo da linha. Ausente na vista = cabeça na ponta, como antes.
 */
export interface SectionLevelHead {
  dx: number;
  dy: number;
}

/** Deslocamento máximo aceito em cada eixo (m): barra valores absurdos vindos de arquivo. */
export const SECTION_LEVEL_HEAD_MAX = 1000;

/** Cabeça gravada para o nível, ou undefined quando ela fica na ponta. */
export function sectionLevelHeadOf(v: Pick<SectionView, 'levelHeads'> | undefined, levelId: Id): SectionLevelHead | undefined {
  return v?.levelHeads?.[levelId];
}

/** Cabeça com `dx`/`dy` zero é o mesmo que ausente. */
export const sectionLevelHeadIsZero = (h: SectionLevelHead | undefined): boolean => !h || (h.dx === 0 && h.dy === 0);

/** Motivo de recusa de uma cabeça, ou null. */
export function sectionLevelHeadIssue(head: SectionLevelHead, lang: Lang = 'pt'): string | null {
  if (!head || typeof head !== 'object') return t(lang, 'md_cmd_head_invalid');
  for (const v of [head.dx, head.dy]) {
    if (typeof v !== 'number' || !Number.isFinite(v) || Math.abs(v) > SECTION_LEVEL_HEAD_MAX) return t(lang, 'md_cmd_head_invalid');
  }
  return null;
}

/**
 * Aplica ou limpa a cabeça do nível numa vista de corte/elevação. `undefined` (ou deslocamento zero) devolve a cabeça à
 * ponta da linha e remove a entrada, e o campo some da vista quando fica vazio (arquivo igual ao antigo).
 */
export function applySectionLevelHead(p: Project, sectionId: Id, levelId: Id, head: SectionLevelHead | undefined, lang: Lang = 'pt'): void {
  const view = p.views.find((v) => v.id === sectionId);
  if (!view) throw new Error(t(lang, 'md_cmd_section_view_missing'));
  if (sectionLevelHeadIsZero(head)) {
    if (!view.levelHeads || !(levelId in view.levelHeads)) return;
    const next = { ...view.levelHeads };
    delete next[levelId];
    if (Object.keys(next).length > 0) view.levelHeads = next;
    else delete view.levelHeads;
    return;
  }
  if (!p.levels.some((l) => l.id === levelId)) throw new Error(t(lang, 'md_cmd_section_level_missing'));
  const issue = sectionLevelHeadIssue(head!, lang);
  if (issue) throw new Error(issue);
  view.levelHeads = { ...(view.levelHeads ?? {}), [levelId]: { dx: head!.dx, dy: head!.dy } };
}
