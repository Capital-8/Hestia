/**
 * Chat nativo do Hestia no bridge (fase 2, docs/ia/PLANO.md).
 *
 * O app guarda a conversa e desenha o painel; o bridge é o único que fala com o provedor (rede/chave). A URL base e
 * o modelo vêm do painel (`chat.configure`, em memória) ou, como padrão de boot, do ambiente do processo Node. A
 * chave nunca é devolvida ao app: `info()` expõe só `configured`, `model` e o host. O transporte é SSE
 * (`stream: true`) de `/chat/completions`, no formato OpenAI-compatible.
 *
 * Com um executor injetado, `send` faz o loop de tool calling: envia `tools`, acumula `delta.tool_calls`, emite
 * `tool` (running/done/error), devolve a mensagem `tool` e repete até o modelo responder só texto (máximo de
 * `CHAT_MAX_TOOL_ROUNDS` rodadas).
 */

import { randomBytes } from 'node:crypto';
import {
  CHAT_LIMITS,
  CHAT_MOVEL_PREFS_DEFAULT,
  fitChatHistory,
  type ChatConfigureRequest,
  type ChatConfigureResult,
  type ChatCriticReport,
  type ChatEvent,
  type ChatInfo,
  type ChatModelsRequest,
  type ChatModelsResult,
  type ChatMovelPrefs,
  type ChatReferenceCard,
  type ChatSendRequest,
  type ChatVisualCapture,
} from '../../../packages/action-api/src/chat.ts';
import { ControladorEtapasMovel } from '../../../packages/action-api/src/chatCore/etapasMovel.ts';
import { ControladorConsentimentoBusca, suporteBuscaDoProvedor } from '../../../packages/action-api/src/chatCore/buscaProvedor.ts';
import {
  executarBuscaReferenciaNoProvedor,
  mensagemDeCapturasVisuais,
  mensagemDeReferenciasAtivas,
  prepararMensagensParaProvedor,
} from '../../../packages/action-api/src/chatCore/movelLoop.ts';
import {
  RegistroRefinosAtivos,
  acumularCustoTurno,
  avaliarRefinoMovel,
  criarEstadoMovelTurno,
  obterImagemParaEtapa,
  registrarSaidaFerramentaMovel,
  type EstadoMovelTurno,
} from '../../../packages/action-api/src/chatCore/cicloRefinoMovel.ts';
import { buscarImagemExternaSegura, type ResolverDnsFn } from './fetchSeguro.ts';
import { aplicacaoEfetiva, avaliarPosRespostaFiscal } from '../../../packages/action-api/src/chatCore/criticoFiscal.ts';
import {
  ESTADO_CONSTRUCAO_VISUAL_INICIAL,
  avaliarConferenciaVisual,
  construcaoVisualGrande,
  modeloTemVisao,
  registrarConstrucaoVisual,
  type EstadoConstrucaoVisual,
} from '../../../packages/action-api/src/chatCore/conferenciaVisual.ts';
import type { CaptureRequest, CaptureResult } from '../../../packages/action-api/src/capture.ts';
import { chaveParaEnvio, configDoPedido, lerConfig, mesmaBase, type ChatConfig } from './chatConfig.ts';
import { detectarProvedor, provedorDaBase } from './chatDetect.ts';
import { MemoriaDeIds } from './chatMemoria.ts';
import { PoliticaDeGravacao } from './chatPolitica.ts';
import { criarGuardaFluxograma, propostaDeFluxograma } from '../../../packages/action-api/src/chatCore/fluxograma.ts';
import { listarModelos } from './chatModels.ts';
import { ActionError, type JsonValue } from '../../../packages/action-api/src/types.ts';
import {
  CHAT_TOOLS,
  CHAT_SYSTEM_PROMPT,
  type ChatToolDefinition,
  type ChatToolExecutor,
  type ChatToolOutcome,
} from './chatTools.ts';
import {
  consumirLinhasSse,
  executarFerramenta,
  type RodadaTurno,
  type SessaoTurno,
} from './chatTurn.ts';
import { CHAT_DEFAULT_REQUEST_TIMEOUT_MS, consumirRespostaJson, linhasSseComTimeout } from './chatStream.ts';
import { montarMensagens, type WireBody, type WireMessage, type WireToolCall } from './chatWire.ts';

