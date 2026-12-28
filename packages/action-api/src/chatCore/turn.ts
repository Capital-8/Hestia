/** Uma rodada do loop de ferramentas do chat: lê linhas SSE, acumula `tool_calls` e executa cada chamada. */

import { CHAT_LIMITS, type ChatEvent, type ChatVisualCapture } from '../chat.ts';
import { ActionError } from '../types.ts';
import { CHAT_TOOL_RESULT_MAX, type ChatToolExecutor } from './tools.ts';
import { propostaDeFluxograma, resumoDaPropostaParaModelo } from './fluxograma.ts';
import { randomHex } from './util.ts';
import { lerEventoSse, linhasSse, type RawToolCallDelta } from './wire.ts';

const MAX_TOOL_DETAIL = 160;

export interface FerramentaAcumulada {
  readonly id: string;
  readonly nome: string;
  readonly argumentos: string;
}

export interface SessaoTurno {
  readonly threadId: string;
  readonly controller: AbortController;
  readonly emit: (event: ChatEvent) => void;
  readonly total: { chars: number; emitiuTexto?: boolean };
  readonly aoCapturarVisual?: (captures: readonly ChatVisualCapture[]) => void;
}

export interface UsoTokensTurno {
  readonly prompt_tokens?: number;
  readonly completion_tokens?: number;
  readonly cost?: number;
}

export type RodadaTurno =
  | {
      readonly tipo: 'ok';
      readonly texto: string;
      readonly chamadas: readonly FerramentaAcumulada[];
      readonly paralelo: boolean;
      readonly usage?: UsoTokensTurno;
    }
  | { readonly tipo: 'parado' }
  | { readonly tipo: 'erro'; readonly mensagem: string };

function limitarTexto(texto: string, max: number): string {
  return texto.length > max ? `${texto.slice(0, max - 1)}…` : texto;
}

function serializar(valor: unknown): string {
  if (valor === undefined) return 'null';
  try {
    return JSON.stringify(valor) ?? 'null';
  } catch {
    return JSON.stringify({ error: 'resultado da ferramenta não é serializável' });
  }
}

function detalheDe(valor: unknown): string | undefined {
  if (typeof valor === 'object' && valor !== null && !Array.isArray(valor)) {
    const detalhe = (valor as Record<string, unknown>).detail;
    if (typeof detalhe === 'string') return limitarTexto(detalhe, MAX_TOOL_DETAIL);
  }
  return undefined;
}

function acumular(
  mapa: Map<number, FerramentaAcumulada>,
  ordem: number[],
  delta: RawToolCallDelta,
): void {
  const atual = mapa.get(delta.index) ?? { id: '', nome: '', argumentos: '' };
  if (!mapa.has(delta.index)) ordem.push(delta.index);
  mapa.set(delta.index, {
    id: atual.id + (delta.id ?? ''),
    nome: atual.nome + (delta.name ?? ''),
    argumentos: atual.argumentos + (delta.arguments ?? ''),
  });
}

function argsDaChamada(bruto: string): unknown {
  const texto = bruto.trim();
  if (!texto) return {};
  try {
    return JSON.parse(texto);
  } catch {
    throw new ActionError('invalid_params', 'os argumentos da ferramenta não são JSON válido');
  }
}

