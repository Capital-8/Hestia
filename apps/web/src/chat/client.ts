/**
 * Cliente do chat sobre o WS 1.2 já existente (o mesmo do agente).
 *
 * O app é cliente: manda `chat.info`, `chat.send` e `chat.cancel` e escuta o evento `chat.event`. Evento de outra
 * thread é ignorado. O bridge continua sendo o único que fala com o modelo (rede/chave).
 */

import { CHAT_CAMPOS_MUDANCA, CHAT_TIPOS_PEDIDO, type ChatPedidoDetalhe } from '@hestia/action-api';
import {
  CHAT_EVENT_METHOD,
  CHAT_LIMITS,
  fitChatHistory,
  normalizarRelatorioCritico,
  type ChatConfigureRequest,
  type ChatConfigureResult,
  type ChatEvent,
  type ChatInfo,
  type ChatModelsRequest,
  type ChatModelsResult,
  type ChatMovelPrefs,
  type ChatReferenceCard,
  type ChatSendRequest,
  type ChatStageDecision,
  type ChatUndoResult,
  type ChatVisualCapture,
} from '@hestia/action-api';
import { normalizarModelos } from './modelos.ts';
import { lerImagemChat, parseEventoMovel } from './clientMovel.ts';

/** O mínimo do `AgentClient` que o chat usa (um dublê nos testes basta). */
export interface ChatAgent {
  request(method: string, params?: Readonly<Record<string, unknown>>, timeoutMs?: number): Promise<unknown>;
  subscribe(listener: (event: string, data: unknown) => void): () => void;
}

export interface ChatTransport {
  /** Verdadeiro quando o chat roda direto no app desktop (sem bridge WS). */
  readonly nativo?: boolean;
  info(): Promise<ChatInfo>;
  /** Configura o provedor (a chave vai para o cofre do sistema no app nativo ou memória no bridge). */
  configure(request: ChatConfigureRequest): Promise<ChatConfigureResult>;
  /**
   * Lista os modelos. Com `baseUrl`, aquela base (sem `apiKey` usa a chave salva, se for da mesma base); só
   * com `apiKey`, detecta o provedor; sem nada, usa a chave salva na base dela. A chave não volta.
   */
  models(request: ChatModelsRequest): Promise<ChatModelsResult>;
  /** Remove a chave salva do cofre do sistema (apenas no transporte nativo). */
  esquecerChave?(): Promise<ChatInfo>;
  send(request: ChatSendRequest): Promise<{ threadId: string }>;
  cancel(threadId: string): Promise<void>;
  /** Liga/desliga "Confirmar antes de aplicar" no bridge. */
  policy(confirmBeforeApply: boolean): Promise<ChatInfo>;
  /** Liga/desliga "Conferir visualmente ao terminar" no transporte. */
  visual?(conferirVisualmente: boolean): Promise<void>;
  /** Sincroniza preferências do fluxo de móveis/referências/refino. */
  movelPrefs?(prefs: Partial<ChatMovelPrefs>): Promise<void>;
  /** Responde à confirmação das etapas (a) e (b) do móvel. */
  stageDecide?(stageId: string, decisao: ChatStageDecision): Promise<void>;
  /** Responde ao aviso de custo antes da primeira busca na internet. */
  searchConsentDecide?(consentId: string, aceitar: boolean): Promise<void>;
  /** Solicita parada ou aceite da versão atual no refino autônomo. */
  refinoDecide?(threadId: string, acao: 'parar' | 'aceitar'): Promise<void>;
  /** Sincroniza edições/remoções do cartão de referências antes ou durante a conversa. */
  setReferencias?(threadId: string, card: ChatReferenceCard | null): Promise<void>;
  /** Resposta ao cartão do pedido (Aplicar/Descartar). */
  decide(proposalId: string, apply: boolean): Promise<void>;
  /** Desfaz o último passo gravado pelo assistente (o pedido inteiro); recusa vem como resultado. */
  undo(): Promise<ChatUndoResult>;
  onEvent(listener: (event: ChatEvent) => void): () => void;
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Campos do `tool`; status/ids inválidos descartam o evento (o painel nunca mostra lixo). */
function lerFerramenta(data: Record<string, unknown>): Omit<Extract<ChatEvent, { type: 'tool' }>, 'type' | 'threadId'> | null {
  if (typeof data.callId !== 'string' || !data.callId.trim()) return null;
  if (typeof data.name !== 'string' || !data.name.trim()) return null;
  if (data.status !== 'running' && data.status !== 'done' && data.status !== 'error') return null;
  const detail = typeof data.detail === 'string' ? data.detail.trim() : '';
  return {
    callId: data.callId.trim().slice(0, 128),
    name: data.name.trim().slice(0, 80),
    status: data.status,
    ...(detail ? { detail: detail.slice(0, 500) } : {}),
  };
}

function lerCapturaVisual(valor: unknown): ChatVisualCapture | null {
  if (!isRecord(valor)) return null;
  const kind =
    valor.kind === 'plan' || valor.kind === '3d' || valor.kind === 'section' || valor.kind === 'movel' || valor.kind === 'comparacao'
      ? valor.kind
      : null;
  if (!kind) return null;
  const label = typeof valor.label === 'string' ? valor.label.trim().slice(0, 200) : '';
  const image = lerImagemChat(valor.image);
  if (!image) return null;
  return { kind, label, image };
}

const RESULTADOS = ['aplicado', 'recusado', 'vencido', 'falhou', 'desfeito'] as const;
const OPS = ['criar', 'alterar', 'mover', 'excluir'] as const;

const FACES = ['norte', 'sul', 'leste', 'oeste'] as const;

function lerLugar(valor: unknown): ChatPedidoDetalhe['lugar'] {
  if (!isRecord(valor)) return undefined;
  const texto = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 80) : '');
  const ambiente = texto(valor.ambiente);
  const pavimento = texto(valor.pavimento);
  const parede = FACES.find((f) => f === valor.parede);
  const lugar = { ...(parede ? { parede } : {}), ...(ambiente ? { ambiente } : {}), ...(pavimento ? { pavimento } : {}) };
  return Object.keys(lugar).length > 0 ? lugar : undefined;
}

