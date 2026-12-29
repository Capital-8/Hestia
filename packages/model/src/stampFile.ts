import { stampTemplateIssue, structuredCloneJson, type StampElement, type StampFieldRef, type StampTemplate } from './stamp.ts';
import { isCustomFieldKey, type ProjectStampField } from './stampFields.ts';
import type { Lang } from './i18n.ts';
import type { Id } from './types.ts';

/** Arquivo de modelo de carimbo (exportar/importar) e referências a campos criados pelo usuário. */
const msg = (lang: Lang, pt: string, en: string, es: string): string => (lang === 'pt' ? pt : lang === 'es' ? es : en);

/** Formato do arquivo de modelo de carimbo (exportar/importar). */
export interface StampTemplateFile {
  format: 'hestia-stamp';
  version: 1;
  template: StampTemplate;
  /** Nomes dos campos criados pelo usuário que o modelo usa (os valores ficam no projeto). */
  fields?: { id: string; name: string }[];
}

/** Ids dos campos criados pelo usuário que o modelo usa. */
export function stampCustomFieldIds(t: Pick<StampTemplate, 'elements'>): string[] {
  const ids = new Set<string>();
  const add = (k: StampFieldRef | undefined): void => {
    if (k !== undefined && isCustomFieldKey(k)) ids.add(k.slice(k.indexOf(':') + 1));
  };
  for (const e of t.elements) {
    if (e.kind === 'field') add(e.field);
    else if (e.kind === 'grid') for (const c of e.cells) add(c.field);
  }
  return [...ids];
}

/** Troca a referência a campo em todo o modelo; `next` undefined tira o campo (elemento sai, célula esvazia). */
export function mapStampFieldRefs(t: StampTemplate, next: (key: StampFieldRef) => StampFieldRef | undefined): StampTemplate {
  return {
    ...t,
    elements: t.elements.flatMap((e): StampElement[] => {
      if (e.kind === 'field') {
        const field = next(e.field);
        return field === undefined ? [] : [field === e.field ? e : { ...e, field }];
      }
      if (e.kind !== 'grid') return [e];
      return [{ ...e, cells: e.cells.map((c) => {
        if (c.field === undefined) return c;
        const field = next(c.field);
        if (field === c.field) return c;
        const out = { ...c, field };
        if (field === undefined) {
          delete out.field;
          delete out.label;
        }
        return out;
      }) }];
    }),
  };
}

export function exportStampTemplate(t: StampTemplate, fields: readonly ProjectStampField[] = []): string {
  const used = stampCustomFieldIds(t);
  const names = fields.filter((f) => used.includes(f.id)).map((f) => ({ id: f.id, name: f.name }));
  const file: StampTemplateFile = { format: 'hestia-stamp', version: 1, template: structuredCloneJson(t), ...(names.length > 0 ? { fields: names } : {}) };
  return JSON.stringify(file, null, 2);
}

/** Lê um arquivo de modelo; devolve o modelo (com id novo) ou o motivo da recusa. */
export function parseStampTemplateFile(raw: string, newId: Id, lang: Lang = 'pt'): { template: StampTemplate; fields: { id: string; name: string }[] } | { error: string } {
  const invalid = msg(lang, 'Arquivo de modelo de carimbo inválido.', 'Invalid title block template file.', 'Archivo de plantilla de cajetín no válido.');
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: invalid };
  }
  const file = data as Partial<StampTemplateFile> | null;
  if (!file || file.format !== 'hestia-stamp' || file.version !== 1 || !file.template || !Array.isArray(file.template.elements)) return { error: invalid };
  const template: StampTemplate = { ...structuredCloneJson(file.template), id: newId };
  const issue = stampTemplateIssue(template, lang);
  const fields = (Array.isArray(file.fields) ? file.fields : []).filter((f) => typeof f?.id === 'string' && typeof f.name === 'string' && f.id !== '' && f.name.trim() !== '');
  return issue ? { error: issue } : { template, fields: fields.map((f) => ({ id: f.id, name: f.name })) };
}
