import type { PecaResolvida } from '@hestia/engine';
import {
  alinharCaixas,
  deslocarOrigem,
  distribuirCaixas,
  editarAninhado,
  type CaixaMm,
  type Deslocamento,
  type ModoAlinhar,
  type ModoDistribuir,
  type ReferenciaAlinhar,
} from '@hestia/model';
import { caixaMmDoAninhado } from './aninhadoCaixa.ts';
import { executarPeca } from './familiaPecaAviso.ts';
import { resolucaoCorrente } from './familiaStore.ts';

/*
 * Alinhar e distribuir módulos aninhados selecionados (D2b). O plano é calculado a partir das caixas em mm (peças
 * resolvidas) e a gravação é UM passo de desfazer. Sem deslocamento não grava e não cria passo.
 */

export type PlanoDeslocamento = Record<string, [number, number, number]>;

const MSG_DOIS = 'selecione dois ou mais módulos';
const MSG_TRES = 'selecione três ou mais módulos';

const motivoDe = (erro: unknown): string => (erro instanceof Error ? erro.message : 'operação recusada');

/** Arredonda a 1 µm (0,001 mm) e tira o -0: ruído de ponto flutuante não vira passo de desfazer. */
const mmLimpo = (v: number): number => Math.round(v * 1000) / 1000 || 0;

/** Caixas em mm dos ids, na ordem dada; um id sem peças resolvidas recusa o plano inteiro. */
function caixasDos(pecas: readonly PecaResolvida[], ids: readonly string[]): CaixaMm[] | string {
  const caixas: CaixaMm[] = [];
  for (const id of ids) {
    const caixa = caixaMmDoAninhado(pecas, id);
    if (caixa === null) return `módulo "${id}" não tem peças resolvidas`;
    caixas.push(caixa);
  }
  return caixas;
}

function planoDe(deslocamentos: Record<string, Deslocamento>): PlanoDeslocamento {
  const plano: PlanoDeslocamento = {};
  for (const [id, d] of Object.entries(deslocamentos)) plano[id] = [mmLimpo(d[0]), mmLimpo(d[1]), mmLimpo(d[2])];
  return plano;
}

/**
 * Deslocamento por id para alinhar os módulos a um alvo. `referencia` (padrão `conjunto`) escolhe a união de todas as
 * caixas, ou só a primeira/última da lista de ids (ordem de seleção). Devolve o plano ou o motivo da recusa.
 */
export function planoDeAlinhamento(
  pecas: readonly PecaResolvida[],
  ids: readonly string[],
  modo: ModoAlinhar,
  referencia?: ReferenciaAlinhar,
): PlanoDeslocamento | string {
  if (ids.length < 2) return MSG_DOIS;
  const caixas = caixasDos(pecas, ids);
  if (typeof caixas === 'string') return caixas;
  try {
    return planoDe(alinharCaixas(caixas, modo, referencia));
  } catch (erro) {
    return motivoDe(erro);
  }
}

/**
 * Deslocamento por id para distribuir os módulos no eixo. `espacos_iguais` exige três ou mais; `gap_fixo` (com `gap` em
 * mm) exige dois ou mais. Devolve o plano ou o motivo da recusa.
 */
export function planoDeDistribuicao(
  pecas: readonly PecaResolvida[],
  ids: readonly string[],
  eixo: 'x' | 'y' | 'z',
  modo: ModoDistribuir,
  gap?: number,
): PlanoDeslocamento | string {
  const minimo = modo === 'espacos_iguais' ? 3 : 2;
  if (ids.length < minimo) return modo === 'espacos_iguais' ? MSG_TRES : MSG_DOIS;
  const caixas = caixasDos(pecas, ids);
  if (typeof caixas === 'string') return caixas;
  try {
    return planoDe(distribuirCaixas(caixas, eixo, modo, gap));
  } catch (erro) {
    return motivoDe(erro);
  }
}

/** Grava o plano como UM passo de desfazer. Qualquer recusa de `editarAninhado` aborta a receita inteira. */
function gravar(rotulo: string, plano: PlanoDeslocamento | string): string | null {
  if (typeof plano === 'string') return plano;
  const movidos = Object.entries(plano).filter(([, d]) => d.some((v) => v !== 0));
  if (movidos.length === 0) return null;
  return executarPeca(rotulo, (f) => {
    for (const [id, delta] of movidos) {
      const alvo = Array.isArray(f.aninhados) ? f.aninhados.find((a) => a.id === id) : undefined;
      if (alvo === undefined) return `módulo aninhado “${id}” não existe`;
      try {
        const motivo = editarAninhado(f, id, { origem: deslocarOrigem(alvo.origem, delta) });
        if (motivo !== null) return motivo;
      } catch (erro) {
        return motivoDe(erro);
      }
    }
    return null;
  });
}

/** Alinha os módulos selecionados (ids na ordem de seleção). Devolve o motivo da recusa ou null. */
export function alinharAninhadosSelecionados(
  ids: readonly string[],
  modo: ModoAlinhar,
  referencia?: ReferenciaAlinhar,
): string | null {
  return gravar('Alinhar módulos', planoDeAlinhamento(resolucaoCorrente().pecas, ids, modo, referencia));
}

/** Distribui os módulos selecionados no eixo. Devolve o motivo da recusa ou null. */
export function distribuirAninhadosSelecionados(
  ids: readonly string[],
  eixo: 'x' | 'y' | 'z',
  modo: ModoDistribuir,
  gap?: number,
): string | null {
  return gravar('Distribuir módulos', planoDeDistribuicao(resolucaoCorrente().pecas, ids, eixo, modo, gap));
}
