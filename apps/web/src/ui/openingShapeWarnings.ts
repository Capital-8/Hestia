import { openingHostIssues, openingShapeIssues } from '@hestia/engine';
import { isOpening, openingTypeById, type Id, type Project } from '@hestia/model';
import type { Lang } from '../editor/i18n.ts';

/** Aviso da forma do vão mostrado no ponto de uso: código estável e mensagem já traduzida. */
export interface AvisoDaForma {
  code: string;
  message: string;
}

/**
 * Avisos de `openingShapeIssues` da abertura selecionada, na ordem em que o motor os emite.
 * Vazio quando a abertura não existe, ou o tipo dela não tem forma (o vão é retangular) e ela não está em parede curva e inclinada.
 */
export function avisosDaForma(p: Project, openingId: Id, lang: Lang): AvisoDaForma[] {
  const o = p.elements[openingId];
  if (!o || !isOpening(o)) return [];
  const tipo = openingTypeById(p, o.typeId);
  // Esquadria em parede curva e inclinada (não suportada na 0.2.7) avisa mesmo sem forma; o resto só quando o tipo tem forma.
  const issues = [...(tipo?.shape ? openingShapeIssues(p, lang) : []), ...openingHostIssues(p, lang)];
  return issues.filter((i) => i.elementId === openingId).map((i) => ({ code: i.code, message: i.message }));
}
