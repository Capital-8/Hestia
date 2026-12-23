import type { Lang } from './i18n.ts';

/**
 * Campos de carimbo criados pelo usuário: o projeto guarda o nome e o valor (preenchido junto dos dados da obra) e os
 * selos apontam para o campo por `custom:<id>`. Ausente em arquivo antigo = nenhum campo criado.
 */
export interface ProjectStampField {
  id: string;
  name: string;
  value?: string;
}

export type StampCustomKey = `custom:${string}`;

export const CUSTOM_FIELD_PREFIX = 'custom:';
export const STAMP_FIELD_NAME_MAX = 40;
export const STAMP_FIELDS_MAX = 100;

export const isCustomFieldKey = (key: string): key is StampCustomKey => key.startsWith(CUSTOM_FIELD_PREFIX) && key.length > CUSTOM_FIELD_PREFIX.length;
export const customFieldKey = (id: string): StampCustomKey => `${CUSTOM_FIELD_PREFIX}${id}`;
export const customFieldId = (key: StampCustomKey): string => key.slice(CUSTOM_FIELD_PREFIX.length);

export const customFieldOf = (fields: readonly ProjectStampField[] | undefined, key: string): ProjectStampField | undefined =>
  isCustomFieldKey(key) ? fields?.find((f) => f.id === customFieldId(key)) : undefined;

const sameName = (a: string, b: string): boolean => a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

const msg = (lang: Lang, pt: string, en: string, es: string): string => (lang === 'pt' ? pt : lang === 'es' ? es : en);

/** Motivo de recusa da lista de campos, ou null. */
export function stampFieldsIssue(fields: readonly ProjectStampField[], lang: Lang = 'pt'): string | null {
  if (fields.length > STAMP_FIELDS_MAX) return msg(lang, 'Há campos demais no projeto.', 'Too many fields in the project.', 'Hay demasiados campos en el proyecto.');
  const ids = new Set<string>();
  for (const [i, f] of fields.entries()) {
    const name = typeof f.name === 'string' ? f.name.trim() : '';
    if (!name) return msg(lang, 'O campo precisa de um nome.', 'The field needs a name.', 'El campo necesita un nombre.');
    if (name.length > STAMP_FIELD_NAME_MAX) return msg(lang, 'Nome de campo longo demais (até 40 letras).', 'Field name is too long (up to 40 characters).', 'Nombre de campo demasiado largo (hasta 40 letras).');
    if (!f.id || ids.has(f.id)) return msg(lang, 'Campo com identificador repetido.', 'Field with a repeated id.', 'Campo con id repetido.');
    ids.add(f.id);
    if (fields.some((o, j) => j < i && sameName(o.name, name))) return msg(lang, 'Já existe um campo com esse nome.', 'A field with this name already exists.', 'Ya existe un campo con ese nombre.');
  }
  return null;
}

/**
 * Junta os campos que vieram num arquivo de modelo aos do projeto. Mesmo nome = mesmo campo; id já usado por outro nome
 * ganha um id novo. `idMap` diz o id do projeto para cada id do arquivo.
 */
export function mergeStampFields(
  current: readonly ProjectStampField[],
  incoming: readonly Pick<ProjectStampField, 'id' | 'name'>[],
  newId: () => string,
): { fields: ProjectStampField[]; idMap: Record<string, string>; added: string[] } {
  const fields = [...current];
  const idMap: Record<string, string> = {};
  const added: string[] = [];
  for (const f of incoming) {
    const found = fields.find((o) => sameName(o.name, f.name));
    if (found) {
      idMap[f.id] = found.id;
      continue;
    }
    const id = fields.some((o) => o.id === f.id) ? newId() : f.id;
    idMap[f.id] = id;
    fields.push({ id, name: f.name.trim() });
    added.push(f.name.trim());
  }
  return { fields, idMap, added };
}
