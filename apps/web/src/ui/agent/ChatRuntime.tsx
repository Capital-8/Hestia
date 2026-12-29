/**
 * Ciclo de vida do chat no editor (0.2.9 · E2).
 *
 * Mantém transporte (nativo Tauri no app instalado; bridge WS opcional no navegador) e sincronia com o projeto aberto
 * mesmo quando o painel lateral está recolhido.
 */

import { useEffect, useRef, useSyncExternalStore } from 'react';
import { newId, pluginProjectUid } from '@hestia/model';
import { criarAutoConexao, lerParametrosConexaoDaUrl } from '../../chat/autoConnect.ts';
import { identidadeDoProjeto } from '../../chat/identidade.ts';
import { emAppDesktop } from '../../chat/nativo/portaTauri.ts';
import { criarTransporteNativo } from '../../chat/nativo/transporteNativo.ts';
import { bindChatAgent, useChat } from '../../chat/store.ts';
import { editor } from '../../editor/controller.ts';
import { agentClient, connectAgent, disconnectAgent, useAgentUi } from '../../session/store.ts';
import { conexaoAssistenteAtiva, restaurarAssistenteLocal } from '../../session/assistenteLocal.ts';
import { AGENT_DEFAULT_PORT } from '../../session/wsClient.ts';

const PAGINA = newId('pg');

export function identidadeAtual(): string {
  const projeto = editor.project;
  return identidadeDoProjeto(
    { pasta: editor.pastaNaBiblioteca, uid: projeto ? pluginProjectUid(projeto) : undefined, geracao: editor.geracaoDoProjeto },
    PAGINA,
  ).id;
}

function useIdentidadeDoProjeto(): string {
  return useSyncExternalStore(
    (cb) => {
      const a = editor.assinarIdentidade(cb);
      const b = editor.store.subscribe(cb);
      return () => {
        a();
        b();
      };
    },
    identidadeAtual,
  );
}

/** Grava `projectUid` no rascunho ao enviar a 1ª mensagem para preservar o histórico entre recargas. */
export function fixarIdentidade(): string {
  const projeto = editor.project;
  if (projeto && !editor.pastaNaBiblioteca && !pluginProjectUid(projeto)) {
    editor.store.execWithoutHistory({ type: 'ensurePluginProjectUid', uid: newId('prj') });
  }
  return identidadeAtual();
}

let autoConexaoTentada = false;

export function ChatRuntime(): null {
  const client = useAgentUi((s) => s.client);
  const autoConexao = useRef<ReturnType<typeof criarAutoConexao> | null>(null);
  const projectId = useIdentidadeDoProjeto();
  const anterior = useRef<{ readonly id: string; readonly geracao: number } | null>(null);
  const desktop = emAppDesktop();

  if (!autoConexao.current && !desktop) {
    autoConexao.current = criarAutoConexao({
      conectar: (port, tok) => connectAgent(port, tok),
      preencher: () => undefined,
      jaConectado: () => agentClient()?.state.status === 'ready',
    });
  }

  useEffect(() => {
    if (!desktop) return undefined;
    useChat.getState().setTransport(criarTransporteNativo());
    return () => useChat.getState().setTransport(null);
  }, [desktop]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // A conexão gerada pelo app (Conectar assistente) volta sozinha ao recarregar; o código está só na sessão.
    restaurarAssistenteLocal();
  }, []);

  useEffect(() => {
    if (desktop || typeof window === 'undefined' || autoConexaoTentada) return;
    autoConexaoTentada = true;
    if (conexaoAssistenteAtiva()) return;
    const urlParams = lerParametrosConexaoDaUrl(window.location.search, window.location.hostname);
    const search = urlParams.token
      ? window.location.search
      : import.meta.env.DEV
        ? `?token=dev-local-hestia-token&port=${urlParams.port ?? AGENT_DEFAULT_PORT}`
        : window.location.search;
    void autoConexao.current?.(search, window.location.hostname).catch(() => undefined);
  }, [desktop]);

  useEffect(() => {
    if (desktop || typeof window === 'undefined') return undefined;
    const fechar = (): void => disconnectAgent('Página recarregada.');
    window.addEventListener('pagehide', fechar);
    window.addEventListener('beforeunload', fechar);
    return () => {
      window.removeEventListener('pagehide', fechar);
      window.removeEventListener('beforeunload', fechar);
    };
  }, [desktop]);

  useEffect(() => {
    // Vale também no app instalado: é por aqui que chega o cartão de confirmação do assistente externo.
    bindChatAgent(client.status === 'ready' ? agentClient() : null);
    return () => bindChatAgent(null);
  }, [client.status]);

  useEffect(() => {
    const geracao = editor.geracaoDoProjeto;
    const ant = anterior.current;
    anterior.current = { id: projectId, geracao };
    const chat = useChat.getState();
    // `enviar()` já renomeou `chat.projectId` na mesma geração: não recarrega nem cancela o stream em andamento.
    if (ant && ant.geracao === geracao && chat.projectId === projectId && chat.thread) return;
    if (ant && ant.geracao === geracao && chat.projectId === ant.id && chat.thread && chat.thread.messages.length > 0) {
      chat.renomearProjeto(projectId);
      return;
    }
    void chat.load(projectId);
  }, [projectId]);

  return null;
}