const curto = (v: unknown): string | number | undefined =>
  typeof v === 'string' ? v.slice(0, 80) : typeof v === 'number' && Number.isFinite(v) ? v : undefined;
const finito = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);

function lerMudancas(valor: unknown): NonNullable<ChatPedidoDetalhe['medidas']> {
  return (Array.isArray(valor) ? valor.slice(0, 12) : []).flatMap((m: unknown) => {
    if (!isRecord(m)) return [];
    const campo = CHAT_CAMPOS_MUDANCA.find((c) => c === m.campo);
    if (!campo) return [];
    const de = curto(m.de);
    const para = curto(m.para);
    const canto = FACES.find((f) => f === m.canto);
    const leste = finito(m.leste);
    const norte = finito(m.norte);
    return [{
      campo,
      ...(de !== undefined ? { de } : {}),
      ...(para !== undefined ? { para } : {}),
      ...(canto ? { canto } : {}),
      ...(leste !== undefined ? { leste } : {}),
      ...(norte !== undefined ? { norte } : {}),
    }];
  });
}

function lerAlvos(valor: unknown): ChatPedidoDetalhe['alvos'] {
  if (!Array.isArray(valor)) return undefined;
  const alvos = valor.slice(0, 4).flatMap((alvo: unknown) => {
    if (!isRecord(alvo)) return [];
    const op = (['alterar', 'mover', 'excluir'] as const).find((o) => o === alvo.op);
    const tipo = CHAT_TIPOS_PEDIDO.find((t) => t === alvo.tipo);
    if (!op || !tipo) return [];
    const lugar = lerLugar(alvo.lugar);
    const nome = typeof alvo.nome === 'string' ? alvo.nome.trim().slice(0, 80) : '';
    const mudancas = lerMudancas(alvo.mudancas);
    const item = typeof alvo.item === 'string' ? alvo.item.trim().slice(0, 80) : '';
    return [{ op, tipo, ...(item ? { item } : {}), ...(nome ? { nome } : {}), ...(lugar ? { lugar } : {}), ...(mudancas.length ? { mudancas } : {}) }];
  });
  return alvos.length ? alvos : undefined;
}

