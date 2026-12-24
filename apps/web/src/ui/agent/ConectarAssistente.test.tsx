import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { useChat } from '../../chat/store.ts';
import { I18N, useI18n } from '../../editor/i18n.ts';
import { useAssistenteLocal } from '../../session/assistenteLocal.ts';
import { useAgentUi } from '../../session/store.ts';
import {
  carregarHistoricoAssistente,
  registrarConexaoAssistente,
  registrarPedidoAssistente,
  useHistoricoAssistente,
} from '../../session/historicoAssistente.ts';
import { ConectarAssistente } from './ConectarAssistente.tsx';
import { OpcoesIA } from './OpcoesIA.tsx';

vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) =>
    real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
  return { ...real, useSyncExternalStore: vivo, default: { ...real, useSyncExternalStore: vivo } };
});

const reactReal = createRequire(import.meta.url)('react') as typeof React;
const usarSyncOriginal = reactReal.useSyncExternalStore;

beforeAll(() => {
  reactReal.useSyncExternalStore = ((subscribe: never, getSnapshot: never) =>
    usarSyncOriginal(subscribe, getSnapshot, getSnapshot)) as typeof React.useSyncExternalStore;
});

afterAll(() => {
  reactReal.useSyncExternalStore = usarSyncOriginal;
});

const CHAT_INICIAL = useChat.getState();
const AGENTE_INICIAL = useAgentUi.getState();
const ASSISTENTE_INICIAL = useAssistenteLocal.getState();
const IDIOMAS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
const CHAVES = [
  'ia_assistente_titulo',
  'ia_assistente_dica',
  'ia_assistente_conectar',
  'ia_assistente_estado',
  'ia_assistente_aguardando',
  'ia_assistente_conectado',
  'ia_assistente_caiu',
  'ia_assistente_caiu_desde',
  'ia_assistente_copiar',
  'ia_assistente_copiado',
  'ia_assistente_desligar',
  'ia_assistente_config_aria',
  'ia_assistente_erro_local',
  'ia_assistente_erro_gerar',
  'ia_assistente_erro_executavel',
] as const;

function limpar(): void {
  useI18n.setState({ lang: 'pt' });
  useHistoricoAssistente.setState({ conectou: false, ultimoPedido: null });
  useChat.setState({
    ...CHAT_INICIAL,
    info: null,
    infoError: null,
    infoLoading: false,
    modoNativo: false,
    painelAberto: false,
    configOpen: false,
    confirmarAntes: true,
    conferirVisual: true,
    thread: null,
    sessoes: [],
    streaming: false,
    error: null,
    tools: [],
    proposta: null,
    pedidoAplicado: 0,
    avisoDesfazer: null,
    critico: null,
  });
  useAgentUi.setState({ ...AGENTE_INICIAL, client: { status: 'idle', message: 'Desconectado.', url: null } });
  useAssistenteLocal.setState({ ...ASSISTENTE_INICIAL, ativo: false, conexao: null, erro: null, copiado: false });
}

beforeEach(limpar);
afterEach(() => {
  limpar();
  vi.unstubAllGlobals();
});

describe('Conectar assistente', () => {
  it('os textos novos existem nos sete idiomas, com o botão em português', () => {
    for (const lang of IDIOMAS) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const chave of CHAVES) expect(dic[chave]?.trim(), `${lang}.${chave}`).toBeTruthy();
    }
    expect((I18N.pt as unknown as Record<string, string>).ia_assistente_conectar).toBe('Conectar assistente');
    expect((I18N.en as unknown as Record<string, string>).ia_assistente_conectar).toBe('Connect assistant');
  });

  it('desligado mostra o botão "Conectar assistente"', () => {
    const html = renderToStaticMarkup(<ConectarAssistente />);
    expect(html).toContain('Conectar assistente');
    expect(html).toContain('Não precisa de chave de IA');
    expect(html).toContain('Clique em “Conectar assistente” e depois em “Copiar configuração”.');
    expect(html).not.toContain('HESTIA_AGENT_TOKEN');
    expect(html).not.toContain('Desligar');
  });

  it('ligado mostra estado, configuração pronta para copiar e o botão de desligar', () => {
    const token = 'c'.repeat(48);
    useAssistenteLocal.setState({ ativo: true, conexao: { port: 8791, token }, erro: null, copiado: false });
    useAgentUi.setState({ client: { status: 'ready', message: '', url: null } });
    const html = renderToStaticMarkup(<ConectarAssistente />);
    expect(html).toContain('Assistente conectado');
    expect(html).toContain('Copiar configuração');
    expect(html).toContain('Desligar');
    expect(html).toContain('HESTIA_AGENT_TOKEN');
    // O código não fica aberto na tela; o Copiar leva o valor completo (ver configuracaoAssistente).
    expect(html).not.toContain(token);
    expect(html).toContain('••••••••');
    expect(html).toContain('Cole na configuração de servidores MCP');
    expect(html).toContain('127.0.0.1');
    expect(html).not.toContain('Conectar assistente');
  });

  it('o estado distingue nunca conectou, conectado agora e desconectado com o último pedido', () => {
    const dados = new Map<string, string>();
    const guardado = {
      getItem: (k: string) => dados.get(k) ?? null,
      setItem: (k: string, v: string) => void dados.set(k, v),
      removeItem: (k: string) => void dados.delete(k),
    };
    const tela = (status: 'idle' | 'ready'): string => {
      useAgentUi.setState({ client: { status, message: '', url: null } });
      return renderToStaticMarkup(<ConectarAssistente />);
    };
    useAssistenteLocal.setState({ ativo: true, conexao: { port: 8791, token: 'd'.repeat(48) } });
    carregarHistoricoAssistente(guardado);
    expect(tela('idle')).toContain('Falta você');
    registrarConexaoAssistente();
    expect(tela('ready')).toContain('Assistente conectado');
    expect(tela('idle')).toContain('já conectou, mas agora está desconectado');
    registrarPedidoAssistente(new Date(2026, 11, 23, 19, 6).getTime());
    expect(tela('idle')).toContain('Último pedido: 23/12/2026 19:06');
    // Reabrir o programa não volta a "nunca conectou".
    useHistoricoAssistente.setState({ conectou: false, ultimoPedido: null });
    carregarHistoricoAssistente(guardado);
    expect(tela('idle')).toContain('Último pedido: 23/12/2026 19:06');
  });

  it('aparece também no programa instalado (Opções ▸ Inteligência artificial)', () => {
    vi.stubGlobal('__TAURI__', { core: { invoke: async () => undefined }, event: { listen: async () => () => undefined } });
    const html = renderToStaticMarkup(<OpcoesIA />);
    expect(html).toContain('Conectar assistente');
    expect(html).toContain('ia-assistente');
  });
});
