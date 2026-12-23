/**
 * Fiscal arquitetônico automático para o loop de chat da IA (E4):
 * normaliza o relatório de `projeto.criticar`, detecta quando o modelo aplicou alterações reais,
 * e monta o retorno objetivo para a IA corrigir achados graves/importantes em até 2 rodadas.
 */

import type { ChatCriticFinding, ChatCriticFloorSummary, ChatCriticReport, ChatCriticSeverity } from '../chat.ts';
import { isRecord } from './util.ts';
import type { WireMessage } from './wire.ts';

/** Teto máximo de rodadas de autocorreção após uma resposta aplicada pela IA. */
export const MAX_CRITICO_ROUNDS = 2;

const MAX_ACHADOS_FISCAL = 12;

function numOu(valor: unknown, padrao = 0): number {
  return typeof valor === 'number' && Number.isFinite(valor) ? valor : padrao;
}

function textoOu(valor: unknown, padrao = ''): string {
  return typeof valor === 'string' ? valor : padrao;
}

function nivelDe(valor: unknown): ChatCriticSeverity {
  return valor === 'grave' || valor === 'importante' || valor === 'observacao' ? valor : 'observacao';
}

function textoLista(valor: unknown): string[] {
  return Array.isArray(valor) ? valor.filter((item): item is string => typeof item === 'string') : [];
}

/** Normaliza a saída bruta de `projeto.criticar` (ou retorna `null` se inválida). */
export function normalizarRelatorioCritico(bruto: unknown, rodada?: number): ChatCriticReport | null {
  if (!isRecord(bruto) || typeof bruto.notaGeral !== 'number' || !Number.isFinite(bruto.notaGeral)) {
    return null;
  }
  const porPavimento: ChatCriticFloorSummary[] = Array.isArray(bruto.porPavimento)
    ? bruto.porPavimento
        .filter(isRecord)
        .map((pav) => ({
          pavimentoId: textoOu(pav.pavimentoId),
          nome: textoOu(pav.nome, textoOu(pav.pavimentoId)),
          nota: numOu(pav.nota, 10),
          grave: numOu(pav.grave, 0),
          importante: numOu(pav.importante, 0),
          observacao: numOu(pav.observacao, 0),
        }))
    : [];

  const achados: ChatCriticFinding[] = Array.isArray(bruto.achados)
    ? bruto.achados
        .filter(isRecord)
        .map((a) => ({
          regraId: textoOu(a.regraId),
          familia: textoOu(a.familia),
          nivel: nivelDe(a.nivel),
          pavimentoId: textoOu(a.pavimentoId),
          pavimentoNome: textoOu(a.pavimentoNome),
          titulo: textoOu(a.titulo, textoOu(a.regraId)),
          mensagem: textoOu(a.mensagem),
          sugestao: textoOu(a.sugestao),
          elementoIds: textoLista(a.elementoIds),
        }))
    : [];

  return {
    notaGeral: bruto.notaGeral,
    grave: numOu(bruto.grave, achados.filter((a) => a.nivel === 'grave').length),
    importante: numOu(bruto.importante, achados.filter((a) => a.nivel === 'importante').length),
    observacao: numOu(bruto.observacao, achados.filter((a) => a.nivel === 'observacao').length),
    porPavimento,
    achados,
    ...(rodada !== undefined ? { rodada } : {}),
  };
}

/** Indica se existem achados graves ou importantes que justificam acionar a correção pela IA. */
export function temAchadosAcionaveis(rel: ChatCriticReport): boolean {
  return rel.grave > 0 || rel.importante > 0;
}

/**
 * A gravação foi uma casa ou sobrado inteiro saído do gerador? Aí os avisos não são trabalho para o modelo (refazer
 * à mão estraga a planta e gasta rodadas); só um achado grave pede correção.
 */
export function saidaDoGerador(saida: unknown): boolean {
  const res = isRecord(saida) && isRecord(saida.result) ? saida.result : null;
  return res?.id === 'casa.criar' || res?.id === 'sobrado.criar';
}

/** Confirma se uma chamada de ferramenta realmente gravou mutações no projeto (sem descarte/ensaio). */
export function aplicacaoEfetiva(nomeFerramenta: string, saida: unknown): boolean {
  if (nomeFerramenta !== 'hestia_action' && nomeFerramenta !== 'hestia_undo') return false;
  if (!isRecord(saida)) return false;
  const res = isRecord(saida.result) ? saida.result : saida;
  if (nomeFerramenta === 'hestia_action') {
    return res.applied === true && res.discarded !== true && res.ok !== false;
  }
  return res.undone === true;
}

