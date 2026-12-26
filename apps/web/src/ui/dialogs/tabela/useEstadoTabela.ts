import { useEffect, useMemo, useState } from 'react';
import { alternarColuna, type Agrupamento } from './modelo.ts';
import { PADRAO, ehPadrao, gravarPreferencias, lerPreferencias, type Preferencias } from './preferencias.ts';

export interface Ordem<K extends string = string> {
  key: K;
  dir: 1 | -1;
}

/** O que existe no projeto aberto: o que foi lembrado e não está aqui não vale. */
export interface ContextoTabela {
  niveis?: readonly string[];
  tipos?: readonly string[];
  /** Colunas que aceitam ordenação. */
  ordenaveis?: readonly string[];
  /** Agrupamentos que a tabela oferece. */
  grupos?: { tipo?: unknown; nivel?: unknown };
}

export interface EstadoTabela<K extends string = string> {
  levelId: string;
  setLevelId: (v: string) => void;
  typeId: string;
  setTypeId: (v: string) => void;
  sort: Ordem<K> | null;
  ordenarPor: (key: K) => void;
  ocultas: ReadonlySet<string>;
  alternar: (id: string, todas: readonly string[]) => void;
  agrupar: Agrupamento;
  setAgrupar: (v: Agrupamento) => void;
  /** Escolha própria da tabela; vazio é o padrão. */
  extra: (nome: string) => string;
  setExtra: (nome: string, v: string) => void;
  /** Há algo diferente do padrão. */
  alterada: boolean;
  restaurar: () => void;
}

/** Escolhas de uma tabela, lembradas neste computador. `tabela` identifica a categoria. */
export function useEstadoTabela<K extends string = string>(tabela: string, contexto: ContextoTabela = {}): EstadoTabela<K> {
  const [pref, setPref] = useState<Preferencias>(() => lerPreferencias(tabela));
  useEffect(() => gravarPreferencias(tabela, pref), [tabela, pref]);
  const ocultas = useMemo(() => new Set(pref.ocultas), [pref.ocultas]);
  const mudar = (parte: Partial<Preferencias>): void => setPref((p) => ({ ...p, ...parte }));
  const valido = (v: string, existentes: readonly string[] | undefined): string => (v && existentes?.includes(v) ? v : '');
  return {
    levelId: valido(pref.levelId, contexto.niveis),
    setLevelId: (levelId) => mudar({ levelId }),
    typeId: valido(pref.typeId, contexto.tipos),
    setTypeId: (typeId) => mudar({ typeId }),
    sort: pref.sort && contexto.ordenaveis?.includes(pref.sort.key) ? (pref.sort as Ordem<K>) : null,
    ordenarPor: (key) => {
      if (contexto.ordenaveis?.includes(key)) setPref((p) => ({ ...p, sort: p.sort?.key === key ? { key, dir: p.sort.dir === 1 ? -1 : 1 } : { key, dir: 1 } }));
    },
    ocultas,
    alternar: (id, todas) => setPref((p) => ({ ...p, ocultas: [...alternarColuna(new Set(p.ocultas), id, todas)] })),
    agrupar: pref.agrupar && contexto.grupos?.[pref.agrupar] ? pref.agrupar : '',
    setAgrupar: (agrupar) => mudar({ agrupar }),
    extra: (nome) => pref.extra[nome] ?? '',
    setExtra: (nome, v) => setPref((p) => ({ ...p, extra: { ...p.extra, [nome]: v } })),
    alterada: !ehPadrao(pref),
    restaurar: () => setPref(PADRAO),
  };
}