function lerDetalhe(valor: unknown): ChatPedidoDetalhe | undefined {
  if (!isRecord(valor) || !Array.isArray(valor.itens)) return undefined;
  const itens = valor.itens.slice(0, 60).flatMap((item: unknown) => {
    if (!isRecord(item) || typeof item.n !== 'number' || !Number.isInteger(item.n) || item.n < 1) return [];
    const op = OPS.find((o) => o === item.op);
    const tipo = CHAT_TIPOS_PEDIDO.find((t) => t === item.tipo);
    return op && tipo ? [{ op, tipo, n: item.n }] : [];
  });
  if (itens.length === 0) return undefined;
  const nome = typeof valor.nome === 'string' ? valor.nome.trim().slice(0, 80) : '';
  const lugar = lerLugar(valor.lugar);
  const alvos = lerAlvos(valor.alvos);
  const medidas = lerMudancas(valor.medidas);
  return { ...(nome ? { nome } : {}), ...(lugar ? { lugar } : {}), itens, ...(alvos ? { alvos } : {}), ...(medidas.length ? { medidas } : {}) };
}

/** Valida o `data` do evento; formato desconhecido é ignorado (nunca derruba o painel). */
export function parseChatEvent(data: unknown): ChatEvent | null {
  if (!isRecord(data) || typeof data.threadId !== 'string' || data.threadId.length === 0) return null;
  const threadId = data.threadId.slice(0, 128);
  if (data.type === 'delta' && typeof data.text === 'string') return { type: 'delta', threadId, text: data.text };
  if (data.type === 'done') return { type: 'done', threadId };
  if (data.type === 'error' && typeof data.message === 'string') {
    return { type: 'error', threadId, message: data.message.slice(0, 500) };
  }
  if (data.type === 'proposal') {
    if (typeof data.proposalId !== 'string' || !data.proposalId.trim()) return null;
    const title = typeof data.title === 'string' ? data.title.trim().slice(0, 160) : '';
    const summary = typeof data.summary === 'string' ? data.summary.trim().slice(0, 500) : '';
    const detalhe = lerDetalhe(data.detalhe);
    return { type: 'proposal', threadId, proposalId: data.proposalId.trim().slice(0, 64), title, summary, ...(detalhe ? { detalhe } : {}) };
  }
  if (data.type === 'proposalEnd') {
    const resultado = RESULTADOS.find((r) => r === data.resultado);
    if (!resultado || typeof data.proposalId !== 'string' || !data.proposalId) return null;
    const detalhe = lerDetalhe(data.detalhe);
    return {
      type: 'proposalEnd',
      threadId,
      proposalId: data.proposalId.slice(0, 64),
      resultado,
      title: typeof data.title === 'string' ? data.title.slice(0, 160) : '',
      summary: typeof data.summary === 'string' ? data.summary.slice(0, 500) : '',
      ...(detalhe ? { detalhe } : {}),
    };
  }
  if (data.type === 'applied') {
    return typeof data.count === 'number' && Number.isInteger(data.count) && data.count > 0
      ? { type: 'applied', threadId, count: Math.min(data.count, 1000) }
      : null;
  }
  if (data.type === 'tool') {
    const ferramenta = lerFerramenta(data);
    return ferramenta ? { type: 'tool', threadId, ...ferramenta } : null;
  }
  if (data.type === 'critic') {
    const rodada =
      isRecord(data.report) && typeof data.report.rodada === 'number' && Number.isInteger(data.report.rodada)
        ? data.report.rodada
        : undefined;
    const report = normalizarRelatorioCritico(data.report, rodada);
    return report ? { type: 'critic', threadId, report } : null;
  }
  if (data.type === 'fluxograma') {
    const proposta = data.proposta;
    if (!isRecord(proposta) || !isRecord(proposta.grafo)) return null;
    if (!Array.isArray(proposta.grafo.ambientes) || !Array.isArray(proposta.grafo.ligacoes)) return null;
    if (proposta.tipo !== 'casa' && proposta.tipo !== 'sobrado') return null;
    return { type: 'fluxograma', threadId, proposta: proposta as unknown as Extract<ChatEvent, { type: 'fluxograma' }>['proposta'] };
  }
  if (data.type === 'visual') {
    if (!Array.isArray(data.captures)) return null;
    const captures = data.captures
      .slice(0, CHAT_LIMITS.maxImages)
      .map(lerCapturaVisual)
      .filter((c): c is ChatVisualCapture => c !== null);
    return captures.length > 0 ? { type: 'visual', threadId, captures } : null;
  }
  return parseEventoMovel(data, threadId);
}

