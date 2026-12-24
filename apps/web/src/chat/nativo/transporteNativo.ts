/**
 * Transporte nativo de `ChatTransport` no app desktop (0.2.9 · E1).
 *
 * O loop de tool calling roda em TypeScript (`@hestia/action-api` chatCore), as ações e o Desfazer
 * chamam o registro local em memória (`portasLocais.ts`) e as chamadas HTTP + cofre ficam no Rust (`portaTauri.ts`).
 */

import {
  ActionError,
  CHAT_LIMITS,
  CHAT_SYSTEM_PROMPT,
  CHAT_TOOLS,
  MemoriaDeIds,
  PoliticaDeGravacao,
  ESTADO_CONSTRUCAO_VISUAL_INICIAL,
  aplicacaoEfetiva,
  avaliarConferenciaVisual,
  avaliarPosRespostaFiscal,
  construcaoVisualGrande,
  consumirLinhasSse,
  criarGuardaFluxograma,
  encurtarResultadosAntigos,
  executarFerramenta,
  executeChatTool,
  fitChatHistory,
  montarMensagens,
  propostaDeFluxograma,
  modeloTemVisao,
  randomHex,
  registrarConstrucaoVisual,
  saidaDoGerador,
  type ChatToolContext,
  type ChatToolOutcome,
  type ChatToolPorts,
  type EstadoConstrucaoVisual,
  type RodadaTurno,
  type SessaoTurno,
  type WireBody,
  type WireMessage,
  type WireToolCall,
} from '@hestia/action-api';
import type { ChatTransport } from '../client.ts';
import { normalizarModelos } from '../modelos.ts';
import type { ChatEvent, ChatInfo, ChatSendRequest, ChatUndoResult } from '../types.ts';
import { criarPortaTauriIa, type EventoStreamTauri, type PortaTauriIa } from './portaTauri.ts';
import { criarPortasLocais } from './portasLocais.ts';

export const NATIVO_MAX_TOOL_ROUNDS = 24;

interface StreamCanal {
  readonly linhas: AsyncIterable<string>;
  readonly esperarInicio: Promise<{ readonly tipo: 'ok' } | { readonly tipo: 'http_error'; readonly status: number; readonly message: string } | { readonly tipo: 'error'; readonly message: string }>;
  fechar(): void;
}

function abrirCanalStream(
  porta: PortaTauriIa,
  streamId: string,
  signal: AbortSignal,
): Promise<StreamCanal> {
  const fila: string[] = [];
  let acordarLinha: (() => void) | null = null;
  let encerrado = false;
  let inicioResolvido = false;
  let resolverInicio!: (res: { readonly tipo: 'ok' } | { readonly tipo: 'http_error'; readonly status: number; readonly message: string } | { readonly tipo: 'error'; readonly message: string }) => void;
  const esperarInicio = new Promise<{ readonly tipo: 'ok' } | { readonly tipo: 'http_error'; readonly status: number; readonly message: string } | { readonly tipo: 'error'; readonly message: string }>((r) => {
    resolverInicio = r;
  });

  const empurrar = (ev: EventoStreamTauri): void => {
    if (ev.streamId !== streamId || encerrado) return;
    if (ev.kind === 'line') {
      if (!inicioResolvido) {
        inicioResolvido = true;
        resolverInicio({ tipo: 'ok' });
      }
      fila.push(ev.line);
      acordarLinha?.();
      acordarLinha = null;
      return;
    }
    encerrado = true;
    if (!inicioResolvido) {
      inicioResolvido = true;
      if (ev.kind === 'http_error') resolverInicio({ tipo: 'http_error', status: ev.status, message: ev.message });
      else if (ev.kind === 'error') resolverInicio({ tipo: 'error', message: ev.message });
      else resolverInicio({ tipo: 'ok' });
    }
    acordarLinha?.();
    acordarLinha = null;
  };

  let unlisten: (() => void) | null = null;
  const aoAbortar = (): void => {
    encerrado = true;
    if (!inicioResolvido) {
      inicioResolvido = true;
      resolverInicio({ tipo: 'ok' });
    }
    acordarLinha?.();
    acordarLinha = null;
  };
  signal.addEventListener('abort', aoAbortar, { once: true });

  return porta.ouvirStream(empurrar).then((off) => {
    unlisten = off;
    const fechar = (): void => {
      encerrado = true;
      signal.removeEventListener('abort', aoAbortar);
      unlisten?.();
      unlisten = null;
      acordarLinha?.();
      acordarLinha = null;
    };
    const linhas: AsyncIterable<string> = {
      async *[Symbol.asyncIterator]() {
        try {
          while (!signal.aborted) {
            if (fila.length > 0) {
              const linha = fila.shift();
              if (linha !== undefined) yield linha;
              continue;
            }
            if (encerrado) break;
            await new Promise<void>((r) => {
              acordarLinha = r;
            });
          }
        } finally {
          fechar();
        }
      },
    };
    return { linhas, esperarInicio, fechar };
  });
}

