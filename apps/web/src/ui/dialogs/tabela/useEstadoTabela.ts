import { useState } from 'react';
import { alternarColuna, type Agrupamento } from './modelo.ts';

export interface Ordem<K extends string = string> {
  key: K;
  dir: 1 | -1;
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
}

/** Escolhas de uma tabela (filtros, ordem, colunas escondidas e agrupamento). `tabela` identifica a categoria. */
export function useEstadoTabela<K extends string = string>(_tabela: string): EstadoTabela<K> {
  const [levelId, setLevelId] = useState('');
  const [typeId, setTypeId] = useState('');
  const [sort, setSort] = useState<Ordem<K> | null>(null);
  const [ocultas, setOcultas] = useState<ReadonlySet<string>>(() => new Set());
  const [agrupar, setAgrupar] = useState<Agrupamento>('');
  return {
    levelId,
    setLevelId,
    typeId,
    setTypeId,
    sort,
    ordenarPor: (key) => setSort((s) => (s && s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 })),
    ocultas,
    alternar: (id, todas) => setOcultas((o) => alternarColuna(o, id, todas)),
    agrupar,
    setAgrupar,
  };
}