function lerProvedor(v: unknown, metodo: string): ChatConfigureResult {
  if (!isRecord(v) || typeof v.configured !== 'boolean' || typeof v.model !== 'string') {
    throw new Error(`O bridge respondeu "${metodo}" num formato inesperado.`);
  }
  return {
    configured: v.configured,
    model: v.model.slice(0, 120),
    ...(typeof v.host === 'string' ? { host: v.host.slice(0, 200) } : {}),
    ...(typeof v.baseUrl === 'string' ? { baseUrl: v.baseUrl.slice(0, 500) } : {}),
    ...(typeof v.keyOnBridge === 'boolean' ? { keyOnBridge: v.keyOnBridge } : {}),
    ...(typeof v.provider === 'string' ? { provider: v.provider.slice(0, 80) } : {}),
    ...(typeof v.confirmBeforeApply === 'boolean' ? { confirmBeforeApply: v.confirmBeforeApply } : {}),
    ...(typeof v.vision === 'boolean' ? { vision: v.vision } : {}),
    ...(typeof v.webSearchSupported === 'boolean' ? { webSearchSupported: v.webSearchSupported } : {}),
    ...(typeof v.webSearchDocUrl === 'string' ? { webSearchDocUrl: v.webSearchDocUrl.slice(0, 300) } : {}),
    ...(typeof v.confirmStages === 'boolean' ? { confirmStages: v.confirmStages } : {}),
    ...(typeof v.webSearchEnabled === 'boolean' ? { webSearchEnabled: v.webSearchEnabled } : {}),
    ...(typeof v.separateReviewEnabled === 'boolean' ? { separateReviewEnabled: v.separateReviewEnabled } : {}),
  };
}

/** Detectar o provedor testa vários hosts em sequência: o `chat.models` ganha mais tempo que o RPC comum. */
const TEMPO_MODELOS_MS = 60_000;

