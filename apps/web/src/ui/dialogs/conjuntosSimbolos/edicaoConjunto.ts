import {
  CONJUNTO_PADRAO_ID, LIMITES_CONJUNTO_SIMBOLOS, type AncoraDesenhoSimbolo, type ConjuntoSimbolos, type DesenhoSimbolo, type Project,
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

/**
 * Cópia profunda de um conjunto do escritório ou do padrão do programa, com id/novo nome. O virtual do programa traz os
 * desenhos (inclusive variantes, âncoras e preenchimentos) para edição, sem compartilhar objetos com o original.
 */
export function copiarConjunto(c: ConjuntoSimbolos, id: string, nome: string): ConjuntoSimbolos {
  return {
    id,
    nome: nome.trim() === '' ? id : nome.trim().slice(0, LIMITES_CONJUNTO_SIMBOLOS.nome),
    origem: 'escritorio',
    ...(c.fallbackId ? { fallbackId: c.fallbackId } : {}),
    escala: c.escala === 'papel' ? 'papel' : 'modelo',
    desenhos: JSON.parse(JSON.stringify(c.desenhos ?? {})) as Record<string, DesenhoSimbolo>,
    ...(c.regrasVariantes && c.regrasVariantes.length > 0
      ? { regrasVariantes: JSON.parse(JSON.stringify(c.regrasVariantes)) as ConjuntoSimbolos['regrasVariantes'] }
      : {}),
  };
}

const ORDEM_VARIANTES_DESENHO = ['baixa', 'media', 'alta'] as const;

/** Chaves de desenho de uma família no conjunto: a base (`familiaId`) e as variantes (`familiaId#variante`). */
export function chavesDeDesenhoDaFamilia(c: Pick<ConjuntoSimbolos, 'desenhos'>, familiaId: string): string[] {
  const desenhos = c.desenhos ?? {};
  const prefixo = `${familiaId}#`;
  const variantes = Object.keys(desenhos)
    .filter((chave) => chave.startsWith(prefixo))
    .sort((a, b) => {
      const va = a.slice(prefixo.length);
      const vb = b.slice(prefixo.length);
      const ia = ORDEM_VARIANTES_DESENHO.indexOf(va as (typeof ORDEM_VARIANTES_DESENHO)[number]);
      const ib = ORDEM_VARIANTES_DESENHO.indexOf(vb as (typeof ORDEM_VARIANTES_DESENHO)[number]);
      if (ia !== -1 || ib !== -1) return (ia === -1 ? ORDEM_VARIANTES_DESENHO.length : ia) - (ib === -1 ? ORDEM_VARIANTES_DESENHO.length : ib);
      return va.localeCompare(vb);
    });
  return desenhos[familiaId] !== undefined ? [familiaId, ...variantes] : variantes;
}

/** Variante de uma chave de desenho (`familiaId#variante`), ou ausente na chave base. */
export function varianteDaChave(chave: string): string | undefined {
  const i = chave.indexOf('#');
  return i < 0 ? undefined : chave.slice(i + 1);
}

/** Troca (ou remove, com `undefined`) a âncora do desenho, preservando os demais campos. */
export function comAncoraDoDesenho(d: DesenhoSimbolo, ancora: AncoraDesenhoSimbolo | undefined): DesenhoSimbolo {
  if (ancora === undefined) {
    const copia = { ...d };
    delete copia.ancora;
    return copia;
  }
  return { ...d, ancora };
}

/** Primitivo de preenchimento com o ponto `indice` movido para `ponto`; fora da faixa devolve o mesmo primitivo. */
export function comPontoDoPreenchimento(
  primitivo: Extract<DesenhoSimbolo['primitivos'][number], { tipo: 'preenchimento' }>,
  indice: number,
  ponto: [number, number],
): DesenhoSimbolo['primitivos'][number] {
  if (!Number.isInteger(indice) || indice < 0 || indice >= primitivo.pontos.length) return primitivo;
  const pontos = primitivo.pontos.map((p, i): [number, number] => (i === indice ? [ponto[0], ponto[1]] : [p[0], p[1]]));
  return { ...primitivo, pontos };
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