/** Teto do detalhe de erro do provedor (evita mensagem gigante no evento). */
const MAX_ERROR_DETAIL = 400;
/** Rodadas de modelo por pedido: 24 chamadas de ferramenta no máximo (uma casa completa leva ~6 com ações em paralelo), depois erro claro. */
export const CHAT_MAX_TOOL_ROUNDS = 24;

export interface ChatServiceOptions {
  /** Ambiente injetável nos testes; padrão `process.env`. */
  readonly env?: Readonly<Record<string, string | undefined>>;
  /** `fetch` injetável nos testes; padrão o global. */
  readonly fetch?: typeof globalThis.fetch;
  /** Sem executor, o modo é só texto; se o modelo pedir ferramenta, o pedido falha com erro claro. */
  readonly executeTool?: ChatToolExecutor;
  /** Crítico arquitetônico automático pós-aplicação (E4). */
  readonly criticar?: () => Promise<ChatCriticReport | null>;
  /** Captura direta para a conferência visual automática (sem passar pelo JSON da ferramenta). */
  readonly capturar?: (request: CaptureRequest) => Promise<CaptureResult>;
  /** Consulta de leitura (níveis/vistas/caixa) para enquadrar as capturas da conferência. */
  readonly consultar?: (kind: string, params: Readonly<Record<string, JsonValue>>) => Promise<JsonValue | undefined>;
  /** "Conferir visualmente ao terminar": ligado por padrão. */
  readonly conferirVisualmente?: boolean;
  /** Permite ao host/teste declarar se o modelo tem visão; sem ele vale o identificador. */
  readonly visaoDoModelo?: (model: string) => boolean;
  /** Tempo máximo (ms) aguardando resposta inicial ou entre chunks SSE (padrão 90s). */
  readonly requestTimeoutMs?: number;
  /** Resolvedor DNS injetável para testes do download seguro de referências. */
  readonly resolverDns?: ResolverDnsFn;
  /** Executor de ação de leitura (ex.: `criador.conferir`, `criador.comparar`) no ciclo de refino. */
  readonly executarAcaoLeitura?: (id: string, params: Readonly<Record<string, JsonValue>>) => Promise<unknown>;
  /** Aplica rollback de família para a melhor versão dentro do mesmo grupo de desfazer. */
  readonly reverterFamilia?: (snapshot: unknown, group: string) => Promise<void>;
}

interface SessaoEnvio {
  readonly config: ChatConfig;
  readonly threadId: string;
  readonly controller: AbortController;
  readonly ferramentas: readonly ChatToolDefinition[] | undefined;
  readonly comImagem: boolean;
  readonly emit: (event: ChatEvent) => void;
  /** Caracteres já emitidos (texto + argumentos de ferramenta), para o teto de resposta. */
  readonly total: { chars: number; emitiuTexto?: boolean };
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function redigir(texto: string, chave: string): string {
  const semChave = chave ? texto.split(chave).join('[chave removida]') : texto;
  return semChave.length > MAX_ERROR_DETAIL ? `${semChave.slice(0, MAX_ERROR_DETAIL)}…` : semChave;
}

/** O endpoint OpenCode Go exige `x-opencode-session` para rotear a requisição. */
function ehOpenCodeGo(base: string): boolean {
  try {
    const u = new URL(base);
    return u.hostname === 'opencode.ai' && u.pathname.startsWith('/zen/go');
  } catch {
    return false;
  }
}

/**
 * Serviço de chat do bridge: uma requisição em streaming por thread. `send` nunca rejeita; toda falha vira
 * `{type:'error'}` sem a chave. Cancelar/superar um thread aborta a requisição anterior em silêncio.
 */
export class ChatService {
  private readonly env: Readonly<Record<string, string | undefined>>;
  private readonly fetchImpl: typeof globalThis.fetch;
  private readonly executeTool: ChatToolExecutor | undefined;
  private readonly criticar: (() => Promise<ChatCriticReport | null>) | undefined;
  private readonly capturar: ((request: CaptureRequest) => Promise<CaptureResult>) | undefined;
  private readonly consultar:
    | ((kind: string, params: Readonly<Record<string, JsonValue>>) => Promise<JsonValue | undefined>)
    | undefined;
  private readonly visaoDoModelo: ((model: string) => boolean) | undefined;
  private conferirVisualmente: boolean;
  private readonly requestTimeoutMs: number;
  private readonly resolverDns: ResolverDnsFn | undefined;
  private readonly executarAcaoLeitura: ((id: string, params: Readonly<Record<string, JsonValue>>) => Promise<unknown>) | undefined;
  private readonly reverterFamilia: ((snapshot: unknown, group: string) => Promise<void>) | undefined;
  private readonly ativos = new Map<string, AbortController>();
  private readonly refinos = new RegistroRefinosAtivos();
  private readonly referenciasPorThread = new Map<string, ChatReferenceCard | null>();
  /** Pedido de fluxograma: `casa.criar`/`sobrado.criar` só passam depois da aprovação num turno seguinte. */
  private readonly guardaFluxograma = criarGuardaFluxograma();
  /** Ids que a IA criou por conversa (o histórico do app só guarda texto). */
  private readonly memoria = new MemoriaDeIds();
  /** "Confirmar antes de aplicar" e o agrupamento do pedido em um passo de desfazer. */
  readonly politica = new PoliticaDeGravacao();
  /** Confirmação das etapas (a) e (b) do fluxo de móveis. */
  readonly etapas = new ControladorEtapasMovel();
  /** Consentimento e preferência de busca na internet pelo provedor. */
  readonly consentimentoBusca = new ControladorConsentimentoBusca();
  private movelPrefs: ChatMovelPrefs = CHAT_MOVEL_PREFS_DEFAULT;
  /** Id de sessão exigido pelo OpenCode Go (`x-opencode-session`); estável durante o processo. */
  private readonly sessao = randomBytes(16).toString('hex');
  /** Configuração aplicada pelo painel; sobrepõe o ambiente e vive só na memória do bridge. */
  private configurada: ChatConfig | undefined;
  /** Chave achada por `chat.models` (detecção), presa à base detectada, até o `chat.configure` que a efetiva. */
  private candidata: { readonly key: string; readonly base: string } | undefined;