export function createChatTransport(agent: ChatAgent): ChatTransport {
  return {
    async info() {
      return lerProvedor(await agent.request('chat.info'), 'chat.info');
    },
    async configure(request) {
      const baseUrl = request.baseUrl.trim();
      const model = request.model.trim();
      if (!/^https?:\/\//.test(baseUrl) || baseUrl.length > 500) {
        throw new Error('Informe a URL base do provedor (http:// ou https://).');
      }
      if (!model) throw new Error('Informe o modelo do provedor.');
      const apiKey = request.apiKey?.trim();
      return lerProvedor(
        await agent.request('chat.configure', { baseUrl, model, ...(apiKey ? { apiKey } : {}) }),
        'chat.configure',
      );
    },
    async models(request) {
      const baseUrl = request.baseUrl?.trim();
      if (baseUrl !== undefined && baseUrl !== '' && (!/^https?:\/\//.test(baseUrl) || baseUrl.length > 500)) {
        throw new Error('Informe a URL base do provedor (http:// ou https://) para buscar os modelos.');
      }
      const apiKey = request.apiKey?.trim();
      const resposta = await agent.request(
        'chat.models',
        { ...(baseUrl ? { baseUrl } : {}), ...(apiKey ? { apiKey } : {}) },
        TEMPO_MODELOS_MS,
      );
      if (!isRecord(resposta) || !Array.isArray(resposta.models)) {
        throw new Error('O bridge respondeu "chat.models" num formato inesperado.');
      }
      const models = normalizarModelos(resposta.models);
      if (models.length === 0 && resposta.models.length > 0) {
        throw new Error('O bridge respondeu "chat.models" sem nenhum modelo válido.');
      }
      return {
        models,
        ...(typeof resposta.baseUrl === 'string' ? { baseUrl: resposta.baseUrl.slice(0, 500) } : {}),
        ...(typeof resposta.provider === 'string' ? { provider: resposta.provider.slice(0, 80) } : {}),
      };
    },
    async send(request) {
      const threadId = request.threadId.trim();
      const projectId = request.projectId.trim();
      if (!threadId || !projectId) throw new Error('Thread ou projeto vazio: o chat não pode enviar.');
      const resposta = await agent.request('chat.send', {
        threadId,
        projectId,
        messages: fitChatHistory(request.messages),
        ...(request.referencias ? { referencias: request.referencias } : {}),
      });
      if (!isRecord(resposta) || typeof resposta.threadId !== 'string' || !resposta.threadId) {
        throw new Error('O bridge aceitou "chat.send" mas não devolveu o threadId.');
      }
      return { threadId: resposta.threadId.slice(0, 128) };
    },
    async cancel(threadId) {
      const id = threadId.trim();
      if (!id) return;
      await agent.request('chat.cancel', { threadId: id });
    },
    async policy(confirmBeforeApply) {
      return lerProvedor(await agent.request('chat.policy', { confirmBeforeApply }), 'chat.policy');
    },
    async visual(conferirVisualmente) {
      await agent.request('chat.visual', { conferirVisualmente });
    },
    async movelPrefs(prefs) {
      await agent.request('chat.movelPrefs', prefs as Record<string, unknown>);
    },
    async stageDecide(stageId, decisao) {
      await agent.request('chat.stageDecide', { stageId, ...decisao });
    },
    async searchConsentDecide(consentId, aceitar) {
      await agent.request('chat.searchConsentDecide', { consentId, aceitar });
    },
    async refinoDecide(threadId, acao) {
      await agent.request('chat.refinoDecide', { threadId, acao });
    },
    async setReferencias(threadId, card) {
      await agent.request('chat.referencias', { threadId, card });
    },
    async decide(proposalId, apply) {
      const id = proposalId.trim();
      if (!id) return;
      const r = await agent.request('chat.decide', { proposalId: id, apply });
      // Cartão que já venceu (ou cujo pedido foi cancelado): clicar em Aplicar não pode parecer que gravou.
      if (apply && isRecord(r) && r.decided === false) {
        throw new Error('Este pedido já tinha vencido e nada foi alterado. Peça de novo ao assistente.');
      }
    },
    async undo() {
      const r = await agent.request('chat.undo', {});
      if (!isRecord(r) || typeof r.ok !== 'boolean') throw new Error('O bridge respondeu "chat.undo" num formato inesperado.');
      if (r.ok) return { ok: true, rev: typeof r.rev === 'number' ? r.rev : 0 };
      const code = r.code === 'undo_not_mine' ? 'undo_not_mine' : 'empty';
      return { ok: false, code, message: typeof r.message === 'string' ? r.message.slice(0, 300) : 'Nada para desfazer.' };
    },
    onEvent(listener) {
      return agent.subscribe((event, data) => {
        if (event !== CHAT_EVENT_METHOD) return;
        const parsed = parseChatEvent(data);
        if (parsed) listener(parsed);
      });
    },
  };
}
