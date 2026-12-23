/**
 * Estado do painel de chat (Zustand).
 *
 * Um projeto tem VÁRIAS sessões (threads); a aberta vive na memória + persistência e a lista é só leitura do que está
 * guardado para ESTE projeto (nunca de outro). O transporte é o WS do bridge. Eventos de outra thread são ignorados. O histórico enviado já sai truncado por `fitChatHistory` (contrato congelado).
 */

import { ultimoPasso } from './passos.ts';
import { create, type StoreApi, type UseBoundStore } from 'zustand';
import { newId } from '@hestia/model';
import { createChatTransport, type ChatTransport } from './client.ts';
import { emAppDesktop } from './nativo/portaTauri.ts';
import { createChatPersistence } from './persistence.ts';
import { baixarMarkdown, threadToMarkdown } from './exportar.ts';
import { aplicarFerramenta } from './ferramentas.ts';
import { CONVERSA_ZERADA, juntarSessoes, resumoDe, semPlaceholderVazio, tituloDe } from './sessoes.ts';
import { criarAcoesDeSessao } from './sessoesStore.ts';
import { criarAcoesDeModelos } from './modelosStore.ts';
import type { ChatState, ChatStoreOptions } from './storeTypes.ts';

export type { ChatSessaoResumo } from './sessoes.ts';
export type { ChatState, ChatStoreOptions } from './storeTypes.ts';
import {
  CHAT_LIMITS,
  fitChatHistory,
  type ChatEvent,
  type ChatMessage,
  type ChatThread,
} from './types.ts';
import {
  armazenamentoDePrefs, lerConferirVisual, lerConfirmarAntes, lerLarguraPainel, lerProvedor, salvarConferirVisual,
  salvarConfirmarAntes, salvarLarguraPainel, salvarProvedor,
} from './prefs.ts';
import { aplicarEventoVisual } from './conferenciaVisual.ts';
import { clampLarguraChat } from './layoutPainel.ts';
import type { AgentClient } from '../session/wsClient.ts';

const mensagemDe = (erro: unknown): string => (erro instanceof Error ? erro.message : String(erro)).slice(0, 300);