/**
 * Monta a mensagem do fiscal devolvida à IA quando há problemas graves ou importantes.
 * Redação internacionalizada por princípios funcionais e espaciais, sem citar normas locais.
 */
export function mensagemDoFiscal(rel: ChatCriticReport, rodada: number, maxRodadas: number = MAX_CRITICO_ROUNDS): string {
  const prioritarios = rel.achados.filter((a) => a.nivel === 'grave' || a.nivel === 'importante');
  // Achados construtivos graves primeiro (estrutura/apoio), depois os demais graves e importantes, preservando a ordem.
  const peso = (a: ChatCriticFinding): number =>
    a.familia === 'construtivo' && a.nivel === 'grave' ? 0 : a.nivel === 'grave' ? 1 : 2;
  const selecionados = [...(prioritarios.length > 0 ? prioritarios : rel.achados)]
    .sort((a, b) => peso(a) - peso(b))
    .slice(0, MAX_ACHADOS_FISCAL);
  const cabecalho =
    `Revisão arquitetônica automática (rodada ${rodada}/${maxRodadas}) — nota ${rel.notaGeral}/10 ` +
    `(${rel.grave} grave(s), ${rel.importante} importante(s), ${rel.observacao} observação(ões)).`;
  const multiPav =
    rel.porPavimento.length > 1
      ? `\nPavimentos: ${rel.porPavimento.map((pv) => `${pv.nome}: ${pv.nota}/10 (G:${pv.grave} I:${pv.importante})`).join(' | ')}.`
      : '';
  const linhas = selecionados.map((a, idx) => {
    const pav = a.pavimentoNome ? `[${a.pavimentoNome}] ` : '';
    const ids = a.elementoIds.length > 0 ? ` (elementos: ${a.elementoIds.join(', ')})` : '';
    const sug = a.sugestao ? ` Sugestão: ${a.sugestao}` : '';
    return `${idx + 1}. (${a.nivel.toUpperCase()}) ${pav}${a.titulo}: ${a.mensagem}${ids}.${sug}`;
  });
  return (
    `${cabecalho}${multiPav}\n` +
    `Corrija os problemas viáveis agora em paralelo usando hestia_action com apply:true ` +
    `(ou hestia_query elemento.ler/elementos.listar se precisar de ids). Ao terminar, resuma brevemente o que corrigiu:\n` +
    linhas.join('\n')
  );
}

export type DecisaoFiscal =
  | { readonly acao: 'done' }
  | { readonly acao: 'parado' }
  | { readonly acao: 'corrigir'; readonly rodadaCritico: number; readonly extraMessages: readonly WireMessage[] };

/** Executa a checagem pós-aplicação e decide se encerra ou inicia uma rodada de correção (até `MAX_CRITICO_ROUNDS`). */
export async function avaliarPosRespostaFiscal(opts: {
  readonly criticar?: () => Promise<ChatCriticReport | null>;
  readonly aplicouDesdeCritico: boolean;
  readonly rodadaCritico: number;
  readonly stopped: () => boolean;
  readonly emitCritic: (report: ChatCriticReport) => void;
  readonly assistantText: string;
  /** Só achados graves pedem correção (casa saída do gerador). */
  readonly somenteGraves?: boolean;
}): Promise<DecisaoFiscal> {
  if (!opts.aplicouDesdeCritico || !opts.criticar) return { acao: 'done' };
  const rel = await opts.criticar().catch(() => null);
  if (opts.stopped()) return { acao: 'parado' };
  if (!rel) return { acao: 'done' };
  opts.emitCritic({ ...rel, rodada: opts.rodadaCritico });
  const acionavel = opts.somenteGraves ? rel.grave > 0 : temAchadosAcionaveis(rel);
  if (acionavel && opts.rodadaCritico < MAX_CRITICO_ROUNDS) {
    const proxima = opts.rodadaCritico + 1;
    return {
      acao: 'corrigir',
      rodadaCritico: proxima,
      extraMessages: [
        { role: 'assistant', content: opts.assistantText || 'Alterações aplicadas.' },
        {
          role: 'user',
          content: mensagemDoFiscal(
            opts.somenteGraves ? { ...rel, achados: rel.achados.filter((a) => a.nivel === 'grave') } : rel,
            proxima,
            MAX_CRITICO_ROUNDS,
          ),
        },
      ],
    };
  }
  return { acao: 'done' };
}
