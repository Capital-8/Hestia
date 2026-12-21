import { familiaDaBiblioteca, type Component, type Project } from '@hestia/model';
import { tipoDaFamiliaDeTubo } from './tiposTubulacao.ts';

/*
 * Sistema/domínio de um trecho de tubulação. Tubos só se conectam com tubos do MESMO sistema (água fria com água fria, esgoto com
 * esgoto, eletroduto com eletroduto...); o campo usado é o domínio do tipo de tubulação ou, numa família sem tipo próprio, o domínio
 * declarado nas ligações da família (projeto ou biblioteca). Bitolas e tipos diferentes do mesmo domínio continuam se encaixando.
 */

/** Domínio/sistema da família de tubo `familiaId`, ou `null` quando não há como determinar. */
export function dominioDaFamiliaDeTubo(familiaId: string, p?: Pick<Project, 'componentFamilies'>): string | null {
  const tipo = tipoDaFamiliaDeTubo(familiaId);
  if (tipo) return tipo.dominio;
  const fam = p?.componentFamilies?.[familiaId] ?? familiaDaBiblioteca(familiaId);
  const lig = fam?.ligacoes?.find((l) => Boolean(l.dominio));
  return lig?.dominio ?? null;
}

/** Domínio/sistema do componente de tubo `c`, ou `null` quando não há como determinar. */
export function dominioDoComponenteDeTubo(p: Project, c: Pick<Component, 'familyId'>): string | null {
  return dominioDaFamiliaDeTubo(c.familyId, p);
}

/** Dois domínios conhecidos são compatíveis? Desconhecido (`null`/`undefined`) não bloqueia (famílias antigas seguem como antes). */
export function sistemasDeTuboCompativeis(a: string | null | undefined, b: string | null | undefined): boolean {
  return a === undefined || a === null || b === undefined || b === null || a === b;
}
