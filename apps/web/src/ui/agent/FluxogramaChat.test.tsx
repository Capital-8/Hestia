import { createRequire } from 'node:module';
import type React from 'react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ChatTransport } from '../../chat/client.ts';
import type { ChatPersistence } from '../../chat/persistence.ts';
import { createChatStore, useChat } from '../../chat/store.ts';
import type {
  ChatConfigureRequest,
  ChatConfigureResult,
  ChatEvent,
  ChatInfo,
  ChatSendRequest,
  ChatThread,
} from '../../chat/types.ts';
import { parseChatEvent } from '../../chat/client.ts';
import { I18N, useI18n } from '../../editor/i18n.ts';
import { proporFluxo } from '../../actions/model/fluxoPropor.ts';
import { FluxogramaChat } from './FluxogramaChat.tsx';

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

class TransporteFake implements ChatTransport {
  readonly envios: ChatSendRequest[] = [];
  readonly decisoes: Array<{ proposalId: string; apply: boolean }> = [];
  private readonly ouvintes = new Set<(event: ChatEvent) => void>();

  async info(): Promise<ChatInfo> {
    return { configured: true, model: 'modelo-teste' };
  }
  async configure(req: ChatConfigureRequest): Promise<ChatConfigureResult> {
    return { configured: true, model: req.model };
  }
  async models(): Promise<{ models: [] }> {
    return { models: [] };
  }
  async send(request: ChatSendRequest): Promise<{ threadId: string }> {
    this.envios.push(request);
    return { threadId: request.threadId };
  }
  async cancel(): Promise<void> {}
  async policy(): Promise<ChatInfo> {
    return { configured: true, model: 'modelo-teste', confirmBeforeApply: true };
  }
  async decide(proposalId: string, apply: boolean): Promise<void> {
    this.decisoes.push({ proposalId, apply });
  }
  async undo(): Promise<{ ok: true; rev: number }> {
    return { ok: true, rev: 1 };
  }
  onEvent(listener: (event: ChatEvent) => void): () => void {
    this.ouvintes.add(listener);
    return () => this.ouvintes.delete(listener);
  }
  emitir(evento: ChatEvent): void {
    for (const ouvinte of [...this.ouvintes]) ouvinte(evento);
  }
}

function persistenciaFalsa(): ChatPersistence {
  const dados = new Map<string, ChatThread>();
  const lista = (projectId: string): ChatThread[] => [...dados.values()].filter((t) => t.projectId === projectId);
  return {
    async load(projectId) {
      return lista(projectId)[0] ?? null;
    },
    async list(projectId) {
      return lista(projectId);
    },
    async save(thread) {
      dados.set(thread.id, thread);
    },
    async remove(projectId, threadId) {
      if (dados.get(threadId)?.projectId === projectId) dados.delete(threadId);
    },
    async clear(projectId) {
      for (const t of lista(projectId)) dados.delete(t.id);
    },
  };
}

function lojaDeTeste(transporte: TransporteFake): ReturnType<typeof createChatStore> {
  let seq = 0;
  return createChatStore({
    persistence: persistenciaFalsa(),
    transport: transporte,
    prefs: null,
    now: () => 1_000,
    createId: (prefixo) => `${prefixo}_${++seq}`,
  });
}

const PROPOSTA = proporFluxo({ quartos: 2, banheiros: 1 }, 'pt');
const PROPOSTA_EVENTO = PROPOSTA as unknown as Extract<ChatEvent, { type: 'fluxograma' }>['proposta'];
const estadoFluxograma = (p: unknown): { proposta: typeof PROPOSTA_EVENTO } => ({ proposta: p as typeof PROPOSTA_EVENTO });

afterEach(() => {
  useChat.setState({ fluxograma: null, streaming: false });
  useI18n.setState({ lang: 'pt' });
});

