import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { useChat } from '../../chat/store.ts';
import { I18N, useI18n } from '../../editor/i18n.ts';
import { useAgentUi } from '../../session/store.ts';
import { ChatPanel } from './ChatPanel.tsx';
import { OpcoesIA } from './OpcoesIA.tsx';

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
const CHAVES = [
  'ia_opcoes_conferir_visual',
  'ia_opcoes_conferir_visual_dica',
  'ia_conferencia_abrir',
  'ia_conferencia_miniatura',
  'ia_conferencia_ampliada',
  'ia_conferencia_fechar',
] as const;

function limpar(): void {
  useI18n.setState({ lang: 'pt' });
  useChat.setState({
    ...CHAT_INICIAL,
    info: null,
    infoError: null,
    infoLoading: false,
    modoNativo: true,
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
  useAgentUi.setState({ ...AGENTE_INICIAL, client: { status: 'ready', message: '', url: null } });
}

beforeEach(limpar);
afterEach(limpar);

describe('conferência visual no painel e nas opções', () => {
  it('os textos novos existem nos sete idiomas', () => {
    for (const lang of IDIOMAS) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const chave of CHAVES) expect(dic[chave]?.trim(), `${lang}.${chave}`).toBeTruthy();
    }
    const pt = I18N.pt as unknown as Record<string, string>;
    expect(pt.ia_opcoes_conferir_visual).toBe('Conferir visualmente ao terminar');
    expect(pt.ia_conferencia_abrir).toBe('Abrir captura {n}');
    expect((I18N.en as unknown as Record<string, string>).ia_opcoes_conferir_visual).toBe('Check visually when finished');
  });

  it('Opções ▸ Inteligência artificial mostra a opção ligada por padrão', () => {
    useChat.setState({ info: { configured: true, model: 'modelo-teste' } });
    const html = renderToStaticMarkup(<OpcoesIA />);
    expect(html).toContain('Conferir visualmente ao terminar');
    expect(html).toContain('Ligado por padrão.');
    expect(useChat.getState().conferirVisual).toBe(true);
  });

  it('o histórico do chat mostra as capturas como miniaturas abertas por botão', () => {
    useChat.setState({
      info: { configured: true, model: 'modelo-teste' },
      painelAberto: true,
      thread: {
        id: 't1',
        projectId: 'p1',
        title: 'Casa',
        updatedAt: 1,
        messages: [
          { id: 'm1', role: 'user', text: 'crie uma casa', at: 1 },
          {
            id: 'm2',
            role: 'assistant',
            text: 'Casa criada.',
            at: 2,
            images: [{ mime: 'image/png', base64: 'AAAA', width: 640, height: 480 }],
          },
        ],
      },
    });
    const html = renderToStaticMarkup(<ChatPanel />);
    expect(html).toContain('src="data:image/png;base64,AAAA"');
    expect(html).toContain('aria-label="Abrir captura 1"');
    expect(html).toContain('chat-msg-mini');
  });
});
