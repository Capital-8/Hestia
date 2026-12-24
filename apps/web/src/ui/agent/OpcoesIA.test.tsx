import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { criarAutoConexao, lerConexaoDaUrl } from '../../chat/autoConnect.ts';
import { useChat } from '../../chat/store.ts';
import { I18N, useI18n } from '../../editor/i18n.ts';
import { useUi } from '../../editor/state.ts';
import { useAgentUi } from '../../session/store.ts';
import { FileMenu } from '../FileMenu.tsx';
import { ChatPanel } from './ChatPanel.tsx';
import { OpcoesIA, abrirOpcoesIA } from './OpcoesIA.tsx';

// Os stores usam useSyncExternalStore: no SSR, o snapshot do cliente vale também no servidor para o estado preparado no teste aparecer.
vi.mock('react', async (importOriginal) => {
  const real = await importOriginal<typeof import('react')>();
  const vivo = ((subscribe: never, getSnapshot: never) => real.useSyncExternalStore(subscribe, getSnapshot, getSnapshot)) as typeof real.useSyncExternalStore;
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
const IDIOMAS = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
const CHAVES_IA = [
  'ia_opcoes_titulo',
  'ia_opcoes_estado',
  'ia_opcoes_conectado',
  'ia_opcoes_desconectado',
  'ia_opcoes_sem_chave',
  'ia_opcoes_provedor',
  'ia_opcoes_modelo',
  'ia_opcoes_testar',
  'ia_opcoes_testando',
  'ia_opcoes_desconectar',
  'ia_opcoes_confirmar',
  'ia_opcoes_confirmar_dica',
  'ia_opcoes_chat_desconectado',
  'ia_opcoes_abrir',
  'ia_opcoes_erro_porta',
  'ia_opcoes_erro_token',
] as const;

function limpar(): void {
  useI18n.setState({ lang: 'pt' });
  useChat.setState({
    ...CHAT_INICIAL,
    info: null,
    infoError: null,
    infoLoading: false,
    modoNativo: false,
    painelAberto: false,
    configOpen: false,
    saving: false,
    configError: null,
    modelos: [],
    buscandoModelos: false,
    erroModelos: null,
    modelosBaseUrl: null,
    modelosProvedor: null,
    confirmarAntes: true,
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
  useUi.setState({ fileMenu: false, fileMenuIA: false });
}

beforeEach(limpar);
afterEach(limpar);

describe('Opções ▸ Inteligência artificial', () => {
  it('o atalho abre Arquivo ▸ Opções já na subseção Inteligência artificial', () => {
    abrirOpcoesIA();
    expect(useUi.getState().fileMenu).toBe(true);
    expect(useUi.getState().fileMenuIA).toBe(true);
    const html = renderToStaticMarkup(<FileMenu />);
    expect(html).toContain('Opções');
    expect(html).toContain('Inteligência artificial');
    expect(html).toContain('Desconectado');
    expect(html).toContain('Porta do bridge');
    expect(html).toContain('Testar conexão');
  });

  it('desconectada mostra o estado e o formulário da porta/senha do bridge', () => {
    const html = renderToStaticMarkup(<OpcoesIA />);
    expect(html).toContain('Inteligência artificial');
    expect(html).toContain('Desconectado');
    expect(html).toContain('Porta do bridge');
    expect(html).toContain('Token do bridge (senha local)');
    expect(html).toContain('Testar conexão');
    expect(html).not.toContain('Chave da IA');
  });

  it('conectada mostra provedor, modelo, testar e desconectar, e o formulário do provedor', () => {
    useAgentUi.setState({ client: { status: 'ready', message: '', url: null } });
    useChat.setState({ info: { configured: true, model: 'modelo-teste', provider: 'provedor-teste' } });
    const html = renderToStaticMarkup(<OpcoesIA />);
    expect(html).toContain('Conectado');
    expect(html).toContain('provedor-teste');
    expect(html).toContain('modelo-teste');
    expect(html).toContain('Testar conexão');
    expect(html).toContain('Desconectar');
    expect(html).toContain('aria-label="Configurar o provedor"');
    expect(html).not.toContain('Porta do bridge');
  });

  it('liga e desliga "Confirmar antes de aplicar" no mesmo estado do chat', () => {
    expect(useChat.getState().confirmarAntes).toBe(true);
    let html = renderToStaticMarkup(<OpcoesIA />);
    expect(html).toMatch(/type="checkbox"[^>]*checked=""/);

    useChat.getState().definirConfirmar(false);
    expect(useChat.getState().confirmarAntes).toBe(false);
    html = renderToStaticMarkup(<OpcoesIA />);
    expect(html).not.toMatch(/type="checkbox"[^>]*checked=""/);

    useChat.getState().definirConfirmar(true);
    expect(useChat.getState().confirmarAntes).toBe(true);
    html = renderToStaticMarkup(<OpcoesIA />);
    expect(html).toMatch(/type="checkbox"[^>]*checked=""/);
  });

  it('os textos novos existem nos sete idiomas', () => {
    for (const lang of IDIOMAS) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const chave of CHAVES_IA) expect(dic[chave]?.trim(), `${lang}.${chave}`).toBeTruthy();
    }
    expect((I18N.pt as unknown as Record<string, string>).ia_opcoes_chat_desconectado).toBe(
      'Conecte a IA em Arquivo ▸ Opções ▸ Inteligência artificial',
    );
    expect((I18N.en as unknown as Record<string, string>).ia_opcoes_testar).toBe('Test connection');
  });

  it('a dica de confirmar chama o assistente de Arquiteto nos sete idiomas', () => {
    const nomes: Record<(typeof IDIOMAS)[number], string> = {
      pt: 'Arquiteto',
      en: 'Architect',
      es: 'Arquitecto',
      de: 'Architekt',
      fr: 'Architecte',
      it: 'Architetto',
      pl: 'Architekt',
    };
    const nomeAntigo = /\b(assistente|assistant|asistente|assistent|assistante|asystent)\b/i;
    for (const lang of IDIOMAS) {
      const dica = (I18N[lang] as unknown as Record<string, string>).ia_opcoes_confirmar_dica ?? '';
      expect(dica, lang).toContain(nomes[lang]);
      expect(dica, lang).not.toMatch(nomeAntigo);
    }
  });
});

describe('painel do chat sem o formulário', () => {
  it('desconectado mostra a mensagem curta e o botão para abrir as opções de IA', () => {
    const html = renderToStaticMarkup(<ChatPanel />);
    expect(html).toContain('Conecte a IA em Arquivo ▸ Opções ▸ Inteligência artificial');
    expect(html).toContain('Abrir opções de IA');
    expect(html).not.toContain('Porta do bridge');
    expect(html).not.toContain('Chave da IA');
  });

  it('conectado mostra o modelo atual e a engrenagem que abre a mesma seção', () => {
    useAgentUi.setState({ client: { status: 'ready', message: '', url: null } });
    useChat.setState({ info: { configured: true, model: 'modelo-teste', provider: 'provedor-teste' } });
    const html = renderToStaticMarkup(<ChatPanel />);
    expect(html).toContain('modelo-teste');
    expect(html).toContain('⚙');
    expect(html).toContain('aria-label="Configurar o provedor"');
    expect(html).not.toContain('chat-secao');
    expect(html).not.toContain('Chave da IA');
  });
});

describe('auto-connect por URL', () => {
  it('continua lendo token/porta em loopback e conectando uma única vez', async () => {
    const chamadas: Array<{ port: number; token: string }> = [];
    const auto = criarAutoConexao({
      conectar: async (port, token) => {
        chamadas.push({ port, token });
      },
      preencher: () => undefined,
    });
    expect(lerConexaoDaUrl('?agent=1&token=dev-local-hestia-token&port=8791', 'localhost')).toEqual({
      port: 8791,
      token: 'dev-local-hestia-token',
    });
    expect(await auto('?agent=1&token=dev-local-hestia-token&port=8791', '127.0.0.1')).toEqual({
      port: 8791,
      token: 'dev-local-hestia-token',
    });
    expect(await auto('?agent=1&token=dev-local-hestia-token&port=8791', '127.0.0.1')).toBeNull();
    expect(chamadas).toEqual([{ port: 8791, token: 'dev-local-hestia-token' }]);
  });
});
