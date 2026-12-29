/**
 * Estado do painel de chat (Zustand).
 *
 * Um projeto tem VÁRIAS sessões (threads); a aberta vive na memória + persistência e a lista é só leitura do que está
 * guardado para ESTE projeto (nunca de outro). O transporte é o WS do bridge. Eventos de outra thread são ignorados. O histórico enviado já sai truncado por `fitChatHistory` (contrato congelado).
 */

import { cartaoDe, criarAgenteExterno } from './agenteExterno.ts';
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
import { criarAcoesDeConfiguracao } from './configStore.ts';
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
  armazenamentoDePrefs, lerConferirVisual, lerConfirmarAntes, lerLarguraPainel, lerMovelPrefs, lerProvedor, salvarConferirVisual,
  salvarConfirmarAntes, salvarLarguraPainel,
} from './prefs.ts';
import { aplicarEventoMovel, criarAcoesMovel, normalizarImagensEnvio } from './storeMovel.ts';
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
      if (aplicarEventoMovel(evento, get, set)) return;
      if (evento.type === 'done') {
        remoto = null;
        set({ streaming: false, tools: [], proposta: null });
        gravar({ ...(get().thread ?? thread), updatedAt: agora() });
        return;
      }
      if (evento.type !== 'error') return;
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
      void novo.movelPrefs?.(get().movelPrefs).catch(() => undefined);
      void get().refreshInfo();
    };

    const { registrarFim, vincularAgenteExterno, definirPoliticaExterna, decidirExterno } = criarAgenteExterno({ get, set, agora, mensagemDe });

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
      movelPrefs: lerMovelPrefs(prefs),
      referencias: null,
      etapaAtual: null,
      rodadasRefino: [],
      consentimentoBusca: null,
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
        definirPoliticaExterna(valor);
      },
      definirConferirVisual(valor) {
        set({ conferirVisual: valor }); salvarConferirVisual(prefs, valor);
        void transporte?.visual?.(valor).catch((erro: unknown) => set({ error: mensagemDe(erro) }));
      },
      ...criarAcoesMovel({ get, set, prefs, transporte: () => transporte, mensagemDe }),
      async decidir(aplicar) {
        const { proposta, propostaExterna } = get();
        if (!proposta && propostaExterna) return decidirExterno(propostaExterna.proposalId, aplicar);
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
      ...criarAcoesDeConfiguracao({ get, set, prefs, mensagemDe, transporte: () => transporte }),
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
      async send(texto, images) {
        const limpo = texto.replace(/\r\n?/g, '\n').slice(0, CHAT_LIMITS.maxMessageChars);
        const imgs = normalizarImagensEnvio(images);
        if (!limpo.trim() && !imgs) return;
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
        const usuario: ChatMessage = {
          id: criarId('msg'),
          role: 'user',
          text: limpo,
          at: agoraMs,
          ...(imgs ? { images: imgs } : {}),
        };
        const assistente: ChatMessage = { id: criarId('msg'), role: 'assistant', text: '', at: agoraMs };
        const historico = fitChatHistory([...thread.messages, usuario]);
        const comMensagens: ChatThread = {
          ...thread,
          title: thread.messages.length === 0 ? tituloDe(limpo || imgs?.[0]?.caption || 'Imagem') : thread.title,
          messages: [...thread.messages, usuario, assistente],
          updatedAt: agoraMs,
        };
        remoto = null;
        set({ thread: comMensagens, sessoes: juntarSessoes(get().sessoes, comMensagens), streaming: true, error: null, tools: [], proposta: null, fluxograma: null, pedidoAplicado: 0, avisoDesfazer: null, critico: null });
        void persistencia.save({ ...comMensagens, messages: [...thread.messages, usuario] }).catch(() => undefined);
        try {
          const resposta = await transporte.send({
            threadId: thread.id,
            projectId,
            messages: historico,
            ...(get().referencias ? { referencias: get().referencias } : {}),
          });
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