  constructor(options: ChatServiceOptions = {}) {
    this.env = options.env ?? process.env;
    this.fetchImpl = options.fetch ?? ((entrada, init) => globalThis.fetch(entrada, init));
    this.executeTool = options.executeTool;
    this.criticar = options.criticar;
    this.capturar = options.capturar;
    this.consultar = options.consultar;
    this.visaoDoModelo = options.visaoDoModelo;
    this.conferirVisualmente = options.conferirVisualmente ?? true;
    this.requestTimeoutMs = options.requestTimeoutMs ?? CHAT_DEFAULT_REQUEST_TIMEOUT_MS;
    this.resolverDns = options.resolverDns;
    this.executarAcaoLeitura = options.executarAcaoLeitura;
    this.reverterFamilia = options.reverterFamilia;
  }

  /** Config efetiva: o painel manda; sem ele, o ambiente do boot. */
  private configEfetiva(): ChatConfig {
    return this.configurada ?? lerConfig(this.env);
  }

  info(): ChatInfo {
    const config = this.configEfetiva();
    const provedor = provedorDaBase(config.base);
    const busca = suporteBuscaDoProvedor(config.base, config.model);
    return {
      configured: this.configurada ? Boolean(config.model) : Boolean(config.key && config.model),
      model: config.model,
      ...(config.host === undefined ? {} : { host: config.host }),
      baseUrl: config.base,
      keyOnBridge: chaveParaEnvio(config) !== '',
      confirmBeforeApply: this.politica.confirmarAntes,
      webSearchSupported: busca.suporta,
      ...(busca.docUrl ? { webSearchDocUrl: busca.docUrl } : {}),
      confirmStages: this.movelPrefs.confirmStages,
      webSearchEnabled: this.movelPrefs.webSearchEnabled,
      separateReviewEnabled: this.movelPrefs.separateReviewEnabled,
      ...(provedor ? { provider: provedor.label } : {}),
    };
  }

  definirMovelPrefs(patch: Partial<ChatMovelPrefs>): ChatMovelPrefs {
    this.movelPrefs = { ...this.movelPrefs, ...patch };
    if (typeof patch.confirmStages === 'boolean') this.etapas.definirConfirmarNasEtapas(patch.confirmStages);
    if (typeof patch.webSearchEnabled === 'boolean') this.consentimentoBusca.definirAtiva(patch.webSearchEnabled);
    if (typeof patch.webSearchConsentAccepted === 'boolean') {
      this.consentimentoBusca.definirAvisoAceito(patch.webSearchConsentAccepted);
    }
    return this.movelPrefs;
  }

  decidirRefino(threadId: string, acao: 'parar' | 'aceitar'): boolean {
    return this.refinos.decidir(threadId, acao);
  }

