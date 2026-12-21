import { describe, expect, it } from 'vitest';
import type { ChatTransport } from './client.ts';
import { parseChatEvent } from './client.ts';
import type { ChatPersistence } from './persistence.ts';
import { lerConferirVisual, salvarConferirVisual, type ChatPrefsStorage } from './prefs.ts';
import { createChatStore } from './store.ts';
import type {
  ChatConfigureRequest,
  ChatConfigureResult,
  ChatEvent,
  ChatInfo,
  ChatModelsRequest,
  ChatModelsResult,
  ChatSendRequest,
  ChatThread,
  ChatUndoResult,
} from './types.ts';

class TransporteFalso implements ChatTransport {
  readonly visuais: boolean[] = [];
  private readonly ouvintes = new Set<(evento: ChatEvent) => void>();
  async info(): Promise<ChatInfo> {
    return { configured: true, model: 'modelo-vision' };
  }
  async configure(req: ChatConfigureRequest): Promise<ChatConfigureResult> {
    return { configured: true, model: req.model };
  }
  async models(_req: ChatModelsRequest): Promise<ChatModelsResult> {
    return { models: [] };
  }
  async send(req: ChatSendRequest): Promise<{ threadId: string }> {
    return { threadId: req.threadId };
  }
  async cancel(): Promise<void> {}
  async policy(): Promise<ChatInfo> {
    return { configured: true, model: 'modelo-vision' };
  }
  async visual(valor: boolean): Promise<void> {
    this.visuais.push(valor);
  }
  async decide(): Promise<void> {}
  async undo(): Promise<ChatUndoResult> {
    return { ok: true, rev: 1 };
  }
  onEvent(ouvinte: (evento: ChatEvent) => void): () => void {
    this.ouvintes.add(ouvinte);
    return () => this.ouvintes.delete(ouvinte);
  }
  emitir(evento: ChatEvent): void {
    for (const ouvinte of [...this.ouvintes]) ouvinte(evento);
  }
}

function prefsMapa(): ChatPrefsStorage & { readonly mapa: Map<string, string> } {
  const mapa = new Map<string, string>();
  return {
    mapa,
    getItem: (chave) => mapa.get(chave) ?? null,
    setItem: (chave, valor) => {
      mapa.set(chave, valor);
    },
  };
}

function persistenciaFalsa(): ChatPersistence & { readonly dados: Map<string, ChatThread> } {
  const dados = new Map<string, ChatThread>();
  return {
    dados,
    async load(projectId) {
      return [...dados.values()].find((t) => t.projectId === projectId) ?? null;
    },
    async list(projectId) {
      return [...dados.values()].filter((t) => t.projectId === projectId);
    },
    async save(thread) {
      dados.set(thread.id, thread);
    },
    async remove(projectId, threadId) {
      if (dados.get(threadId)?.projectId === projectId) dados.delete(threadId);
    },
    async clear(projectId) {
      for (const t of [...dados.values()]) if (t.projectId === projectId) dados.delete(t.id);
    },
  };
}

describe('preferência "Conferir visualmente ao terminar"', () => {
  it('vem ligada por padrão, desliga com "0" e lembra a escolha', () => {
    expect(lerConferirVisual(null)).toBe(true);
    const prefs = prefsMapa();
    expect(lerConferirVisual(prefs)).toBe(true);
    salvarConferirVisual(prefs, false);
    expect(prefs.mapa.get('hestia.chat.conferirVisual')).toBe('0');
    expect(lerConferirVisual(prefs)).toBe(false);
    salvarConferirVisual(prefs, true);
    expect(lerConferirVisual(prefs)).toBe(true);
  });

  it('o store envia a escolha ao transporte e persiste o evento visual nas miniaturas do histórico', async () => {
    const transporte = new TransporteFalso();
    const persistencia = persistenciaFalsa();
    const prefs = prefsMapa();
    const loja = createChatStore({ persistence: persistencia, transport: transporte, prefs });
    expect(loja.getState().conferirVisual).toBe(true);
    await Promise.resolve();
    expect(transporte.visuais).toEqual([true]);

    loja.getState().definirConferirVisual(false);
    expect(loja.getState().conferirVisual).toBe(false);
    await Promise.resolve();
    expect(transporte.visuais).toEqual([true, false]);
    expect(lerConferirVisual(prefs)).toBe(false);

    const outra = createChatStore({ persistence: persistencia, transport: transporte, prefs });
    expect(outra.getState().conferirVisual).toBe(false);

    await loja.getState().load('p1');
    await loja.getState().send('crie uma casa');
    const threadId = loja.getState().thread?.id ?? '';
    transporte.emitir({
      type: 'visual',
      threadId,
      captures: [
        { kind: 'plan', label: 'Térreo', image: { mime: 'image/png', base64: 'AAAA', width: 640, height: 480 } },
        { kind: '3d', label: '3D', image: { mime: 'image/png', base64: 'BBBB', width: 640, height: 480 } },
      ],
    });
    const mensagens = loja.getState().thread?.messages ?? [];
    expect(mensagens.at(-1)?.role).toBe('assistant');
    expect(mensagens.at(-1)?.images?.map((i) => i.base64)).toEqual(['AAAA', 'BBBB']);
    transporte.emitir({ type: 'done', threadId });
    const salva = persistencia.dados.get(threadId);
    expect(salva?.messages.at(-1)?.images?.map((i) => i.base64)).toEqual(['AAAA', 'BBBB']);
  });

  it('parseia o evento visual do bridge e descarta formato ruim', () => {
    const ok = parseChatEvent({
      type: 'visual',
      threadId: 't1',
      captures: [
        {
          kind: 'plan',
          label: 'Térreo',
          image: { mime: 'image/png', base64: 'AAAA', width: 640, height: 480 },
        },
      ],
    });
    expect(ok).toEqual({
      type: 'visual',
      threadId: 't1',
      captures: [
        { kind: 'plan', label: 'Térreo', image: { mime: 'image/png', base64: 'AAAA', width: 640, height: 480 } },
      ],
    });
    expect(parseChatEvent({ type: 'visual', threadId: 't1', captures: [] })).toBeNull();
    expect(
      parseChatEvent({
        type: 'visual',
        threadId: 't1',
        captures: [{ kind: 'plan', label: '', image: { mime: 'image/jpeg', base64: 'AAAA' } }],
      }),
    ).toBeNull();
  });
});