export function createChatStore(options: ChatStoreOptions = {}): UseBoundStore<StoreApi<ChatState>> {
  const persistencia = options.persistence ?? createChatPersistence();
  const prefs = options.prefs !== undefined ? options.prefs : armazenamentoDePrefs();
  const lembrado = lerProvedor(prefs);
  const agora = options.now ?? (() => Date.now());
  const criarId = options.createId ?? newId;
  let transporte: ChatTransport | null = null;
  let cancelarEventos: (() => void) | null = null;
  /** No app instalado o chat fala direto com o provedor; a ponte do assistente externo é um canal à parte. */
  let externo: ChatTransport | null = null;
  let cancelarExterno: (() => void) | null = null;
  let geracao = 0;
  /** Id devolvido pelo bridge no `chat.send`; os eventos dele podem chegar antes da resposta. */
  let remoto: string | null = null;

  const novaThread = (projectId: string): ChatThread => ({
    id: criarId('chat'),
    projectId,
    title: 'Conversa',
    messages: [],
    updatedAt: agora(),
  });

  const cartaoDe = (evento: Extract<ChatEvent, { type: 'proposal' }>) => ({
    proposalId: evento.proposalId,
    title: evento.title,
    summary: evento.summary,
    ...(evento.detalhe ? { detalhe: evento.detalhe } : {}),
  });

  const loja = create<ChatState>((set, get) => {
    const gravar = (thread: ChatThread): void => {
      set({ thread, sessoes: juntarSessoes(get().sessoes, thread) });
      if (thread.messages.length > 0) void persistencia.save(thread).catch(() => undefined);
    };

    const trocarMensagens = (thread: ChatThread, messages: readonly ChatMessage[], salvar: boolean): void => {
      const atualizada: ChatThread = { ...thread, messages, updatedAt: agora() };
      if (salvar) gravar(atualizada);
      else set({ thread: atualizada });
    };

    const cancelarEmCurso = (): void => {
      const atual = get();
      if (!atual.streaming) return;
      const id = remoto ?? atual.thread?.id;
      if (transporte && id) void transporte.cancel(id).catch(() => undefined);
    };

    const registrarFim = (evento: Extract<ChatEvent, { type: 'proposalEnd' }>): void => {
      const { proposalId, resultado, title, summary, detalhe } = evento;
      const item = { proposalId, resultado, title, summary, ...(detalhe ? { detalhe } : {}), at: agora(), ...(resultado === 'aplicado' && ultimoPasso() ? { passo: ultimoPasso()! } : {}) };
      const { proposta, propostaExterna, atividadeExterna } = get();
      set({
        atividadeExterna: [...atividadeExterna, item].slice(-50),
        ...(proposta?.proposalId === proposalId ? { proposta: null } : {}),
        ...(propostaExterna?.proposalId === proposalId ? { propostaExterna: null } : {}),
        ...(resultado === 'vencido' ? { avisoVencido: item } : {}),
      });
    };

    const aplicarEvento = (evento: ChatEvent): void => {
      const { thread, streaming } = get();
      // Cartão de confirmação de escrita externa (agente MCP) chega com o id da sessão do agente: vale para o app e
      // abre o painel para a pessoa ver, mesmo sem stream de conversa ativo.
      if (evento.type === 'proposal') {
        set({ proposta: cartaoDe(evento), painelAberto: true });
        return;
      }
      if (evento.type === 'proposalEnd') {
        registrarFim(evento);
        return;
      }
      if (!thread) return;
      if (evento.threadId !== (remoto ?? thread.id)) return;
      if (evento.type === 'delta') {
        if (!streaming) return;
        let indice = -1;
        for (let i = thread.messages.length - 1; i >= 0; i--) {
          if (thread.messages[i]?.role === 'assistant') {
            indice = i;
            break;
          }
        }
        const alvo = indice >= 0 ? thread.messages[indice] : undefined;
        if (!alvo) return;
        const texto = (alvo.text + evento.text).slice(0, CHAT_LIMITS.maxReplyChars);
        const messages = thread.messages.map((m, i) => (i === indice ? { ...m, text: texto } : m));
        trocarMensagens(thread, messages, false);
        return;
      }
      // Fora da resposta atual (depois de parar/concluir) o status de ferramenta não interessa mais.
      if (evento.type === 'tool') {
        if (!streaming) return;
        set({ tools: aplicarFerramenta(get().tools, evento, agora()) });
        return;
      }
      if (evento.type === 'applied') {
        set({ pedidoAplicado: evento.count, avisoDesfazer: null });
        return;
      }
      if (evento.type === 'critic') {
        set({ critico: evento.report });
        return;
      }
      if (evento.type === 'fluxograma') {
        set({ fluxograma: { proposta: evento.proposta } });
        return;
      }
      if (evento.type === 'visual') { aplicarEventoVisual(evento, streaming, thread, trocarMensagens); return; }
      if (evento.type === 'done') {
        remoto = null;
        set({ streaming: false, tools: [], proposta: null });
        gravar({ ...(get().thread ?? thread), updatedAt: agora() });
        return;
      }
      remoto = null;
      const messages = thread.messages.filter((m) => !(m.role === 'assistant' && m.text === ''));
      set({ streaming: false, tools: [], proposta: null, error: evento.message.slice(0, 300) || 'O bridge devolveu um erro.' });
      gravar({ ...thread, messages, updatedAt: agora() });
    };

    const anexar = (novo: ChatTransport | null): void => {
      cancelarEventos?.();
      cancelarEventos = null;
      transporte = novo;
      // Outro transporte (ou nenhum) é outro provedor: o catálogo antigo não vale mais.
      get().limparModelos();
      if (!novo) {
        remoto = null;
        set({ modoNativo: false, info: null, infoError: null, infoLoading: false, tools: [], proposta: null, fluxograma: null });
        if (get().streaming) {
          const t = get().thread;
          if (t) {
            const messages = semPlaceholderVazio(t.messages);
            const atualizada = { ...t, messages, updatedAt: agora() };
            set({ streaming: false, error: 'Conexão com o bridge encerrada; a resposta parou.', thread: atualizada, sessoes: juntarSessoes(get().sessoes, atualizada) });
            if (messages.length > 0) void persistencia.save(atualizada).catch(() => undefined);
          } else {
            set({ streaming: false, error: 'Conexão com o bridge encerrada; a resposta parou.' });
          }
        }
        return;
      }
      set({ modoNativo: novo.nativo === true });
      cancelarEventos = novo.onEvent(aplicarEvento);
      // O bridge guarda a política só em memória: reenvia a escolha do painel a cada conexão.
      void novo.policy(get().confirmarAntes).catch(() => undefined);
      void novo.visual?.(get().conferirVisual).catch(() => undefined);
      void get().refreshInfo();
    };

    const vincularAgenteExterno = (novo: ChatTransport | null): void => {
      cancelarExterno?.();
      cancelarExterno = null;
      externo = novo;
      set({ propostaExterna: null });
      if (!novo) return;
      cancelarExterno = novo.onEvent((evento) => {
        // O assistente externo pede confirmação para gravar: sem este cartão o pedido dele fica parado até vencer.
        if (evento.type === 'proposalEnd') registrarFim(evento);
        if (evento.type !== 'proposal') return;
        set({ propostaExterna: cartaoDe(evento), avisoVencido: null, painelAberto: true });
      });
      void novo.policy(get().confirmarAntes).catch(() => undefined);
    };

    const acoesDeSessao = criarAcoesDeSessao<ChatState>({
      get,
      set,
      persistencia,
      novaThread,
      zerarConversa: () => CONVERSA_ZERADA,
      // Troca a conversa aberta: para a resposta em curso e invalida carregamentos antigos; devolve a geração nova.
      interromper: () => {
        cancelarEmCurso();
        remoto = null;
        return ++geracao;
      },
      geracaoAtual: () => geracao,
    });

    const acoesDeModelos = criarAcoesDeModelos({ get, set, transporte: () => transporte });

    return {
      projectId: null,
      thread: null,
      sessoes: [],
      streaming: false,
      error: null,
      info: null,
      infoError: null,
      infoLoading: false,
      modoNativo: false,
      painelAberto: false,
      larguraPainel: lerLarguraPainel(prefs),
      configOpen: false,
      saving: false,
      configError: null,
      configBaseUrl: lembrado?.baseUrl ?? '',
      configModel: lembrado?.model ?? '',
      tools: [],
      confirmarAntes: lerConfirmarAntes(prefs),
      conferirVisual: lerConferirVisual(prefs),
      proposta: null,
      propostaExterna: null,
      atividadeExterna: [],
      avisoVencido: null,
      dispensarAvisoVencido: () => { set({ avisoVencido: null }); },
      fluxograma: null,
      pedidoAplicado: 0,
      desfazendo: false,
      avisoDesfazer: null,
      critico: null,
      limparCritico: () => { set({ critico: null }); },
      definirConfirmar(valor) {
        set({ confirmarAntes: valor }); salvarConfirmarAntes(prefs, valor);
        void transporte?.policy(valor).catch((erro: unknown) => set({ error: mensagemDe(erro) }));
        void externo?.policy(valor).catch((erro: unknown) => set({ error: mensagemDe(erro) }));
      },
      definirConferirVisual(valor) {
        set({ conferirVisual: valor }); salvarConferirVisual(prefs, valor);
        void transporte?.visual?.(valor).catch((erro: unknown) => set({ error: mensagemDe(erro) }));
      },
      async decidir(aplicar) {
        const { proposta, propostaExterna } = get();
        if (!proposta && propostaExterna) {
          set({ propostaExterna: null });
          try {
            await externo?.decide(propostaExterna.proposalId, aplicar);
          } catch (erro) {
            set({ error: mensagemDe(erro) });
          }
          return;
        }
        if (!proposta || !transporte) return;
        set({ proposta: null });
        try {
          await transporte.decide(proposta.proposalId, aplicar);
        } catch (erro) {
          set({ error: mensagemDe(erro) });
        }
      },
      aprovarFluxograma: async (mensagem) => { set({ fluxograma: null }); await get().send(mensagem); },
      ajustarFluxograma: async (mensagem) => { set({ fluxograma: null }); await get().send(mensagem); },
      cancelarFluxograma: () => { set({ fluxograma: null }); },
      async desfazerPedido() {
        const atual = transporte;
        if (!atual || get().pedidoAplicado <= 0 || get().desfazendo) return;
        set({ desfazendo: true, avisoDesfazer: null });
        try {
          const r = await atual.undo();
          if (transporte !== atual) return;
          if (r.ok) set({ desfazendo: false, pedidoAplicado: 0, avisoDesfazer: 'Pedido desfeito.' });
          else set({ desfazendo: false, avisoDesfazer: r.message });
        } catch (erro) {
          if (transporte === atual) set({ desfazendo: false, avisoDesfazer: mensagemDe(erro) });
        }
      },
      modelos: [],
      buscandoModelos: false,
      erroModelos: null,
      modelosBaseUrl: null,
      modelosProvedor: null,
      setTransport: anexar,
      vincularAgenteExterno,
      abrirPainel() {
        set({ painelAberto: true, ...(get().info?.configured === false ? { configOpen: true, configError: null } : {}) });
      },
      fecharPainel() {
        set({ painelAberto: false });
      },
      alternarPainel() {
        if (get().painelAberto) get().fecharPainel();
        else get().abrirPainel();
      },
      definirLarguraPainel(px, salvar = true) {
        const clamped = clampLarguraChat(px);
        set({ larguraPainel: clamped });
        if (salvar) salvarLarguraPainel(prefs, clamped);
      },
      openConfig() {
        set({ configOpen: true, configError: null });
      },
      closeConfig() {
        set({ configOpen: false, configError: null });
      },
      async configurar(request) {
        const atual = transporte;
        if (!atual) {
          set({ configOpen: true, saving: false, configError: 'Conecte o bridge em loopback para configurar o provedor.' });
          return false;
        }
        const baseDoCatalogo = get().modelosBaseUrl;
        set({ saving: true, configError: null });
        try {
          const info = await atual.configure(request);
          if (transporte !== atual) return false;
          const baseUrl = request.baseUrl.trim();
          set({
            info,
            saving: false,
            configError: null,
            configOpen: !info.configured,
            configBaseUrl: baseUrl,
            configModel: info.model,
          });
          // Outra base é outro catálogo: some com a lista antiga (a chave fica fora disso).
          if (baseDoCatalogo !== null && baseDoCatalogo !== baseUrl) get().limparModelos();
          if (info.configured) salvarProvedor(prefs, { baseUrl, model: info.model });
          return info.configured;
        } catch (erro) {
          if (transporte === atual) set({ saving: false, configOpen: true, configError: mensagemDe(erro) });
          return false;
        }
      },
      async esquecerChave() {
        const atual = transporte;
        if (!atual?.esquecerChave) return;
        set({ saving: true, configError: null });
        try {
          const info = await atual.esquecerChave();
          if (transporte !== atual) return;
          get().limparModelos();
          set({ info, saving: false, configError: null, configOpen: true });
        } catch (erro) {
          if (transporte === atual) set({ saving: false, configError: mensagemDe(erro) });
        }
      },
      ...acoesDeModelos,
      async load(projectId) {
        cancelarEmCurso();
        const minha = ++geracao;
        remoto = null;
        set({
          projectId,
          thread: null,
          sessoes: [],
          ...CONVERSA_ZERADA,
          info: null,
          infoError: null,
          infoLoading: false,
        });
        let guardadas: ChatThread[] = [];
        try {
          guardadas = await persistencia.list(projectId);
        } catch {
          guardadas = [];
        }
        if (minha !== geracao) return;
        // Só entram sessões deste projeto (a persistência já filtra; a checagem aqui é um cinto a mais).
        guardadas = guardadas
          .map((t) => ({ ...t, messages: semPlaceholderVazio(t.messages) }))
          .filter((t) => t.projectId === projectId && t.messages.length > 0);
        const aberta = guardadas[0] ?? novaThread(projectId);
        set({ thread: aberta, sessoes: guardadas.map(resumoDe) });
        void get().refreshInfo();
      },
      ...acoesDeSessao,
      async refreshInfo() {
        const atual = transporte;
        if (!atual) {
          set({ info: null, infoLoading: false, infoError: null });
          return;
        }
        set({ infoLoading: true });
        try {
          const info = await atual.info();
          if (transporte !== atual) return;
          set({
            info,
            infoError: null,
            infoLoading: false,
            ...(info.configured ? {} : { configOpen: true }),
            configModel: info.model || get().configModel,
          });
        } catch (erro) {
          if (transporte !== atual) return;
          set({ info: null, infoError: mensagemDe(erro), infoLoading: false });
        }
      },
      async send(texto) {
        const limpo = texto.replace(/\r\n?/g, '\n').slice(0, CHAT_LIMITS.maxMessageChars);
        if (!limpo.trim()) return;
        const { thread, projectId, streaming } = get();
        if (!thread || !projectId) {
          set({ error: 'Abra um projeto para conversar.' });
          return;
        }
        if (streaming) return;
        if (!transporte) {
          set({ error: 'Conecte o bridge em loopback para enviar.' });
          return;
        }
        const agoraMs = agora();
        const usuario: ChatMessage = { id: criarId('msg'), role: 'user', text: limpo, at: agoraMs };
        const assistente: ChatMessage = { id: criarId('msg'), role: 'assistant', text: '', at: agoraMs };
        const historico = fitChatHistory([...thread.messages, usuario]);
        const comMensagens: ChatThread = {
          ...thread,
          title: thread.messages.length === 0 ? tituloDe(limpo) : thread.title,
          messages: [...thread.messages, usuario, assistente],
          updatedAt: agoraMs,
        };
        remoto = null;
        set({ thread: comMensagens, sessoes: juntarSessoes(get().sessoes, comMensagens), streaming: true, error: null, tools: [], proposta: null, fluxograma: null, pedidoAplicado: 0, avisoDesfazer: null, critico: null });
        void persistencia.save({ ...comMensagens, messages: [...thread.messages, usuario] }).catch(() => undefined);
        try {
          const resposta = await transporte.send({ threadId: thread.id, projectId, messages: historico });
          if (get().thread?.id === thread.id) remoto = resposta.threadId;
        } catch (erro) {
          const atual = get().thread;
          if (atual && atual.id === thread.id) {
            const messages = atual.messages.filter((m) => !(m.id === assistente.id && m.text === ''));
            set({ streaming: false, error: mensagemDe(erro), tools: [] });
            gravar({ ...atual, messages, updatedAt: agora() });
          }
          remoto = null;
        }
      },
      async stop() {
        const { thread, streaming } = get();
        if (!thread || !streaming) return;
        const id = remoto ?? thread.id;
        remoto = null;
        // O que já estava em execução não vai terminar: some com o status "running" (o "done" fica como histórico).
        set({ streaming: false, proposta: null, fluxograma: null, tools: get().tools.filter((f) => f.status !== 'running') });
        gravar({ ...thread, messages: semPlaceholderVazio(thread.messages), updatedAt: agora() });
        if (!transporte) return;
        try {
          await transporte.cancel(id);
        } catch (erro) {
          set({ error: mensagemDe(erro) });
        }
      },
      async clear() {
        const { projectId, thread, streaming } = get();
        if (!projectId) return;
        if (streaming) await get().stop();
        const nova = novaThread(projectId);
        remoto = null;
        ++geracao;
        const resto = get().sessoes.filter((r) => r.id !== thread?.id);
        set({ thread: nova, sessoes: resto, streaming: false, error: null, tools: [], proposta: null, fluxograma: null, pedidoAplicado: 0, avisoDesfazer: null, critico: null });
        if (!thread) return;
        try {
          await persistencia.remove(projectId, thread.id);
        } catch {
          // Sem armazenamento, limpar é só trocar a thread em memória.
        }
      },
      exportar() {
        const thread = get().thread;
        if (thread) baixarMarkdown(thread);
      },
      markdown() {
        const thread = get().thread;
        return thread ? threadToMarkdown(thread) : '';
      },
    };
  });

  loja.getState().setTransport(options.transport ?? null);
  return loja;
}

/** Store padrão do app (uma instância; o painel lê daqui). */
export const useChat = createChatStore();

/** Liga/desliga o transporte do chat ao cliente WS ativo (o painel chama ao conectar). */
export function bindChatAgent(agent: AgentClient | null): void {
  const canal = agent ? createChatTransport(agent) : null;
  // No app instalado o transporte nativo (chave no cofre) nunca é trocado nem derrubado pela ponte.
  if (emAppDesktop()) useChat.getState().vincularAgenteExterno(canal);
  else useChat.getState().setTransport(canal);
}