  definirReferencias(threadId: string, card: ChatReferenceCard | null): void {
    this.referenciasPorThread.set(threadId, card);
  }

  /** Executa chamada JSON não-streaming ao provedor (busca ou revisão separada). */
  private async chamarJsonProvedor(config: ChatConfig, body: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    const res = await this.fetchImpl(`${config.base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        ...(chaveParaEnvio(config) ? { authorization: `Bearer ${chaveParaEnvio(config)}` } : {}),
        ...(ehOpenCodeGo(config.base) ? { 'x-opencode-session': this.sessao } : {}),
      },
      body: JSON.stringify(body),
      signal,
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return res.json();
  }

  /** Executa busca de referência usando apenas fabricante/modelo/ano/tipoPeca e baixa imagens com segurança. */
  async buscarReferencia(
    threadId: string,
    pedido: { readonly fabricante?: string; readonly modelo?: string; readonly ano?: string; readonly tipoPeca: string },
    signal: AbortSignal,
    emit: (event: ChatEvent) => void,
    estadoMovel?: EstadoMovelTurno,
  ): Promise<JsonValue> {
    const config = this.configEfetiva();
    const providerLabel = provedorDaBase(config.base)?.label ?? config.host ?? 'provedor';
    const res = await executarBuscaReferenciaNoProvedor({
      pedido,
      baseUrl: config.base,
      model: config.model,
      providerLabel,
      threadId,
      consentimento: this.consentimentoBusca,
      emit,
      signal,
      chamarJson: (body) => this.chamarJsonProvedor(config, body, signal),
      buscarImagem: async (url) => {
        const img = await buscarImagemExternaSegura(url, {
          fetchImpl: this.fetchImpl,
          ...(this.resolverDns ? { resolverDns: this.resolverDns } : {}),
        });
        if (!img.ok) return img;
        return {
          ok: true,
          mime: img.mime,
          base64: Buffer.from(img.bytes).toString('base64'),
          urlFinal: img.urlFinal,
        };
      },
      aoAtualizarCartao: (card) => {
        this.referenciasPorThread.set(threadId, card);
        if (estadoMovel) estadoMovel.referencias = card;
      },
    });
    return {
      ...res.resultado,
      ...(res.visualCaptures.length > 0 ? { visualCaptures: res.visualCaptures } : {}),
    } as unknown as JsonValue;
  }

  get conferirVisualmenteAtivo(): boolean {
    return this.conferirVisualmente;
  }

  definirConferirVisual(valor: boolean): void {
    this.conferirVisualmente = valor;
  }

  /**
   * Lista os modelos para o painel montar um seletor. Não toca na configuração atual nem nas streams.
   * - com `baseUrl`: lista essa base; sem `apiKey` usa a chave do bridge SÓ se ela é dessa mesma base;
   * - só `apiKey`: detecta o provedor entre os conhecidos (a chave fica guardada como candidata para o
   *   `chat.configure` seguinte, presa à base detectada);
   * - sem nada: usa a chave que o bridge já tem, na base dela.
   * A chave nunca volta ao app: a resposta tem só ids, a base e o nome do provedor.
   */
  async listModels(request: ChatModelsRequest): Promise<ChatModelsResult> {
    const atual = this.configEfetiva();
    if (request.baseUrl !== undefined) {
      const salva = mesmaBase(atual.keyBase, request.baseUrl) ? chaveParaEnvio(atual, request.baseUrl) : '';
      const resultado = await listarModelos(
        { baseUrl: request.baseUrl, apiKey: request.apiKey ?? salva },
        this.fetchImpl,
      );
      return resultado;
    }
    if (request.apiKey !== undefined && request.apiKey.trim() !== '') {
      const achado = await detectarProvedor(request.apiKey, this.fetchImpl);
      this.candidata = { key: request.apiKey, base: achado.baseUrl };
      return { models: achado.models, baseUrl: achado.baseUrl, provider: achado.provider };
    }
    const salva = chaveParaEnvio(atual);
    if (!salva) {
      throw new ActionError('invalid_params', 'informe a chave da IA (o bridge ainda não tem uma salva)');
    }
    const resultado = await listarModelos({ baseUrl: atual.base, apiKey: salva }, this.fetchImpl);
    const nome = provedorDaBase(atual.base)?.label;
    return { ...resultado, baseUrl: atual.base, ...(nome ? { provider: nome } : {}) };
  }

  /**
   * Aplica base/modelo/chave em memória (nunca em disco) e passa a valer no próximo `send`. Trocar a base ou o
   * modelo cancela as streams em andamento. A chave só segue para a base em que foi informada: `apiKey` ausente
   * mantém a atual apenas se a base é a mesma, ou usa a chave detectada por `chat.models` para essa base.
   */
  configure(request: ChatConfigureRequest): ChatConfigureResult {
    const atual = this.configEfetiva();
    let pedido = request;
    if (request.apiKey === undefined && this.candidata && mesmaBase(this.candidata.base, request.baseUrl)) {
      pedido = { ...request, apiKey: this.candidata.key };
    }
    this.candidata = undefined;
    const config = configDoPedido(pedido, atual);
    if (config.base !== atual.base || config.model !== atual.model) this.abortarStreams();
    this.configurada = config;
    return this.info();
  }

  cancel(threadId: string): void {
    this.etapas.cancelar(threadId);
    this.consentimentoBusca.cancelar(threadId);
    const controller = this.ativos.get(threadId);
    if (!controller) return;
    this.ativos.delete(threadId);
    controller.abort();
  }

  /** Aborta todas as streams (encerramento do bridge ou troca de provedor). */
  private abortarStreams(): void {
    for (const controller of this.ativos.values()) controller.abort();
    this.ativos.clear();
  }

  dispose(): void {
    this.abortarStreams();
  }

  async send(request: ChatSendRequest, onEvent: (event: ChatEvent) => void): Promise<void> {
    const threadId = typeof request?.threadId === 'string' ? request.threadId.trim() : '';
    if (!threadId) {
      onEvent({ type: 'error', threadId: '', message: 'threadId obrigatório' });
      return;
    }
    this.cancel(threadId);
    const config = this.configEfetiva();
    // Provedor local pode ter chave vazia; a chave só é obrigatória quando a config vem do ambiente.
    if (!config.model || (this.configurada === undefined && !config.key)) {
      onEvent({
        type: 'error',
        threadId,
        message:
          'chat não configurado: informe o provedor no painel ou defina HESTIA_CHAT_API_KEY e HESTIA_CHAT_MODEL ' +
          'no processo do bridge',
      });
      return;
    }
    const historico = Array.isArray(request.messages) ? fitChatHistory(request.messages) : [];
    // Histórico vazio (nova conversa/limpar) esquece os ids antigos; senão o lembrete acompanha o prompt do sistema.
    if (historico.length <= 1) this.memoria.esquecer(threadId);
    const comSistema =
      historico.some((m) => m.role === 'system')
        ? historico
        : [
            {
              id: 'system',
              role: 'system' as const,
              text: CHAT_SYSTEM_PROMPT + this.memoria.lembrete(threadId),
              at: Date.now(),
            },
            ...historico,
          ];
    const montado = montarMensagens(comSistema);
    if ('error' in montado) {
      onEvent({ type: 'error', threadId, message: montado.error });
      return;
    }
    if (montado.messages.length === 0) {
      onEvent({ type: 'error', threadId, message: 'histórico vazio: nada para enviar ao modelo' });
      return;
    }

    const controller = new AbortController();
    this.ativos.set(threadId, controller);
    const sessao: SessaoEnvio = {
      config,
      threadId,
      controller,
      ferramentas: this.executeTool ? CHAT_TOOLS : undefined,
      comImagem: montado.messages.some((m) => typeof m.content !== 'string'),
      emit: onEvent,
      total: { chars: 0 },
    };
    const temVisao = this.visaoDoModelo ? this.visaoDoModelo(config.model) : modeloTemVisao(config.model);
    const capturasDoTurno: ChatVisualCapture[] = [];
    const turno: SessaoTurno = {
      threadId,
      controller,
      emit: onEvent,
      total: sessao.total,
      aoCapturarVisual: (caps) => {
        if (temVisao) capturasDoTurno.push(...caps);
      },
    };
    const parado = (): boolean => controller.signal.aborted || this.ativos.get(threadId) !== controller;
    const executeTool = this.executeTool;
    const ultimoUsuario = [...historico].reverse().find((m) => m.role === 'user');
    const refsIniciais =
      request.referencias !== undefined
        ? request.referencias
        : (this.referenciasPorThread.get(threadId) ?? null);
    if (request.referencias !== undefined) this.referenciasPorThread.set(threadId, request.referencias);
    const estadoMovel = criarEstadoMovelTurno(
      ultimoUsuario?.text ?? '',
      ultimoUsuario?.images ?? [],
      refsIniciais,
    );
    this.refinos.registrar(threadId, estadoMovel, onEvent, () => controller.abort());
    const baseContexto = this.politica.contexto(threadId, onEvent, controller.signal);
    const contexto = {
      ...baseContexto,
      buscarReferencia: (pedido: { readonly fabricante?: string; readonly modelo?: string; readonly ano?: string; readonly tipoPeca: string }) =>
        this.buscarReferencia(threadId, pedido, controller.signal, onEvent, estadoMovel),
      registrarEtapa: (dados: { readonly stage: 'referencias' | 'volume' | 'pecas' | 'final'; readonly title: string; readonly summary?: string; readonly diffsMm?: readonly import('../../../packages/action-api/src/chatMovel.ts').ChatDiffMedida[]; readonly image?: import('../../../packages/action-api/src/chat.ts').ChatImage }) =>
        this.etapas.registrarEtapa(threadId, dados, onEvent, controller.signal),
      obterImagemEtapa: (stage: 'referencias' | 'volume' | 'pecas' | 'final') =>
        obterImagemParaEtapa(estadoMovel, stage, this.capturar),
    };
    let aplicouDesdeCritico = false;
    let rodadaCritico = 0;
    let podeConstruir = this.guardaFluxograma.iniciarTurno(threadId);
    let rodadaVisual = 0;
    let estadoConstrucao: EstadoConstrucaoVisual = ESTADO_CONSTRUCAO_VISUAL_INICIAL;
    const executor: ChatToolExecutor | undefined = executeTool
      ? async (nome, args) => {
          const bloqueio = this.guardaFluxograma.validar(nome, args, podeConstruir);
          if (bloqueio) throw new ActionError('invalid_params', bloqueio);
          const saida = await executeTool(nome, args, contexto);
          if (propostaDeFluxograma(nome, args, saida)) {
            this.guardaFluxograma.registrarProposta(threadId);
            podeConstruir = false;
          }
          if (isRecord(saida) && 'result' in saida) {
            this.memoria.registrar(threadId, nome, saida as unknown as ChatToolOutcome);
            registrarSaidaFerramentaMovel(estadoMovel, nome, saida);
            estadoConstrucao = registrarConstrucaoVisual(estadoConstrucao, nome, saida);
            if (aplicacaoEfetiva(nome, saida)) aplicouDesdeCritico = true;
          }
          return saida;
        }
      : undefined;
    const msgRef = mensagemDeReferenciasAtivas(estadoMovel.referencias, temVisao);
    let mensagens: readonly WireMessage[] = msgRef ? [...montado.messages, msgRef] : montado.messages;
    let paralelo = true;

    try {
      for (let rodada = 0; rodada < CHAT_MAX_TOOL_ROUNDS; rodada++) {
        const promptChars = JSON.stringify(mensagens).length;
        const resposta = await this.pedirRodada(sessao, mensagens, paralelo);
        if (resposta.tipo === 'parado') return;
        if (resposta.tipo === 'erro') {
          onEvent({ type: 'error', threadId, message: redigir(resposta.mensagem, config.key) });
          return;
        }
        acumularCustoTurno(estadoMovel, resposta.usage, promptChars, resposta.texto.length);
        paralelo = resposta.paralelo;
        if (resposta.chamadas.length === 0) {
          if (this.executarAcaoLeitura) {
            const refino = await avaliarRefinoMovel({
              threadId,
              estado: estadoMovel,
              prefs: this.movelPrefs,
              temVisao,
              model: config.model,
              assistantText: resposta.texto,
              stopped: parado,
              emit: onEvent,
              executarAcaoLeitura: this.executarAcaoLeitura,
              ...(this.capturar ? { capturar: this.capturar } : {}),
              reverterFamilia: async (snapshot) => {
                if (this.reverterFamilia) await this.reverterFamilia(snapshot, baseContexto.group);
              },
              chamarJson: (body) => this.chamarJsonProvedor(config, body, controller.signal),
              registrarEtapaFinal: (d) => this.etapas.registrarEtapa(threadId, d, onEvent, controller.signal),
            });
            if (refino.acao === 'parado') return;
            if (refino.acao === 'corrigir' && rodada < CHAT_MAX_TOOL_ROUNDS - 1) {
              mensagens = [...mensagens, ...refino.extraMessages];
              continue;
            }
          }
          const fiscal = await avaliarPosRespostaFiscal({
            criticar: this.criticar,
            aplicouDesdeCritico,
            rodadaCritico,
            stopped: parado,
            emitCritic: (report) => onEvent({ type: 'critic', threadId, report }),
            assistantText: resposta.texto,
          });
          if (fiscal.acao === 'parado') return;
          if (fiscal.acao === 'corrigir' && rodada < CHAT_MAX_TOOL_ROUNDS - 1) {
            rodadaCritico = fiscal.rodadaCritico;
            aplicouDesdeCritico = false;
            mensagens = [...mensagens, ...fiscal.extraMessages];
            continue;
          }
          const visual = await avaliarConferenciaVisual({
            consultar: this.consultar,
            capturar: this.capturar,
            conferirVisualmente: this.conferirVisualmente,
            temVisao: this.visaoDoModelo ? this.visaoDoModelo(config.model) : modeloTemVisao(config.model),
            construcaoGrande: construcaoVisualGrande(estadoConstrucao),
            rodadaVisual,
            stopped: parado,
            emitirCapturas: (captures) => onEvent({ type: 'visual', threadId, captures }),
            assistantText: resposta.texto,
          });
          if (visual.acao === 'parado') return;
          if (visual.acao === 'conferir' && rodada < CHAT_MAX_TOOL_ROUNDS - 1) {
            rodadaVisual = visual.rodadaVisual;
            aplicouDesdeCritico = false;
            mensagens = [...mensagens, ...visual.extraMessages];
            continue;
          }
          onEvent({ type: 'done', threadId });
          return;
        }
        if (!executor) {
          onEvent({
            type: 'error',
            threadId,
            message: 'o modelo pediu ferramentas, mas este bridge não tem executor do app: conecte o Hestia',
          });
          return;
        }
        if (rodada === CHAT_MAX_TOOL_ROUNDS - 1) {
          onEvent({
            type: 'error',
            threadId,
            message: `limite de ${CHAT_MAX_TOOL_ROUNDS} rodadas de ferramentas atingido: o modelo não concluiu`,
          });
          return;
        }
        const toolCalls: WireToolCall[] = resposta.chamadas.map((chamada) => ({
          id: chamada.id,
          type: 'function',
          function: { name: chamada.nome, arguments: chamada.argumentos },
        }));
        mensagens = [...mensagens, { role: 'assistant', content: resposta.texto || null, tool_calls: toolCalls }];
        for (const chamada of resposta.chamadas) {
          if (parado()) return;
          const conteudo = await executarFerramenta(executor, chamada, turno);
          if (parado()) return;
          mensagens = [...mensagens, { role: 'tool', tool_call_id: chamada.id, content: conteudo }];
          if (sessao.total.chars >= CHAT_LIMITS.maxReplyChars) {
            onEvent({ type: 'done', threadId });
            controller.abort();
            return;
          }
        }
        if (capturasDoTurno.length > 0) {
          const msgVisual = mensagemDeCapturasVisuais(capturasDoTurno.splice(0));
          if (msgVisual) mensagens = [...mensagens, msgVisual];
        }
      }
      onEvent({
        type: 'error',
        threadId,
        message: `limite de ${CHAT_MAX_TOOL_ROUNDS} rodadas de ferramentas atingido: o modelo não concluiu`,
      });
    } catch (erro) {
      if (controller.signal.aborted) return;
      const motivo = erro instanceof Error ? erro.message : String(erro);
      onEvent({ type: 'error', threadId, message: redigir(motivo, config.key) });
    } finally {
      this.refinos.remover(threadId, estadoMovel);
      if (this.ativos.get(threadId) === controller) this.ativos.delete(threadId);
    }
  }

  private async pedirRodada(
    sessao: SessaoEnvio,
    mensagens: readonly WireMessage[],
    paralelo: boolean,
  ): Promise<RodadaTurno> {
    const corpo = (comParalelo: boolean): WireBody => ({
      model: sessao.config.model,
      messages: prepararMensagensParaProvedor(mensagens),
      stream: true,
      ...(sessao.ferramentas
        ? {
            tools: sessao.ferramentas,
            tool_choice: 'auto' as const,
            ...(comParalelo ? { parallel_tool_calls: true } : {}),
          }
        : {}),
    });
    if (sessao.controller.signal.aborted) return { tipo: 'parado' };
    const roundController = new AbortController();
    const aoAbortarPai = (): void => roundController.abort();
    sessao.controller.signal.addEventListener('abort', aoAbortarPai, { once: true });
    let motivoTimeout: 'connect' | 'idle' | null = null;
    const timeoutMs = this.requestTimeoutMs;
    let connectTimer: ReturnType<typeof setTimeout> | undefined;
    try {
      const postarComSinal = (b: WireBody): Promise<Response> => {
        if (connectTimer !== undefined) clearTimeout(connectTimer);
        if (timeoutMs > 0) {
          connectTimer = setTimeout(() => {
            motivoTimeout = 'connect';
            roundController.abort();
          }, timeoutMs);
        }
        return this.postar(sessao, b, roundController.signal).finally(() => {
          if (connectTimer !== undefined) {
            clearTimeout(connectTimer);
            connectTimer = undefined;
          }
        });
      };
      let resposta = await postarComSinal(corpo(paralelo));
      let efetivo = paralelo;
      if (!resposta.ok && efetivo && (resposta.status === 400 || resposta.status === 422)) {
        efetivo = false;
        resposta = await postarComSinal(corpo(false));
      }
      if (!resposta.ok) {
        const detalhe = redigir(await this.corpoDoErro(resposta), sessao.config.key);
        const dica = sessao.comImagem ? ' (o provedor pode não aceitar imagens neste modelo)' : '';
        return { tipo: 'erro', mensagem: `o provedor recusou (HTTP ${resposta.status}): ${detalhe}${dica}` };
      }
      if (!resposta.body) return { tipo: 'erro', mensagem: 'o provedor respondeu sem corpo SSE' };
      const turno: SessaoTurno = {
        threadId: sessao.threadId,
        controller: roundController,
        emit: sessao.emit,
        total: sessao.total,
      };
      const ct = (resposta.headers.get('content-type') ?? '').toLowerCase();
      if (ct.includes('application/json') && !ct.includes('text/event-stream')) {
        return await consumirRespostaJson(resposta, turno, efetivo);
      }
      const linhas =
        timeoutMs > 0
          ? linhasSseComTimeout(
              resposta.body,
              timeoutMs,
              () => {
                motivoTimeout = 'idle';
                roundController.abort();
              },
              roundController.signal,
            )
          : linhasSseComTimeout(resposta.body, 24 * 60 * 60 * 1000, () => undefined, roundController.signal);
      const res = await consumirLinhasSse(linhas, turno, efetivo);
      if (sessao.controller.signal.aborted) return { tipo: 'parado' };
      if (motivoTimeout === 'idle') {
        return { tipo: 'erro', mensagem: `a resposta do provedor parou de enviar dados por ${Math.round(timeoutMs / 1000)}s` };
      }
      return res;
    } catch (erro) {
      if (sessao.controller.signal.aborted) return { tipo: 'parado' };
      if (motivoTimeout === 'connect') {
        return { tipo: 'erro', mensagem: `o provedor não respondeu em ${Math.round(timeoutMs / 1000)}s` };
      }
      if (motivoTimeout === 'idle') {
        return { tipo: 'erro', mensagem: `a resposta do provedor parou de enviar dados por ${Math.round(timeoutMs / 1000)}s` };
      }
      const motivo = erro instanceof Error ? erro.message : String(erro);
      return { tipo: 'erro', mensagem: redigir(motivo, sessao.config.key) };
    } finally {
      if (connectTimer !== undefined) clearTimeout(connectTimer);
      sessao.controller.signal.removeEventListener('abort', aoAbortarPai);
    }
  }

  private postar(sessao: SessaoEnvio, corpo: WireBody, signal: AbortSignal = sessao.controller.signal): Promise<Response> {
    const config = sessao.config;
    return this.fetchImpl(`${config.base}/chat/completions`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'text/event-stream',
        ...(chaveParaEnvio(config) ? { authorization: `Bearer ${chaveParaEnvio(config)}` } : {}),
        ...(ehOpenCodeGo(config.base) ? { 'x-opencode-session': this.sessao } : {}),
      },
      body: JSON.stringify(corpo),
      signal,
    });
  }

  private async corpoDoErro(resposta: Response): Promise<string> {
    try {
      const texto = await resposta.text();
      try {
        const json: unknown = JSON.parse(texto);
        if (isRecord(json) && isRecord(json.error) && typeof json.error.message === 'string') {
          return json.error.message;
        }
      } catch {
        // corpo não-JSON: usa o texto cru
      }
      return texto.trim() || `HTTP ${resposta.status}`;
    } catch {
      return `HTTP ${resposta.status}`;
    }
  }
}
