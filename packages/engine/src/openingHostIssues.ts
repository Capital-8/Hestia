import { isOpening, isWall, paredeAceitaEsquadria, type Project, type ValidationIssue } from '@hestia/model';
import { t as tr, type Lang } from './i18nMessages.ts';

/**
 * Esquadrias hospedadas em parede curva E inclinada (0.2.7): a inserção é bloqueada, mas um projeto antigo pode já ter
 * esquadria nessa parede. Ela fica no arquivo (nunca é apagada) e é listada com este aviso de "não suportado nesta versão"
 * (`esquadria-em-parede-curva-inclinada`), em qualquer tipo (com ou sem forma); o desenho segue o caminho normal da parede.
 */
export function openingHostIssues(p: Project, lang: Lang = 'pt'): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  for (const o of Object.values(p.elements)) {
    if (!isOpening(o)) continue;
    const host = p.elements[o.hostId];
    if (!isWall(host) || paredeAceitaEsquadria(host)) continue;
    out.push({ severity: 'warning', code: 'esquadria-em-parede-curva-inclinada', message: tr(lang, 'egb_issue_opening_host_curved_tilted', { id: o.id, wall: host.id }), elementId: o.id, ids: [o.id, host.id] });
  }
  return out;
}
