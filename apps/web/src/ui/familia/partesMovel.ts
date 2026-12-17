import { analisarPartes, partesDaFamilia, type AnaliseDaParte, type CategoriaParte, type Familia, type ParteMovel } from '@hestia/model';
import { useMemo } from 'react';
import type { Dict } from '../../editor/i18n.ts';
import { CATEGORIAS_DA_ABA, abaDaCategoria, type AbaParte } from './camadas.ts';
import { useFamilia, useResolucao } from './familiaStore.ts';

/*
 * Partes do móvel no editor (0.3.0): liga as funções puras do modelo (`partes.ts`) ao que o 3D e o painel têm na mão:
 * os corpos e as peças resolvidos, com os índices que o visualizador usa para realçar. Sem DOM e sem store aqui (o hook
 * lê o store só para a família e a resolução correntes).
 */

export interface ItemResolvido {
  id: string;
  nome: string;
  papel?: string;
}

/** Itens ativos (os que existem com as opções de agora) a partir da resolução. */
export function itensAtivos(corpos: readonly ItemResolvido[], pecas: readonly ItemResolvido[]): { corpos: ItemResolvido[]; pecas: ItemResolvido[] } {
  return { corpos: [...corpos], pecas: [...pecas] };
}

export interface PartesDoMovel {
  partes: ParteMovel[];
  analise: Map<string, AnaliseDaParte>;
  categorias: ReadonlySet<CategoriaParte>;
}

export function calcularPartes(familia: Familia, corpos: readonly ItemResolvido[], pecas: readonly ItemResolvido[]): PartesDoMovel {
  const partes = partesDaFamilia(familia, itensAtivos(corpos, pecas));
  return { partes, analise: analisarPartes(familia, partes), categorias: new Set(partes.map((p) => p.categoria)) };
}

/** Partes e análise do móvel aberto, recalculadas só quando a família ou a resolução mudam. */
export function usePartes(): PartesDoMovel {
  const familia = useFamilia((s) => s.historico.atual);
  const res = useResolucao();
  return useMemo(() => calcularPartes(familia, res.corpos ?? [], res.pecas), [familia, res]);
}

/** Índices (nas listas resolvidas) dos corpos e das peças de uma parte: o 3D realça por índice. */
export function indicesDaParte(
  parte: ParteMovel | undefined,
  corpos: readonly { id: string }[],
  pecas: readonly { id: string }[],
): { corpos: number[]; pecas: number[] } {
  if (parte === undefined) return { corpos: [], pecas: [] };
  const idsCorpo = new Set(parte.itens.filter((i) => i.tipo === 'corpo').map((i) => i.id));
  const idsPeca = new Set(parte.itens.filter((i) => i.tipo === 'peca').map((i) => i.id));
  return {
    corpos: corpos.flatMap((c, i) => (idsCorpo.has(c.id) ? [i] : [])),
    pecas: pecas.flatMap((p, i) => (idsPeca.has(p.id) ? [i] : [])),
  };
}

/** Nome mostrado da parte: o do item quando separado; senão o da categoria (do dicionário). */
export function nomeDaParte(parte: ParteMovel, t: (k: keyof Dict, a?: Record<string, string | number>) => string): string {
  return parte.separada ? parte.nome : t(`par_cat_${parte.categoria}` as keyof Dict);
}

/** Partes que uma aba mostra (na ordem das categorias da aba). */
export function partesDaAba(partes: readonly ParteMovel[], aba: AbaParte): ParteMovel[] {
  const cats = CATEGORIAS_DA_ABA[aba];
  return [...partes.filter((p) => cats.includes(p.categoria))].sort((a, b) => cats.indexOf(a.categoria) - cats.indexOf(b.categoria));
}

/** Aba que mostra a parte neste tipo de móvel (ou `null`). */
export function abaDaParte(criadorTipo: string | undefined, parte: ParteMovel): AbaParte | null {
  return abaDaCategoria(criadorTipo, parte.categoria);
}