describe('mensagem do Arquiteto com fluxograma no painel', () => {
  it('renderiza o SVG e os botões Aprovar e construir / Ajustar / Cancelar / Salvar fluxograma', () => {
    useChat.setState({ fluxograma: estadoFluxograma(PROPOSTA), streaming: false });
    const html = renderToStaticMarkup(<FluxogramaChat />);
    expect(html).toContain('data-testid="chat-fluxograma"');
    expect(html).toContain('<svg');
    expect(html).toContain('class="flx-svg"');
    expect(html).toContain('data-fluxograma="casa"');
    for (const texto of ['Aprovar e construir', 'Ajustar', 'Cancelar', 'Salvar fluxograma', 'Fluxograma proposto']) {
      expect(html, texto).toContain(texto);
    }
    expect(html).not.toContain('style="');
  });

  it('mostra os conflitos, a proposta alternativa e o destaque vermelho', () => {
    const conflito = proporFluxo(
      {
        ambientes: [
          { id: 'h', nome: 'Circulação', uso: 'circulacao', pavimentoId: 'terreo' },
          { id: 'c', nome: 'Closet', uso: 'closet', pavimentoId: 'terreo' },
          { id: 'q', nome: 'Quarto', uso: 'quarto', pavimentoId: 'terreo' },
        ],
        ligacoes: [
          { a: 'h', b: 'c' },
          { a: 'c', b: 'q' },
        ],
      },
      'pt',
    );
    useChat.setState({ fluxograma: estadoFluxograma(conflito), streaming: false });
    const html = renderToStaticMarkup(<FluxogramaChat />);
    expect(html).toContain('1 conflito(s) na matriz de fluxo.');
    expect(html).toContain('Quarto só é acessível passando por Closet');
    expect(html).toContain('Proposta alternativa disponível para resolver os conflitos.');
    expect(html).toContain('fluxo-aresta-conflito');
    expect(html).toContain('data-conflito="true"');
  });

  it('os textos novos existem nos sete idiomas e o painel os usa', () => {
    const idiomas = ['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const;
    const chaves = [
      'flx_remetente',
      'flx_titulo',
      'flx_aria',
      'flx_entrada',
      'flx_terminal',
      'flx_conflito',
      'flx_setor_social',
      'flx_setor_intimo',
      'flx_setor_servico',
      'flx_pav_terreo',
      'flx_pav_superior',
      'flx_aprovar',
      'flx_ajustar',
      'flx_cancelar',
      'flx_salvar',
      'flx_ajuste_rotulo',
      'flx_ajuste_placeholder',
      'flx_ajuste_enviar',
      'flx_conflitos',
      'flx_alternativa',
      'flx_mensagem_aprovado',
      'flx_mensagem_ajuste',
    ] as const;
    useChat.setState({ fluxograma: estadoFluxograma(PROPOSTA), streaming: false });
    for (const lang of idiomas) {
      const dic = I18N[lang] as unknown as Record<string, string | undefined>;
      for (const chave of chaves) expect(dic[chave]?.trim(), `${lang}.${chave}`).toBeTruthy();
      useI18n.setState({ lang });
      const html = renderToStaticMarkup(<FluxogramaChat />);
      expect(html).toContain(dic.flx_aprovar ?? '');
      expect(html).toContain(dic.flx_ajustar ?? '');
      expect(html).toContain(dic.flx_cancelar ?? '');
    }
    const dicPt = I18N.pt as unknown as Record<string, string>;
    expect(dicPt.flx_aprovar).toBe('Aprovar e construir');
    expect(dicPt.flx_ajustar).toBe('Ajustar');
    expect(dicPt.flx_cancelar).toBe('Cancelar');
  });
});

describe('fluxo do chat com aprovação simulada', () => {
  it('o parser do evento aceita a proposta de fluxograma válida e descarta formato inválido', () => {
    expect(parseChatEvent({ type: 'fluxograma', threadId: 't1', proposta: PROPOSTA })).toEqual({
      type: 'fluxograma',
      threadId: 't1',
      proposta: PROPOSTA,
    });
    expect(parseChatEvent({ type: 'fluxograma', threadId: 't1', proposta: { tipo: 'casa' } })).toBeNull();
  });

  it('mostra o fluxograma, aprova enviando a mensagem e mantém o cartão de confirmar antes de aplicar', async () => {
    const transporte = new TransporteFake();
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('crie uma casa de 2 quartos');
    const threadId = loja.getState().thread?.id ?? '';
    expect(transporte.envios).toHaveLength(1);

    transporte.emitir({ type: 'fluxograma', threadId, proposta: PROPOSTA_EVENTO });
    transporte.emitir({ type: 'done', threadId });
    expect(loja.getState().fluxograma?.proposta).toEqual(PROPOSTA);
    expect(loja.getState().streaming).toBe(false);

    await loja.getState().aprovarFluxograma('Fluxograma aprovado. Pode construir.');
    expect(loja.getState().fluxograma).toBeNull();
    expect(transporte.envios).toHaveLength(2);
    expect(transporte.envios[1]?.messages.at(-1)).toMatchObject({ role: 'user', text: 'Fluxograma aprovado. Pode construir.' });

    // Depois da aprovação, o modo "Confirmar antes de aplicar" continua valendo.
    transporte.emitir({ type: 'proposal', threadId: loja.getState().thread?.id ?? threadId, proposalId: 'prop_1', title: 'casa.criar', summary: '10 comandos +8' });
    expect(loja.getState().proposta).toMatchObject({ proposalId: 'prop_1', title: 'casa.criar' });
    await loja.getState().decidir(true);
    expect(transporte.decisoes).toEqual([{ proposalId: 'prop_1', apply: true }]);
  });

  it('Ajustar envia o pedido de mudança e Cancelar apenas fecha o fluxograma', async () => {
    const transporte = new TransporteFake();
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('crie uma casa');
    let threadId = loja.getState().thread?.id ?? '';
    transporte.emitir({ type: 'fluxograma', threadId, proposta: PROPOSTA_EVENTO });
    transporte.emitir({ type: 'done', threadId });
    await loja.getState().ajustarFluxograma('Ajuste o fluxograma: trocar a suíte 2 por um quarto');
    expect(loja.getState().fluxograma).toBeNull();
    expect(transporte.envios.at(-1)?.messages.at(-1)).toMatchObject({ role: 'user', text: 'Ajuste o fluxograma: trocar a suíte 2 por um quarto' });

    threadId = loja.getState().thread?.id ?? threadId;
    transporte.emitir({ type: 'fluxograma', threadId, proposta: PROPOSTA_EVENTO });
    transporte.emitir({ type: 'done', threadId });
    const antes = transporte.envios.length;
    loja.getState().cancelarFluxograma();
    expect(loja.getState().fluxograma).toBeNull();
    expect(transporte.envios).toHaveLength(antes);
  });
});
