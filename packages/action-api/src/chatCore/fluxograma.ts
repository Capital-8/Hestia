/**
 * Fluxograma proposto no chat: reconhece o resultado de `hestia_action` com `fluxo.propor` (para o painel
 * desenhar a mensagem do Arquiteto) e guarda o pedido de aprovação: `casa.criar`/`sobrado.criar` só passam
 * depois de um fluxograma proposto num turno anterior. Sem dependências de modelo/UI.
 */

import type { JsonValue } from '../types.ts';

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function argsDe(args: unknown): Record<string, unknown> | null {
  if (isRecord(args)) return args;
  if (typeof args !== 'string') return null;
  try {
    const lido: unknown = JSON.parse(args);
    return isRecord(lido) ? lido : null;
  } catch {
    return null;
  }
}

/** Extrai a proposta de fluxograma de um resultado de ferramenta do chat, ou `null` se não for `fluxo.propor`. */
export function propostaDeFluxograma(nome: string, args: unknown, resultado: unknown): JsonValue | null {
  if (nome !== 'hestia_action') return null;
  const chamada = argsDe(args);
  if (!chamada || chamada.id !== 'fluxo.propor') return null;
  if (!isRecord(resultado)) return null;
  const corpo = resultado.result;
  if (!isRecord(corpo)) return null;
  const proposta = corpo.result;
  if (!isRecord(proposta) || !isRecord(proposta.grafo)) return null;
  if (!Array.isArray(proposta.grafo.ambientes) || !Array.isArray(proposta.grafo.ligacoes)) return null;
  if (proposta.tipo !== 'casa' && proposta.tipo !== 'sobrado') return null;
  return proposta as unknown as JsonValue;
}

export interface GuardaFluxograma {
  /** Abre um turno do usuário; devolve `true` quando o turno anterior deixou um fluxograma aguardando aprovação. */
  iniciarTurno(threadId: string): boolean;
  /** Motivo de bloqueio quando `casa.criar`/`sobrado.criar` é chamado antes da aprovação, ou `null`. */
  validar(nome: string, args: unknown, podeConstruir: boolean): string | null;
  /** Marca que um fluxograma foi proposto neste turno (precisa de um novo turno do usuário para construir). */
  registrarProposta(threadId: string): void;
  cancelar(threadId: string): void;
}

export function criarGuardaFluxograma(): GuardaFluxograma {
  const pendente = new Set<string>();
  return {
    iniciarTurno(threadId) {
      const aprovado = pendente.has(threadId);
      pendente.delete(threadId);
      return aprovado;
    },
    validar(nome, args, podeConstruir) {
      if (nome !== 'hestia_action' || podeConstruir) return null;
      const chamada = argsDe(args);
      if (!chamada || typeof chamada.id !== 'string') return null;
      if (chamada.id !== 'casa.criar' && chamada.id !== 'sobrado.criar') return null;
      return 'Antes de construir, chame hestia_action fluxo.propor, mostre o fluxograma ao usuário e aguarde a aprovação (Aprovar e construir).';
    },
    registrarProposta(threadId) {
      pendente.add(threadId);
    },
    cancelar(threadId) {
      pendente.delete(threadId);
    },
  };
}
