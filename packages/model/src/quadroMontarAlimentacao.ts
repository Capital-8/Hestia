import type { PontoLigacaoQuadro } from './quadroLigacoes.ts';
import type { LigacaoInternaQuadro } from './quadroTipos.ts';

/*
 * Quais pontos têm caminho até a chegada do medidor. Um fio sozinho não basta: dois bornes unidos entre si, sem nada
 * vindo de montante, continuam sem alimentação.
 */

const FASE_DA_CHEGADA = new Map([['faseS', 2], ['faseT', 3]]);
const SAIDA = /^borne_saida_(.+?)(_p\d+)?$/;

/** Borne de entrada do mesmo polo de uma saída de proteção: dentro da peça a corrente passa de um ao outro. */
function entradaDoPolo(saida: string): string | null {
  if (saida.startsWith('borne_neutro_saida_')) return `borne_neutro_${saida.slice('borne_neutro_saida_'.length)}`;
  const m = SAIDA.exec(saida);
  return m ? `borne_entrada_${m[1]}${m[2] ?? ''}` : null;
}

const normalizar = (id: string): string => (id.startsWith('bar_') ? `bus_${id.slice(4)}` : id);

export function pontosAlimentados(
  pontos: readonly PontoLigacaoQuadro[],
  fases: number,
  ligacoes: readonly Pick<LigacaoInternaQuadro, 'origem' | 'destino'>[],
  /** Peças por dentro das quais a corrente não passa (para saber se algo chega contornando um diferencial). */
  abertas: ReadonlySet<string> = new Set(),
): Set<string> {
  const porId = new Map(pontos.map((x) => [x.id, x]));
  const vizinhos = new Map<string, string[]>();
  const unir = (a: string, b: string): void => {
    for (const [de, para] of [[a, b], [b, a]] as const) {
      const lista = vizinhos.get(de);
      if (lista) lista.push(para);
      else vizinhos.set(de, [para]);
    }
  };
  for (const l of ligacoes) unir(normalizar(l.origem), normalizar(l.destino));
  const primeiroDaBarra = new Map<string, string>();
  for (const pt of pontos) {
    // A barra é uma peça só: a entrada e todos os parafusos se comunicam.
    if (pt.barramentoId !== undefined) {
      const primeiro = primeiroDaBarra.get(pt.barramentoId);
      if (primeiro === undefined) primeiroDaBarra.set(pt.barramentoId, pt.id);
      else unir(primeiro, pt.id);
    }
    if (pt.categoria === 'modulo_saida' && !abertas.has(pt.moduloId ?? '')) {
      const entrada = entradaDoPolo(pt.id);
      if (entrada !== null && porId.has(entrada)) unir(entrada, pt.id);
    }
  }
  const fila = pontos.filter((x) => x.categoria === 'entrada_geral' && (x.papel !== 'fase' || (FASE_DA_CHEGADA.get(x.funcao ?? '') ?? 1) <= fases)).map((x) => x.id);
  const vistos = new Set(fila);
  for (let i = 0; i < fila.length; i += 1) {
    for (const para of vizinhos.get(fila[i]!) ?? []) {
      if (vistos.has(para)) continue;
      vistos.add(para);
      fila.push(para);
    }
  }
  return vistos;
}
