import { exportStampTemplate, newStampTemplateId, parseStampTemplateFile, type ProjectStampField, type StampTemplate } from '@hestia/model';

/**
 * Selos guardados neste computador, para todos os projetos: ficam no mesmo armazenamento do navegador que as outras
 * bibliotecas do usuário, cada um no formato do arquivo de modelo (com os nomes dos campos criados que usa).
 */
export interface StampStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const STAMP_LOCAL_KEY = 'hestia.selo.meus';
export const STAMP_LOCAL_MAX = 100;

export interface KeptStamp {
  /** Id do modelo quando foi guardado: guardar de novo substitui. */
  id: string;
  name: string;
  template: StampTemplate;
  fields: { id: string; name: string }[];
}

interface Entry {
  id: string;
  name: string;
  file: string;
}

export type KeepError = 'off' | 'full';
export type KeepResult = { list: KeptStamp[] } | { error: KeepError };

export function browserStorage(): StampStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Entradas como estão gravadas (as que esta versão não lê continuam guardadas). */
function entries(storage: StampStorage): Entry[] {
  try {
    const data: unknown = JSON.parse(storage.getItem(STAMP_LOCAL_KEY) ?? '[]');
    return Array.isArray(data) ? data.filter((e): e is Entry => typeof e?.id === 'string' && typeof e.name === 'string' && typeof e.file === 'string') : [];
  } catch {
    return [];
  }
}

export function readKeptStamps(storage: StampStorage | null): KeptStamp[] {
  if (!storage) return [];
  return entries(storage).flatMap((e) => {
    const r = parseStampTemplateFile(e.file, newStampTemplateId());
    return 'error' in r ? [] : [{ id: e.id, name: e.name, template: { ...r.template, id: e.id, name: e.name }, fields: r.fields }];
  });
}

function write(storage: StampStorage | null, change: (list: Entry[]) => Entry[]): KeepResult {
  if (!storage) return { error: 'off' };
  try {
    storage.getItem(STAMP_LOCAL_KEY);
  } catch {
    return { error: 'off' };
  }
  const next = change(entries(storage));
  try {
    storage.setItem(STAMP_LOCAL_KEY, JSON.stringify(next));
  } catch (e) {
    const name = (e as { name?: string } | null)?.name ?? '';
    return { error: /quota/i.test(name) ? 'full' : 'off' };
  }
  return { list: readKeptStamps(storage) };
}

/** Nome que ainda não existe na lista: "Selo", "Selo 2", "Selo 3"... */
export function freeName(name: string, taken: readonly string[]): string {
  const used = new Set(taken.map((n) => n.trim().toLocaleLowerCase()));
  const clean = name.trim();
  if (!used.has(clean.toLocaleLowerCase())) return clean;
  let n = 2;
  while (used.has(`${clean} ${n}`.toLocaleLowerCase())) n++;
  return `${clean} ${n}`;
}

export function keepStamp(storage: StampStorage | null, tpl: StampTemplate, fields: readonly ProjectStampField[]): KeepResult {
  return write(storage, (list) => {
    const rest = list.filter((e) => e.id !== tpl.id);
    const name = freeName(tpl.name, rest.map((e) => e.name));
    const entry = { id: tpl.id, name, file: exportStampTemplate({ ...tpl, name }, fields) };
    const at = list.findIndex((e) => e.id === tpl.id);
    const next = at < 0 ? [...list, entry] : list.map((e, i) => (i === at ? entry : e));
    return next.slice(Math.max(0, next.length - STAMP_LOCAL_MAX));
  });
}

export function renameKeptStamp(storage: StampStorage | null, id: string, name: string): KeepResult {
  return write(storage, (list) => list.map((e) => (e.id === id && name.trim() ? { ...e, name: freeName(name, list.filter((x) => x.id !== id).map((x) => x.name)) } : e)));
}

export const removeKeptStamp = (storage: StampStorage | null, id: string): KeepResult => write(storage, (list) => list.filter((e) => e.id !== id));
