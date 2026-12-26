/**
 * Escolhas de cada tabela lembradas neste computador (preferência da tela, fora do projeto): colunas escondidas, ordem,
 * agrupamento e filtros. Sem armazenamento, ou com conteúdo estragado, vale o padrão.
 */
import { safeGet, safeRemove, safeSet } from '../../../editor/storage.ts';
import type { Agrupamento } from './modelo.ts';

export interface Preferencias {
  levelId: string;
  typeId: string;
  sort: { key: string; dir: 1 | -1 } | null;
  ocultas: string[];
  agrupar: Agrupamento;
  /** Escolhas próprias de uma tabela (categoria, forma, colunas opcionais). */
  extra: Record<string, string>;
}

export const PADRAO: Preferencias = { levelId: '', typeId: '', sort: null, ocultas: [], agrupar: '', extra: {} };

export const chaveDaTabela = (tabela: string): string => `hestia.tabela.v1.${tabela}`;

const texto = (v: unknown): string => (typeof v === 'string' ? v : '');
const objeto = (v: unknown): Record<string, unknown> => (v !== null && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

export function lerPreferencias(tabela: string): Preferencias {
  let d: Record<string, unknown>;
  try {
    d = objeto(JSON.parse(safeGet(chaveDaTabela(tabela)) ?? 'null'));
  } catch {
    return PADRAO;
  }
  const s = objeto(d.sort);
  return {
    levelId: texto(d.levelId),
    typeId: texto(d.typeId),
    sort: typeof s.key === 'string' && (s.dir === 1 || s.dir === -1) ? { key: s.key, dir: s.dir } : null,
    ocultas: Array.isArray(d.ocultas) ? d.ocultas.filter((x): x is string => typeof x === 'string') : [],
    agrupar: d.agrupar === 'tipo' || d.agrupar === 'nivel' ? d.agrupar : '',
    extra: Object.fromEntries(Object.entries(objeto(d.extra)).filter((e): e is [string, string] => typeof e[1] === 'string')),
  };
}

export const ehPadrao = (p: Preferencias): boolean =>
  !p.levelId && !p.typeId && !p.sort && p.ocultas.length === 0 && !p.agrupar && Object.values(p.extra).every((v) => v === '');

export function gravarPreferencias(tabela: string, p: Preferencias): void {
  if (ehPadrao(p)) safeRemove(chaveDaTabela(tabela));
  else safeSet(chaveDaTabela(tabela), JSON.stringify(p));
}
