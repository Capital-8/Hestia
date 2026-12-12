import {
  CONJUNTO_PADRAO_ID, LIMITES_CONJUNTO_SIMBOLOS, type ConjuntoSimbolos, type DesenhoSimbolo, type Project,
} from '@hestia/model';
import type { VistaSimbolo } from '@hestia/model';

/*
 * Operações puras do painel de conjuntos de símbolos: lista de conjuntos, cópia para duplicar e alternância das vistas.
 * A gravação no projeto (com desfazer) fica na janela; aqui nada toca no projeto.
 */

export function listaComConjunto(lista: readonly ConjuntoSimbolos[], conjunto: ConjuntoSimbolos): ConjuntoSimbolos[] {
  const i = lista.findIndex((c) => c.id === conjunto.id);
  if (i < 0) return lista.length >= LIMITES_CONJUNTO_SIMBOLOS.conjuntos ? [...lista] : [...lista, conjunto];
  return lista.map((c) => (c.id === conjunto.id ? conjunto : c));
}

export function listaSemConjunto(lista: readonly ConjuntoSimbolos[], id: string): ConjuntoSimbolos[] {
  return lista.filter((c) => c.id !== id);
}

/** Id livre para uma cópia: o mesmo id nunca repete; o virtual do programa não entra. */
export function idDeCopia(lista: readonly ConjuntoSimbolos[], base: string): string {
  const usados = new Set(lista.map((c) => c.id));
  const limpo = base.trim() === '' || base === CONJUNTO_PADRAO_ID ? 'conjunto' : base.trim();
  if (!usados.has(limpo)) return limpo;
  let n = 2;
  while (usados.has(`${limpo}_${n}`)) n += 1;
  return `${limpo}_${n}`;
}

/** Cópia profunda de um conjunto do escritório, com id/novo nome; o virtual do programa vira um conjunto vazio. */
export function copiarConjunto(c: ConjuntoSimbolos, id: string, nome: string): ConjuntoSimbolos {
  return {
    id,
    nome: nome.trim() === '' ? id : nome.trim().slice(0, LIMITES_CONJUNTO_SIMBOLOS.nome),
    origem: 'escritorio',
    ...(c.fallbackId ? { fallbackId: c.fallbackId } : {}),
    escala: c.escala === 'papel' ? 'papel' : 'modelo',
    desenhos: JSON.parse(JSON.stringify(c.desenhos ?? {})) as Record<string, DesenhoSimbolo>,
  };
}

/** Liga/desliga uma vista; a última não sai (o desenho precisa de ao menos uma). */
export function alternarVistaDoDesenho(d: DesenhoSimbolo, vista: VistaSimbolo, ligada: boolean): DesenhoSimbolo {
  if (ligada) return d.vistas.includes(vista) ? d : { ...d, vistas: [...d.vistas, vista] };
  if (!d.vistas.includes(vista) || d.vistas.length <= 1) return d;
  return { ...d, vistas: d.vistas.filter((v) => v !== vista) };
}

/** Famílias de componente do projeto, ordenadas por nome, no formato da lista do painel. */
export function familiasDoProjeto(p: Pick<Project, 'componentFamilies'>): Array<{ id: string; nome: string }> {
  return Object.values(p.componentFamilies ?? {})
    .map((f) => ({ id: f.id, nome: f.nome?.trim() || f.id }))
    .sort((a, b) => a.nome.localeCompare(b.nome) || a.id.localeCompare(b.id));
}

/** Nome da cópia: "Nome 2", "Nome 3"... sem repetir os já usados. */
export function nomeDeCopia(nome: string, usados: readonly string[]): string {
  const base = nome.trim() === '' ? 'Conjunto' : nome.trim();
  const ocupados = new Set(usados);
  let n = 2;
  while (ocupados.has(`${base} ${n}`)) n += 1;
  return `${base} ${n}`;
}
