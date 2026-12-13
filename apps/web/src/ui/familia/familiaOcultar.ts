import type { Familia } from '@hestia/model';

/*
 * Ocultar peças no editor de famílias: a MESMA ideia do Hide in View do projeto (HH oculta a seleção, HR reexibe tudo),
 * mas só de visualização. Nada é gravado na família: a lista de peças, o histórico e o plano de corte não mudam. Funções
 * puras; o estado fica em `familiaStore` e o navegador só desenha o resultado.
 */

export interface SelecaoDePecas {
  /** Peça principal (a última clicada). */
  sel: string | null;
  /** Seleção múltipla (Shift/Ctrl). */
  pecasSel: readonly string[];
}

/** Peças selecionadas, sem repetição: a seleção múltipla mais a principal. */
export function idsSelecionados(s: SelecaoDePecas): string[] {
  const out = new Set(s.pecasSel);
  if (s.sel !== null) out.add(s.sel);
  return [...out];
}

/** Acrescenta ids à lista de ocultas (sem repetir), preservando a ordem da lista atual. */
export function ocultarNaLista(ocultas: readonly string[], ids: readonly string[]): string[] {
  const vistos = new Set(ocultas);
  const out = [...ocultas];
  for (const id of ids) if (!vistos.has(id)) { vistos.add(id); out.push(id); }
  return out;
}

/** Tira ids da lista de ocultas (HR de um conjunto). */
export function mostrarNaLista(ocultas: readonly string[], ids: readonly string[]): string[] {
  const remover = new Set(ids);
  return ocultas.filter((id) => !remover.has(id));
}

/** Ids de todas as peças que NÃO estão em `manter` (Ocultar outras/isolar). */
export function outrasPecas(todas: readonly string[], manter: readonly string[]): string[] {
  const visiveis = new Set(manter);
  return todas.filter((id) => !visiveis.has(id));
}

/** Mantém na lista só as peças que ainda existem na família (como a seleção é podada ao editar). */
export function ocultasValidas(familia: Familia, ocultas: readonly string[]): string[] {
  if (ocultas.length === 0) return [];
  const existentes = new Set(familia.pecas.map((p) => p.id));
  const validas = ocultas.filter((id) => existentes.has(id));
  return validas.length === ocultas.length ? [...ocultas] : validas;
}

/** Filtra uma lista de peças resolvidas/desenháveis pelas ocultas. */
export function semOcultas<T extends { id: string }>(pecas: readonly T[], ocultas: readonly string[]): T[] {
  if (ocultas.length === 0) return [...pecas];
  const escondidas = new Set(ocultas);
  return pecas.filter((p) => !escondidas.has(p.id));
}

/** Ações das sequências de visibilidade (as mesmas teclas do projeto). */
export type AcaoOcultar = 'ocultar' | 'mostrar';

/** HH oculta a seleção; HR reexibe tudo. */
export const SEQUENCIAS_OCULTAR: Readonly<Record<string, AcaoOcultar>> = { HH: 'ocultar', HR: 'mostrar' };

export type ResultadoSequenciaOcultar =
  | { tipo: 'acao'; acao: AcaoOcultar }
  | { tipo: 'pendente'; buffer: string }
  | null;

/**
 * Resolve a sequência de ocultar a partir do buffer anterior e da tecla. Devolve `pendente` quando a tecla pode começar
 * (ou continuar) uma sequência, `acao` quando completou HH/HR e `null` quando não pertence a nenhuma delas.
 */
export function resolverSequenciaOcultar(buffer: string, tecla: string): ResultadoSequenciaOcultar {
  if (!/^[a-z]$/i.test(tecla)) return null;
  const tentativa = (buffer + tecla).toUpperCase();
  const acao = SEQUENCIAS_OCULTAR[tentativa];
  if (acao !== undefined) return { tipo: 'acao', acao };
  if (Object.keys(SEQUENCIAS_OCULTAR).some((seq) => seq.startsWith(tentativa))) return { tipo: 'pendente', buffer: tentativa };
  return null;
}
