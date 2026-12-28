/**
 * Utilitários de stream SSE com timeout de inatividade e fallback JSON não-streaming para o chat do bridge.
 */

import { CHAT_LIMITS } from '../../../packages/action-api/src/chat.ts';
import type { FerramentaAcumulada, RodadaTurno, SessaoTurno } from './chatTurn.ts';
import { linhasSse, type WireToolCall } from './chatWire.ts';

export const CHAT_DEFAULT_REQUEST_TIMEOUT_MS = 90_000;

export class SseTimeoutError extends Error {
  constructor() {
    super('tempo limite de inatividade no stream SSE');
    this.name = 'SseTimeoutError';
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/**
 * Envolve `linhasSse` com um temporizador de inatividade por chunk/linha: se o provedor parar de enviar dados
 * por mais de `idleMs`, aciona `onTimeout` e interrompe a leitura para o painel nunca ficar preso em "…".
 */
export async function* linhasSseComTimeout(
  body: ReadableStream<Uint8Array>,
  idleMs: number,
  onTimeout: () => void,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const reader = body.getReader();
  const limitada = new ReadableStream<Uint8Array>({
    async pull(controller) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let onAbort: (() => void) | undefined;
      try {
        const passo = await Promise.race([
          reader.read(),
          new Promise<never>((_resolve, reject) => {
            timer = setTimeout(() => {
              onTimeout();
              void reader.cancel().catch(() => undefined);
              reject(new SseTimeoutError());
            }, idleMs);
            if (signal) {
              onAbort = () => {
                void reader.cancel().catch(() => undefined);
                reject(new DOMException('Aborted', 'AbortError'));
              };
              if (signal.aborted) onAbort();
              else signal.addEventListener('abort', onAbort, { once: true });
            }
          }),
        ]);
        if (passo.done) controller.close();
        else controller.enqueue(passo.value);
      } catch (err) {
        void reader.cancel().catch(() => undefined);
        throw err;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
        if (signal && onAbort) signal.removeEventListener('abort', onAbort);
      }
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  try {
    yield* linhasSse(limitada);
  } finally {
    void reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

/**
 * Trata resposta HTTP 200 cujo `Content-Type` é `application/json` (provedores que devolvem erro 200 JSON ou
 * resposta não-SSE quando solicitados com `stream: true`).
 */
export async function consumirRespostaJson(
  resposta: Response,
  sessao: SessaoTurno,
  paralelo: boolean,
): Promise<RodadaTurno> {
  let textoBruto = '';
  try {
    textoBruto = await resposta.text();
  } catch (erro) {
    if (sessao.controller.signal.aborted) return { tipo: 'parado' };
    return { tipo: 'erro', mensagem: erro instanceof Error ? erro.message : String(erro) };
  }
  let json: unknown;
  try {
    json = JSON.parse(textoBruto);
  } catch {
    return { tipo: 'erro', mensagem: 'resposta JSON inválida do provedor' };
  }
  if (!isRecord(json)) return { tipo: 'erro', mensagem: 'resposta JSON inesperada do provedor' };
  if (isRecord(json.error) && typeof json.error.message === 'string') {
    return { tipo: 'erro', mensagem: json.error.message };
  }
  const escolhas = json.choices;
  const primeira = Array.isArray(escolhas) ? escolhas[0] : undefined;
  const msg = isRecord(primeira) && isRecord(primeira.message) ? primeira.message : undefined;
  if (!msg) return { tipo: 'erro', mensagem: 'o provedor respondeu JSON sem choices[0].message' };
  let texto = '';
  if (typeof msg.content === 'string' && msg.content) {
    const restante = CHAT_LIMITS.maxReplyChars - sessao.total.chars;
    if (restante > 0) {
      texto = msg.content.slice(0, restante);
      sessao.total.chars += texto.length;
      const sep = sessao.total.emitiuTexto ? '\n\n' : '';
      sessao.total.emitiuTexto = true;
      sessao.emit({ type: 'delta', threadId: sessao.threadId, text: sep + texto });
    }
  }
  const rawCalls = Array.isArray(msg.tool_calls) ? msg.tool_calls : [];
  const chamadas: FerramentaAcumulada[] = [];
  for (const c of rawCalls) {
    if (!isRecord(c) || !isRecord(c.function)) continue;
    const wc = c as unknown as WireToolCall;
    const nome = typeof wc.function.name === 'string' ? wc.function.name : 'desconhecida';
    const argumentos = typeof wc.function.arguments === 'string' ? wc.function.arguments : '';
    const id = typeof wc.id === 'string' && wc.id ? wc.id : `call_${chamadas.length}`;
    sessao.total.chars += id.length + nome.length + argumentos.length;
    chamadas.push({ id, nome, argumentos });
  }
  const u = isRecord(json.usage) ? json.usage : undefined;
  const usage = u
    ? {
        ...(typeof u.prompt_tokens === 'number' ? { prompt_tokens: u.prompt_tokens } : {}),
        ...(typeof u.completion_tokens === 'number' ? { completion_tokens: u.completion_tokens } : {}),
        ...(typeof u.cost === 'number' ? { cost: u.cost } : {}),
      }
    : undefined;
  return { tipo: 'ok', texto, chamadas, paralelo, ...(usage ? { usage } : {}) };
}