/** Consome linhas SSE já decodificadas (usado tanto pelo stream Web/Node quanto pelos eventos Tauri). */
export async function consumirLinhasSse(
  linhas: AsyncIterable<string>,
  sessao: SessaoTurno,
  paralelo: boolean,
): Promise<RodadaTurno> {
  const mapa = new Map<number, FerramentaAcumulada>();
  const ordem: number[] = [];
  let texto = '';
  const encerrarNoTeto = (): RodadaTurno => {
    sessao.emit({ type: 'done', threadId: sessao.threadId });
    sessao.controller.abort();
    return { tipo: 'parado' };
  };
  let abriuTexto = false;
  let usageAcumulado: UsoTokensTurno | undefined;
  try {
    for await (const linha of linhas) {
      if (sessao.controller.signal.aborted) return { tipo: 'parado' };
      if (!linha.startsWith('data:')) continue;
      const dados = linha.slice(5).trim();
      if (!dados) continue;
      if (dados === '[DONE]') break;
      const evento = lerEventoSse(dados);
      if (evento.error !== undefined) return { tipo: 'erro', mensagem: evento.error };
      if (evento.usage) {
        usageAcumulado = {
          ...(usageAcumulado?.prompt_tokens !== undefined ? { prompt_tokens: usageAcumulado.prompt_tokens } : {}),
          ...(usageAcumulado?.completion_tokens !== undefined ? { completion_tokens: usageAcumulado.completion_tokens } : {}),
          ...(usageAcumulado?.cost !== undefined ? { cost: usageAcumulado.cost } : {}),
          ...(evento.usage.prompt_tokens !== undefined ? { prompt_tokens: evento.usage.prompt_tokens } : {}),
          ...(evento.usage.completion_tokens !== undefined ? { completion_tokens: evento.usage.completion_tokens } : {}),
          ...(evento.usage.cost !== undefined ? { cost: evento.usage.cost } : {}),
        };
      }
      if (evento.text !== undefined) {
        const restante = CHAT_LIMITS.maxReplyChars - sessao.total.chars;
        if (restante <= 0) return encerrarNoTeto();
        const pedaco = evento.text.slice(0, restante);
        sessao.total.chars += pedaco.length;
        texto += pedaco;
        const separador = !abriuTexto && sessao.total.emitiuTexto ? '\n\n' : '';
        abriuTexto = true;
        sessao.total.emitiuTexto = true;
        sessao.emit({ type: 'delta', threadId: sessao.threadId, text: separador + pedaco });
        if (sessao.total.chars >= CHAT_LIMITS.maxReplyChars) return encerrarNoTeto();
      }
      for (const delta of evento.toolCalls ?? []) {
        const custo = (delta.id?.length ?? 0) + (delta.name?.length ?? 0) + (delta.arguments?.length ?? 0);
        sessao.total.chars += custo;
        if (sessao.total.chars >= CHAT_LIMITS.maxReplyChars) return encerrarNoTeto();
        acumular(mapa, ordem, delta);
      }
    }
    const chamadas = ordem
      .map((indice) => mapa.get(indice))
      .filter((item): item is FerramentaAcumulada => item !== undefined)
      .map((item) => ({
        id: item.id || `call_${randomHex(4)}`,
        nome: item.nome || 'desconhecida',
        argumentos: item.argumentos,
      }));
    return { tipo: 'ok', texto, chamadas, paralelo, ...(usageAcumulado ? { usage: usageAcumulado } : {}) };
  } catch (erro) {
    if (sessao.controller.signal.aborted) return { tipo: 'parado' };
    return { tipo: 'erro', mensagem: erro instanceof Error ? erro.message : String(erro) };
  }
}

export function consumirTurno(
  body: ReadableStream<Uint8Array>,
  sessao: SessaoTurno,
  paralelo: boolean,
): Promise<RodadaTurno> {
  return consumirLinhasSse(linhasSse(body), sessao, paralelo);
}

export async function executarFerramenta(
  executor: ChatToolExecutor,
  chamada: FerramentaAcumulada,
  sessao: SessaoTurno,
): Promise<string> {
  sessao.emit({
    type: 'tool',
    threadId: sessao.threadId,
    callId: chamada.id,
    name: chamada.nome,
    status: 'running',
  });
  try {
    const args = argsDaChamada(chamada.argumentos);
    const resultado = await executor(chamada.nome, args);
    const detalhe = detalheDe(resultado);
    const capturas =
      typeof resultado === 'object' && resultado !== null && !Array.isArray(resultado)
        ? ((resultado as Record<string, unknown>).visualCaptures as readonly ChatVisualCapture[] | undefined)
        : undefined;
    const resultadoSemBinario =
      typeof resultado === 'object' && resultado !== null && !Array.isArray(resultado)
        ? { ...(resultado as Record<string, unknown>), visualCaptures: undefined, appliedCommands: undefined }
        : resultado;
    const proposta = propostaDeFluxograma(chamada.nome, args, resultadoSemBinario);
    const conteudo = limitarTexto(serializar(proposta ? resumoDaPropostaParaModelo(proposta) : resultadoSemBinario), CHAT_TOOL_RESULT_MAX);
    sessao.total.chars += conteudo.length;
    sessao.emit({
      type: 'tool',
      threadId: sessao.threadId,
      callId: chamada.id,
      name: chamada.nome,
      status: 'done',
      ...(detalhe === undefined ? {} : { detail: detalhe }),
    });
    if (capturas && capturas.length > 0) {
      sessao.emit({ type: 'visual', threadId: sessao.threadId, captures: capturas });
      sessao.aoCapturarVisual?.(capturas);
    }
    if (proposta) sessao.emit({ type: 'fluxograma', threadId: sessao.threadId, proposta });
    return conteudo;
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    const conteudo = JSON.stringify({
      error: { message: limitarTexto(mensagem, CHAT_TOOL_RESULT_MAX - 64) },
    });
    sessao.total.chars += conteudo.length;
    sessao.emit({
      type: 'tool',
      threadId: sessao.threadId,
      callId: chamada.id,
      name: chamada.nome,
      status: 'error',
      detail: limitarTexto(mensagem, MAX_TOOL_DETAIL),
    });
    return conteudo;
  }
}