export interface TransporteNativoOpcoes {
  readonly porta?: PortaTauriIa;
  readonly portasLocais?: Omit<ChatToolPorts, 'contexto'>;
  /** "Conferir visualmente ao terminar": ligado por padrão. */
  readonly conferirVisualmente?: boolean;
}

export function criarTransporteNativo(opcoes: TransporteNativoOpcoes = {}): ChatTransport {
  const porta = opcoes.porta ?? criarPortaTauriIa();
  if (!porta) throw new Error('transporte nativo indisponível fora do app desktop');
  const locais = opcoes.portasLocais ?? criarPortasLocais();
  const politica = new PoliticaDeGravacao();
  const memoria = new MemoriaDeIds();
  const ouvintes = new Set<(event: ChatEvent) => void>();
  const ativos = new Map<string, { readonly controller: AbortController; streamId?: string }>();
  const guardaFluxograma = criarGuardaFluxograma();
  let conferirVisualmente = opcoes.conferirVisualmente ?? true;

  const emitir = (event: ChatEvent): void => {
    for (const ouvinte of ouvintes) ouvinte(event);
  };

  const comPolitica = (info: ChatInfo): ChatInfo => ({
    ...info,
    confirmBeforeApply: politica.confirmarAntes,
  });

  async function pedirRodada(
    threadId: string,
    model: string,
    mensagens: readonly WireMessage[],
    paralelo: boolean,
    comImagem: boolean,
    controller: AbortController,
    total: { chars: number; emitiuTexto?: boolean },
    aoStreamId: (sid: string) => void,
  ): Promise<RodadaTurno> {
    const corpo = (comParalelo: boolean): WireBody => ({
      model,
      messages: encurtarResultadosAntigos(mensagens),
      stream: true,
      tools: CHAT_TOOLS,
      tool_choice: 'auto',
      ...(comParalelo ? { parallel_tool_calls: true } : {}),
    });

    const tentar = async (comParalelo: boolean): Promise<{ readonly rodada?: RodadaTurno; readonly status?: number; readonly message?: string }> => {
      const streamId = `st_${randomHex(6)}`;
      aoStreamId(streamId);
      const canal = await abrirCanalStream(porta!, streamId, controller.signal);
      try {
        await porta!.iniciarStream(streamId, corpo(comParalelo));
      } catch (erro) {
        canal.fechar();
        return { rodada: { tipo: 'erro', mensagem: erro instanceof Error ? erro.message : String(erro) } };
      }
      const inicio = await canal.esperarInicio;
      if (controller.signal.aborted) {
        canal.fechar();
        return { rodada: { tipo: 'parado' } };
      }
      if (inicio.tipo === 'http_error') {
        canal.fechar();
        return { status: inicio.status, message: inicio.message };
      }
      if (inicio.tipo === 'error') {
        canal.fechar();
        return { rodada: { tipo: 'erro', mensagem: inicio.message } };
      }
      const turno: SessaoTurno = { threadId, controller, emit: emitir, total };
      const res = await consumirLinhasSse(canal.linhas, turno, comParalelo);
      return { rodada: res };
    };

    let efetivo = paralelo;
    let res = await tentar(efetivo);
    if (!res.rodada && efetivo && (res.status === 400 || res.status === 422)) {
      efetivo = false;
      res = await tentar(false);
    }
    if (res.rodada) return res.rodada;
    const dica =
      res.status === 401 || res.status === 403
        ? ' — confira a chave em Arquivo ▸ Opções ▸ Inteligência artificial'
        : comImagem
          ? ' (o provedor pode não aceitar imagens neste modelo)'
          : '';
    return {
      tipo: 'erro',
      mensagem: `o provedor recusou (HTTP ${res.status ?? 400}): ${res.message ?? 'erro desconhecido'}${dica}`,
    };
  }

  async function executarEnvio(request: ChatSendRequest, info: ChatInfo, entry: { readonly controller: AbortController; streamId?: string }): Promise<void> {
    const { threadId } = request;
    const model = info.model;
    const temVisao = modeloTemVisao(info.model, info.vision);
    const { controller } = entry;
    const parado = (): boolean => controller.signal.aborted || ativos.get(threadId)?.controller !== controller;
    const historico = fitChatHistory(request.messages);
    if (historico.length <= 1) memoria.esquecer(threadId);
    const comSistema = historico.some((m) => m.role === 'system')
      ? historico
      : [
          { id: 'system', role: 'system' as const, text: CHAT_SYSTEM_PROMPT + memoria.lembrete(threadId), at: Date.now() },
          ...historico,
        ];
    const montado = montarMensagens(comSistema);
    if ('error' in montado) {
      emitir({ type: 'error', threadId, message: montado.error });
      return;
    }
    if (montado.messages.length === 0) {
      emitir({ type: 'error', threadId, message: 'histórico vazio: nada para enviar ao modelo' });
      return;
    }

    const total: { chars: number; emitiuTexto?: boolean } = { chars: 0 };
    const turno: SessaoTurno = { threadId, controller, emit: emitir, total };
    const contexto: ChatToolContext = politica.contexto(threadId, emitir, controller.signal);
    const comImagem = montado.messages.some((m) => typeof m.content !== 'string');
    let aplicouDesdeCritico = false;
    let soDoGerador = false;
    let rodadaCritico = 0;
    let podeConstruir = guardaFluxograma.iniciarTurno(threadId);
    let rodadaVisual = 0;
    let estadoConstrucao: EstadoConstrucaoVisual = ESTADO_CONSTRUCAO_VISUAL_INICIAL;
    const executor = async (nome: string, args: unknown): Promise<ChatToolOutcome> => {
      const bloqueio = guardaFluxograma.validar(nome, args, podeConstruir);
      if (bloqueio) throw new ActionError('invalid_params', bloqueio);
      const saida = await executeChatTool(nome, args, { ...locais, contexto });
      if (propostaDeFluxograma(nome, args, saida)) {
        guardaFluxograma.registrarProposta(threadId);
        podeConstruir = false;
      }
      memoria.registrar(threadId, nome, saida);
      estadoConstrucao = registrarConstrucaoVisual(estadoConstrucao, nome, saida);
      if (aplicacaoEfetiva(nome, saida)) {
        aplicouDesdeCritico = true;
        soDoGerador = saidaDoGerador(saida);
      }
      return saida;
    };

    let mensagens = montado.messages;
    let paralelo = true;

    try {
      for (let rodada = 0; rodada < NATIVO_MAX_TOOL_ROUNDS; rodada++) {
        const resposta = await pedirRodada(threadId, model, mensagens, paralelo, comImagem, controller, total, (sid) => {
          entry.streamId = sid;
        });
        if (parado() || resposta.tipo === 'parado') return;
        if (resposta.tipo === 'erro') {
          emitir({ type: 'error', threadId, message: resposta.mensagem });
          return;
        }
        paralelo = resposta.paralelo;
        if (resposta.chamadas.length === 0) {
          const fiscal = await avaliarPosRespostaFiscal({
            criticar: locais.criticar,
            aplicouDesdeCritico,
            rodadaCritico,
            stopped: parado,
            emitCritic: (report) => emitir({ type: 'critic', threadId, report }),
            assistantText: resposta.texto,
            somenteGraves: soDoGerador,
          });
          if (fiscal.acao === 'parado') return;
          if (fiscal.acao === 'corrigir' && rodada < NATIVO_MAX_TOOL_ROUNDS - 1) {
            rodadaCritico = fiscal.rodadaCritico;
            aplicouDesdeCritico = false;
            mensagens = [...mensagens, ...fiscal.extraMessages];
            continue;
          }
          const visual = await avaliarConferenciaVisual({
            consultar: locais.query,
            capturar: locais.capture,
            conferirVisualmente,
            temVisao,
            construcaoGrande: construcaoVisualGrande(estadoConstrucao),
            rodadaVisual,
            stopped: parado,
            emitirCapturas: (captures) => emitir({ type: 'visual', threadId, captures }),
            assistantText: resposta.texto,
          });
          if (visual.acao === 'parado') return;
          if (visual.acao === 'conferir' && rodada < NATIVO_MAX_TOOL_ROUNDS - 1) {
            rodadaVisual = visual.rodadaVisual;
            aplicouDesdeCritico = false;
            mensagens = [...mensagens, ...visual.extraMessages];
            continue;
          }
          emitir({ type: 'done', threadId });
          return;
        }
        if (rodada === NATIVO_MAX_TOOL_ROUNDS - 1) {
          emitir({ type: 'error', threadId, message: `limite de ${NATIVO_MAX_TOOL_ROUNDS} rodadas de ferramentas atingido: o modelo não concluiu` });
          return;
        }
        const toolCalls: WireToolCall[] = resposta.chamadas.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.nome, arguments: c.argumentos },
        }));
        mensagens = [...mensagens, { role: 'assistant', content: resposta.texto || null, tool_calls: toolCalls }];
        for (const chamada of resposta.chamadas) {
          if (parado()) return;
          const conteudo = await executarFerramenta(executor, chamada, turno);
          if (parado()) return;
          mensagens = [...mensagens, { role: 'tool', tool_call_id: chamada.id, content: conteudo }];
          if (total.chars >= CHAT_LIMITS.maxReplyChars) {
            emitir({ type: 'done', threadId });
            controller.abort();
            return;
          }
        }
      }
    } catch (erro) {
      if (parado()) return;
      emitir({ type: 'error', threadId, message: erro instanceof Error ? erro.message : String(erro) });
    } finally {
      if (ativos.get(threadId)?.controller === controller) ativos.delete(threadId);
    }
  }

  return {
    nativo: true,
    async info() {
      return comPolitica(await porta.info());
    },
    async configure(req) {
      return comPolitica(await porta.salvarConfig(req));
    },
    async models(req) {
      const res = await porta.listarModelos(req);
      return {
        models: normalizarModelos(res.models),
        ...(res.baseUrl ? { baseUrl: res.baseUrl } : {}),
        ...(res.provider ? { provider: res.provider } : {}),
      };
    },
    async esquecerChave() {
      return comPolitica(await porta.esquecerChave());
    },
    async send(req) {
      const atual = ativos.get(req.threadId);
      if (atual) {
        atual.controller.abort();
        politica.cancelar(req.threadId);
        if (atual.streamId) void porta.cancelarStream(atual.streamId).catch(() => undefined);
      }
      const infoAtual = await porta.info();
      if (!infoAtual.configured || !infoAtual.model) {
        throw new Error('provedor não configurado; abra a configuração para escolher o modelo e salvar a chave');
      }
      const controller = new AbortController();
      const entry: { readonly controller: AbortController; streamId?: string } = { controller };
      ativos.set(req.threadId, entry);
      void executarEnvio(req, infoAtual, entry);
      return { threadId: req.threadId };
    },
    async cancel(threadId) {
      politica.cancelar(threadId);
      const entry = ativos.get(threadId);
      if (!entry) return;
      ativos.delete(threadId);
      entry.controller.abort();
      if (entry.streamId) await porta.cancelarStream(entry.streamId).catch(() => undefined);
    },
    async policy(confirmBeforeApply) {
      politica.definirConfirmarAntes(confirmBeforeApply);
      return comPolitica(await porta.info());
    },
    async visual(valor) {
      conferirVisualmente = valor;
    },
    async decide(proposalId, apply) {
      politica.decidir(proposalId, apply);
    },
    async undo(): Promise<ChatUndoResult> {
      if (!locais.undo) return { ok: false, code: 'empty', message: 'desfazer indisponível' };
      return locais.undo();
    },
    onEvent(listener) {
      ouvintes.add(listener);
      return () => ouvintes.delete(listener);
    },
  };
}
