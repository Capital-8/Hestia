import { describe as suite, expect, it } from 'vitest';
import { createChatStore } from './store.ts';
import type { ChatPersistence } from './persistence.ts';
import type { ChatTransport } from './client.ts';
import type { ChatPrefsStorage } from './prefs.ts';
import type { ChatConfigureRequest, ChatConfigureResult, ChatEvent, ChatInfo, ChatMessage, ChatModelsRequest, ChatModelsResult, ChatSendRequest, ChatThread, ChatUndoResult } from './types.ts';

class TransporteFalso implements ChatTransport {
  readonly envios: ChatSendRequest[] = [];
  readonly cancelados: string[] = [];
  readonly configuracoes: ChatConfigureRequest[] = [];
  readonly buscas: ChatModelsRequest[] = [];
  infoValue: ChatInfo = { configured: true, model: 'modelo-teste' };
  infoErro: Error | null = null;
  envioErro: Error | null = null;
  configureErro: Error | null = null;
  configureValue: ChatConfigureResult | null = null;
  modelosValue: ChatModelsResult = { models: [] };
  modelosErro: Error | null = null;
  modelosEspera: Promise<void> | null = null;
  threadResposta: string | null = null;
  private readonly ouvintes = new Set<(event: ChatEvent) => void>();

  async info(): Promise<ChatInfo> {
    if (this.infoErro) throw this.infoErro;
    return this.infoValue;
  }

  async configure(request: ChatConfigureRequest): Promise<ChatConfigureResult> {
    this.configuracoes.push(request);
    if (this.configureErro) throw this.configureErro;
    return this.configureValue ?? { configured: true, model: request.model };
  }

  readonly politicas: boolean[] = [];
  readonly decisoes: Array<{ proposalId: string; apply: boolean }> = [];
  undoValue: ChatUndoResult = { ok: true, rev: 5 };
  undos = 0;

  async policy(confirmBeforeApply: boolean): Promise<ChatInfo> {
    this.politicas.push(confirmBeforeApply);
    return { ...this.infoValue, confirmBeforeApply };
  }

  async decide(proposalId: string, apply: boolean): Promise<void> {
    this.decisoes.push({ proposalId, apply });
  }

  async undo(): Promise<ChatUndoResult> {
    this.undos += 1;
    return this.undoValue;
  }

  async models(request: ChatModelsRequest): Promise<ChatModelsResult> {
    this.buscas.push(request);
    if (this.modelosEspera) await this.modelosEspera;
    if (this.modelosErro) throw this.modelosErro;
    return this.modelosValue;
  }

  async send(request: ChatSendRequest): Promise<{ threadId: string }> {
    this.envios.push(request);
    if (this.envioErro) throw this.envioErro;
    return { threadId: this.threadResposta ?? request.threadId };
  }

  async cancel(threadId: string): Promise<void> {
    this.cancelados.push(threadId);
  }

  onEvent(listener: (event: ChatEvent) => void): () => void {
    this.ouvintes.add(listener);
    return () => {
      this.ouvintes.delete(listener);
    };
  }

  emitir(evento: ChatEvent): void {
    for (const ouvinte of [...this.ouvintes]) ouvinte(evento);
  }
}

type PersistenciaFalsa = ChatPersistence & { readonly dados: Map<string, ChatThread>; readonly limpezas: string[]; readonly remocoes: string[] };

type PrefsFalsa = ChatPrefsStorage & { readonly dados: Map<string, string> };

function prefsFalsa(): PrefsFalsa {
  const dados = new Map<string, string>();
  return {
    dados,
    getItem: (chave) => dados.get(chave) ?? null,
    setItem: (chave, valor) => {
      dados.set(chave, valor);
    },
  };
}

function persistenciaFalsa(): PersistenciaFalsa {
  // Uma linha por sessão (chave = id da thread), como a persistência real.
  const dados = new Map<string, ChatThread>();
  const limpezas: string[] = [];
  const remocoes: string[] = [];
  const doProjeto = (projectId: string): ChatThread[] =>
    [...dados.values()].filter((t) => t.projectId === projectId).sort((a, b) => b.updatedAt - a.updatedAt);
  return {
    dados,
    limpezas,
    remocoes,
    async load(projectId) {
      return doProjeto(projectId)[0] ?? null;
    },
    async list(projectId) {
      return doProjeto(projectId);
    },
    async save(thread) {
      dados.set(thread.id, thread);
    },
    async remove(projectId, threadId) {
      if (dados.get(threadId)?.projectId === projectId) dados.delete(threadId);
      remocoes.push(threadId);
    },
    async clear(projectId) {
      for (const t of doProjeto(projectId)) dados.delete(t.id);
      limpezas.push(projectId);
    },
  };
}

const mensagem = (id: string, text: string, role: ChatMessage['role'] = 'user'): ChatMessage => ({ id, role, text, at: 1 });
const thread = (projectId: string, id: string, messages: readonly ChatMessage[]): ChatThread => ({
  id,
  projectId,
  title: 'Conversa',
  messages,
  updatedAt: 1,
});

function lojaDeTeste(transporte: TransporteFalso, persistencia = persistenciaFalsa()): ReturnType<typeof createChatStore> {
  let sequencia = 0;
  return createChatStore({
    persistence: persistencia,
    transport: transporte,
    now: () => 1_000,
    createId: (prefixo) => `${prefixo}_${++sequencia}`,
  });
}

suite('histórico e streaming', () => {
  it('envia no máximo 200 mensagens, preservando as mais recentes', async () => {
    const transporte = new TransporteFalso();
    const persistencia = persistenciaFalsa();
    const antigas = Array.from({ length: 205 }, (_, i) => mensagem(`m${i}`, `texto ${i}`));
    persistencia.dados.set('t', thread('p', 't', antigas));
    const loja = lojaDeTeste(transporte, persistencia);
    await loja.getState().load('p');
    await loja.getState().send('nova');

    expect(transporte.envios).toHaveLength(1);
    const enviadas = transporte.envios[0]?.messages ?? [];
    expect(enviadas).toHaveLength(200);
    expect(enviadas[0]?.id).toBe('m6');
    expect(enviadas.at(-1)).toMatchObject({ role: 'user', text: 'nova' });
    const atuais = loja.getState().thread?.messages ?? [];
    expect(atuais).toHaveLength(207);
    expect(atuais.at(-2)).toMatchObject({ role: 'user', text: 'nova' });
    expect(atuais.at(-1)).toMatchObject({ role: 'assistant', text: '' });
  });

  it('concatena deltas, conclui no done e persiste o texto', async () => {
    const transporte = new TransporteFalso();
    const persistencia = persistenciaFalsa();
    const loja = lojaDeTeste(transporte, persistencia);
    await loja.getState().load('p');
    await loja.getState().send('oi');
    const id = loja.getState().thread?.id ?? '';
    expect(loja.getState().streaming).toBe(true);

    transporte.emitir({ type: 'delta', threadId: id, text: 'Olá' });
    transporte.emitir({ type: 'delta', threadId: id, text: ', mundo' });
    expect(loja.getState().thread?.messages.at(-1)?.text).toBe('Olá, mundo');
    expect(loja.getState().streaming).toBe(true);

    transporte.emitir({ type: 'done', threadId: id });
    expect(loja.getState().streaming).toBe(false);
    expect(persistencia.dados.get(loja.getState().thread?.id ?? '')?.messages.at(-1)?.text).toBe('Olá, mundo');
  });

  it('ignora eventos de outra thread', async () => {
    const transporte = new TransporteFalso();
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('oi');
    transporte.emitir({ type: 'delta', threadId: 'outra', text: 'não entra' });
    transporte.emitir({ type: 'done', threadId: 'outra' });
    expect(loja.getState().thread?.messages.at(-1)?.text).toBe('');
    expect(loja.getState().streaming).toBe(true);
  });

  it('aceita o threadId devolvido pelo bridge nos eventos', async () => {
    const transporte = new TransporteFalso();
    transporte.threadResposta = 'remoto';
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('oi');
    transporte.emitir({ type: 'delta', threadId: 'remoto', text: 'certo' });
    transporte.emitir({ type: 'delta', threadId: 't', text: 'errado' });
    expect(loja.getState().thread?.messages.at(-1)?.text).toBe('certo');
  });
});

suite('erro, cancelamento e troca de thread', () => {
  it('erro descarta o assistente vazio e fica visível', async () => {
    const transporte = new TransporteFalso();
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('oi');
    const id = loja.getState().thread?.id ?? '';
    transporte.emitir({ type: 'error', threadId: id, message: 'cota do modelo' });
    expect(loja.getState().streaming).toBe(false);
    expect(loja.getState().error).toBe('cota do modelo');
    expect(loja.getState().thread?.messages).toHaveLength(1);
  });

  it('erro preserva o texto parcial já recebido', async () => {
    const transporte = new TransporteFalso();
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('oi');
    const id = loja.getState().thread?.id ?? '';
    transporte.emitir({ type: 'delta', threadId: id, text: 'meio' });
    transporte.emitir({ type: 'error', threadId: id, message: 'caiu' });
    expect(loja.getState().thread?.messages.at(-1)).toMatchObject({ role: 'assistant', text: 'meio' });
    expect(loja.getState().error).toBe('caiu');
  });

  it('falha do envio vira erro e não deixa assistente vazio', async () => {
    const transporte = new TransporteFalso();
    transporte.envioErro = new Error('conflito de revisão');
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('oi');
    expect(loja.getState().streaming).toBe(false);
    expect(loja.getState().error).toBe('conflito de revisão');
    expect(loja.getState().thread?.messages).toHaveLength(1);
  });

  it('parar cancela pelo id remoto e mantém a thread', async () => {
    const transporte = new TransporteFalso();
    transporte.threadResposta = 'remoto';
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('oi');
    await loja.getState().stop();
    expect(transporte.cancelados).toEqual(['remoto']);
    expect(loja.getState().streaming).toBe(false);
    transporte.emitir({ type: 'delta', threadId: 'remoto', text: 'atrasado' });
    expect(loja.getState().thread?.messages.map((m) => m.text)).toEqual(['oi']);
  });

  it('troca de projeto carrega outra thread e não mistura mensagens', async () => {
    const transporte = new TransporteFalso();
    const persistencia = persistenciaFalsa();
    persistencia.dados.set('ta', thread('a', 'ta', [mensagem('a1', 'do A')]));
    persistencia.dados.set('tb', thread('b', 'tb', [mensagem('b1', 'do B')]));
    const loja = lojaDeTeste(transporte, persistencia);
    await loja.getState().load('a');
    await loja.getState().send('no A');
    await loja.getState().load('b');
    expect(loja.getState().projectId).toBe('b');
    expect(loja.getState().thread?.id).toBe('tb');
    expect(loja.getState().thread?.messages.map((m) => m.text)).toEqual(['do B']);
    transporte.emitir({ type: 'delta', threadId: 'ta', text: 'vazou' });
    expect(loja.getState().thread?.messages.map((m) => m.text)).toEqual(['do B']);
  });

  it('limpar apaga só a sessão aberta e abre uma vazia', async () => {
    const transporte = new TransporteFalso();
    const persistencia = persistenciaFalsa();
    const loja = lojaDeTeste(transporte, persistencia);
    await loja.getState().load('p');
    await loja.getState().send('oi');
    const antes = loja.getState().thread?.id;
    await loja.getState().clear();
    expect(persistencia.remocoes).toEqual([antes]);
    expect(persistencia.dados.size).toBe(0);
    expect(loja.getState().thread?.id).not.toBe(antes);
    expect(loja.getState().thread?.messages).toEqual([]);
    expect(loja.getState().sessoes).toEqual([]);
    expect(loja.getState().error).toBeNull();
  });
});

suite('sessões por projeto', () => {
  it('nova sessão guarda a atual e abre uma vazia no mesmo projeto', async () => {
    const transporte = new TransporteFalso();
    const persistencia = persistenciaFalsa();
    const loja = lojaDeTeste(transporte, persistencia);
    await loja.getState().load('p');
    await loja.getState().send('primeira conversa');
    transporte.emitir({ type: 'done', threadId: loja.getState().thread?.id ?? '' });
    const primeira = loja.getState().thread?.id ?? '';
    await loja.getState().novaSessao();
    const atual = loja.getState().thread;
    expect(atual?.id).not.toBe(primeira);
    expect(atual?.projectId).toBe('p');
    expect(atual?.messages).toEqual([]);
    expect(loja.getState().sessoes.map((s) => s.id)).toEqual([primeira]);
    expect(persistencia.dados.get(primeira)?.messages[0]?.text).toBe('primeira conversa');
    // Já numa sessão vazia: não acumula sessões em branco.
    await loja.getState().novaSessao();
    expect(loja.getState().thread?.id).toBe(atual?.id);
  });

  it('a sessão ganha o título da primeira mensagem e entra na lista', async () => {
    const loja = lojaDeTeste(new TransporteFalso());
    await loja.getState().load('p');
    await loja.getState().send('crie uma casa térrea de 8x10 m com sala e cozinha e dois quartos e banheiro completo');
    const [s] = loja.getState().sessoes;
    expect(s?.title.startsWith('crie uma casa térrea')).toBe(true);
    expect(s?.title.length).toBeLessThanOrEqual(48);
    expect(s?.mensagens).toBe(2);
  });

  it('abre outra sessão do projeto e para a resposta em curso', async () => {
    const transporte = new TransporteFalso();
    const persistencia = persistenciaFalsa();
    persistencia.dados.set('t1', { ...thread('p', 't1', [mensagem('a', 'antiga')]), updatedAt: 1 });
    persistencia.dados.set('t2', { ...thread('p', 't2', [mensagem('b', 'recente')]), updatedAt: 2 });
    const loja = lojaDeTeste(transporte, persistencia);
    await loja.getState().load('p');
    expect(loja.getState().thread?.id).toBe('t2');
    expect(loja.getState().sessoes.map((s) => s.id)).toEqual(['t2', 't1']);
    await loja.getState().send('mais uma');
    expect(loja.getState().streaming).toBe(true);
    await loja.getState().abrirSessao('t1');
    expect(transporte.cancelados).toContain('t2');
    expect(loja.getState().streaming).toBe(false);
    expect(loja.getState().thread?.id).toBe('t1');
    expect(loja.getState().thread?.messages.map((m) => m.text)).toEqual(['antiga']);
  });

  it('as sessões de um projeto NUNCA aparecem em outro', async () => {
    const persistencia = persistenciaFalsa();
    persistencia.dados.set('ta', thread('a', 'ta', [mensagem('a1', 'segredo do A')]));
    const loja = lojaDeTeste(new TransporteFalso(), persistencia);
    await loja.getState().load('b');
    expect(loja.getState().sessoes).toEqual([]);
    expect(loja.getState().thread?.projectId).toBe('b');
    expect(loja.getState().thread?.messages).toEqual([]);
    await loja.getState().abrirSessao('ta');
    expect(loja.getState().thread?.projectId).toBe('b');
    expect(loja.getState().error).toMatch(/sessão/);
  });

  it('apagar a sessão aberta abre a mais recente restante; apagar outra só a tira da lista', async () => {
    const persistencia = persistenciaFalsa();
    persistencia.dados.set('t1', { ...thread('p', 't1', [mensagem('a', 'um')]), updatedAt: 1 });
    persistencia.dados.set('t2', { ...thread('p', 't2', [mensagem('b', 'dois')]), updatedAt: 2 });
    persistencia.dados.set('t3', { ...thread('p', 't3', [mensagem('c', 'tres')]), updatedAt: 3 });
    const loja = lojaDeTeste(new TransporteFalso(), persistencia);
    await loja.getState().load('p');
    expect(loja.getState().thread?.id).toBe('t3');
    await loja.getState().apagarSessao('t1');
    expect(loja.getState().thread?.id).toBe('t3');
    expect(loja.getState().sessoes.map((s) => s.id)).toEqual(['t3', 't2']);
    await loja.getState().apagarSessao('t3');
    expect(loja.getState().thread?.id).toBe('t2');
    await loja.getState().apagarSessao('t2');
    expect(loja.getState().thread?.messages).toEqual([]);
    expect(loja.getState().sessoes).toEqual([]);
    expect(persistencia.dados.size).toBe(0);
  });

  it('trocar de projeto recarrega as sessões do projeto novo', async () => {
    const persistencia = persistenciaFalsa();
    persistencia.dados.set('ta', thread('a', 'ta', [mensagem('a1', 'do A')]));
    const loja = lojaDeTeste(new TransporteFalso(), persistencia);
    await loja.getState().load('a');
    expect(loja.getState().sessoes.map((s) => s.id)).toEqual(['ta']);
    await loja.getState().load('novo');
    expect(loja.getState().sessoes).toEqual([]);
    expect(loja.getState().thread?.messages).toEqual([]);
  });

  it('o projeto ganha identidade estável: a conversa aberta e as sessões vão junto', async () => {
    const persistencia = persistenciaFalsa();
    const loja = lojaDeTeste(new TransporteFalso(), persistencia);
    await loja.getState().load('rascunho:1');
    await loja.getState().send('oi');
    loja.getState().renomearProjeto('uid-1');
    await new Promise((r) => setTimeout(r, 0));
    expect(loja.getState().projectId).toBe('uid-1');
    expect(loja.getState().thread?.projectId).toBe('uid-1');
    expect([...persistencia.dados.values()].every((t) => t.projectId === 'uid-1')).toBe(true);
    expect((await persistencia.list('rascunho:1'))).toEqual([]);
    expect((await persistencia.list('uid-1')).length).toBe(1);
  });
});

suite('modelo e configuração', () => {
  it('lê chat.info e expõe erro sem derrubar o painel', async () => {
    const transporte = new TransporteFalso();
    const loja = lojaDeTeste(transporte);
    await loja.getState().refreshInfo();
    expect(loja.getState().info).toEqual({ configured: true, model: 'modelo-teste' });
    transporte.infoErro = new Error('bridge sem resposta');
    await loja.getState().refreshInfo();
    expect(loja.getState().info).toBeNull();
    expect(loja.getState().infoError).toBe('bridge sem resposta');
    expect(loja.getState().infoLoading).toBe(false);
  });

  it('sem transporte, enviar explica que falta conexão', async () => {
    const loja = createChatStore({ persistence: persistenciaFalsa(), createId: (p) => `${p}_1` });
    await loja.getState().load('p');
    await loja.getState().send('oi');
    expect(loja.getState().error).toMatch(/Conecte o bridge/);
    expect(loja.getState().thread?.messages).toEqual([]);
  });

  it('abre o wizard quando o bridge não tem provedor', async () => {
    const transporte = new TransporteFalso();
    transporte.infoValue = { configured: false, model: '' };
    const loja = lojaDeTeste(transporte);
    await loja.getState().refreshInfo();
    expect(loja.getState().configOpen).toBe(true);
    loja.getState().closeConfig();
    expect(loja.getState().configOpen).toBe(false);
    loja.getState().openConfig();
    expect(loja.getState().configOpen).toBe(true);
  });

  it('configurar chama chat.configure, atualiza info e fecha o wizard', async () => {
    const transporte = new TransporteFalso();
    transporte.infoValue = { configured: false, model: '' };
    transporte.configureValue = { configured: true, model: 'gpt-4o-mini', host: 'api.openai.com' };
    const prefs = prefsFalsa();
    const loja = createChatStore({
      persistence: persistenciaFalsa(),
      transport: transporte,
      prefs,
      now: () => 1_000,
      createId: (p) => `${p}_1`,
    });
    await loja.getState().refreshInfo();
    expect(loja.getState().configOpen).toBe(true);

    const ok = await loja.getState().configurar({
      baseUrl: 'https://api.openai.com/v1',
      model: 'gpt-4o-mini',
      apiKey: 'sk-segredo',
    });
    expect(ok).toBe(true);
    expect(transporte.configuracoes).toEqual([
      { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini', apiKey: 'sk-segredo' },
    ]);
    expect(loja.getState().info).toEqual({ configured: true, model: 'gpt-4o-mini', host: 'api.openai.com' });
    expect(loja.getState().configOpen).toBe(false);
    expect(loja.getState().saving).toBe(false);
    expect(loja.getState().configBaseUrl).toBe('https://api.openai.com/v1');
    expect(loja.getState().configModel).toBe('gpt-4o-mini');

    const lembrado = [...prefs.dados.values()].join(' ');
    expect(lembrado).toContain('https://api.openai.com/v1');
    expect(lembrado).toContain('gpt-4o-mini');
    expect(lembrado).not.toContain('sk-segredo');
    expect(JSON.stringify(loja.getState())).not.toContain('sk-segredo');
  });

  it('erro ao configurar vira configError e mantém o wizard aberto', async () => {
    const transporte = new TransporteFalso();
    transporte.configureErro = new Error('chave recusada pelo provedor');
    const loja = lojaDeTeste(transporte);
    expect(await loja.getState().configurar({ baseUrl: 'https://x/v1', model: 'm', apiKey: 'ruim' })).toBe(false);
    expect(loja.getState().configError).toBe('chave recusada pelo provedor');
    expect(loja.getState().configOpen).toBe(true);
    expect(loja.getState().saving).toBe(false);
    expect(loja.getState().configBaseUrl).toBe('');
  });

  it('sem transporte, configurar pede a conexão sem derrubar o painel', async () => {
    const loja = createChatStore({ persistence: persistenciaFalsa(), createId: (p) => `${p}_1` });
    expect(await loja.getState().configurar({ baseUrl: 'https://x/v1', model: 'm' })).toBe(false);
    expect(loja.getState().configError).toMatch(/Conecte o bridge/);
    expect(loja.getState().configOpen).toBe(true);
  });
});

suite('lista de modelos', () => {
  it('busca com base/chave, ordena e limpa o erro anterior', async () => {
    const transporte = new TransporteFalso();
    transporte.modelosValue = { models: [{ id: 'gpt-b' }, { id: 'gpt-a' }] };
    const loja = lojaDeTeste(transporte);
    await loja.getState().buscarModelos({ baseUrl: ' https://x/v1 ', apiKey: ' sk ' });
    expect(transporte.buscas).toEqual([{ baseUrl: 'https://x/v1', apiKey: 'sk' }]);
    expect(loja.getState().modelos.map((m) => m.id)).toEqual(['gpt-a', 'gpt-b']);
    expect(loja.getState().modelosBaseUrl).toBe('https://x/v1');
    expect(loja.getState().erroModelos).toBeNull();
    expect(loja.getState().buscandoModelos).toBe(false);
  });

  it('só com a chave: guarda a base e o provedor detectados para o configure seguinte', async () => {
    const transporte = new TransporteFalso();
    transporte.modelosValue = { models: [{ id: 'm1' }], baseUrl: 'https://api.deepseek.com/v1', provider: 'DeepSeek' };
    const loja = lojaDeTeste(transporte);
    await loja.getState().buscarModelos({ apiKey: 'sk-x' });
    expect(transporte.buscas).toEqual([{ apiKey: 'sk-x' }]);
    expect(loja.getState().modelosBaseUrl).toBe('https://api.deepseek.com/v1');
    expect(loja.getState().modelosProvedor).toBe('DeepSeek');
    await loja.getState().configurar({ baseUrl: 'https://api.deepseek.com/v1', model: 'm1' });
    expect(transporte.configuracoes).toEqual([{ baseUrl: 'https://api.deepseek.com/v1', model: 'm1' }]);
  });

  it('chave salva no bridge: busca sem nada e a lista aparece direto', async () => {
    const transporte = new TransporteFalso();
    transporte.modelosValue = { models: [{ id: 'b' }, { id: 'a' }], baseUrl: 'https://openrouter.ai/api/v1', provider: 'OpenRouter' };
    const loja = lojaDeTeste(transporte);
    await loja.getState().buscarModelos({});
    expect(transporte.buscas).toEqual([{}]);
    expect(loja.getState().modelos.map((m) => m.id)).toEqual(['a', 'b']);
  });

  it('falha vira erroModelos, lista vazia e o nome digitado continua valendo', async () => {
    const transporte = new TransporteFalso();
    transporte.modelosErro = new Error('chave recusada pelo provedor');
    const loja = lojaDeTeste(transporte);
    await loja.getState().buscarModelos({ baseUrl: 'https://x/v1' });
    expect(loja.getState().erroModelos).toBe('chave recusada pelo provedor');
    expect(loja.getState().modelos).toEqual([]);
    expect(loja.getState().buscandoModelos).toBe(false);
  });

  it('buscar sem transporte explica a conexão em vez de quebrar o painel', async () => {
    const loja = createChatStore({ persistence: persistenciaFalsa(), createId: (p) => `${p}_1` });
    await loja.getState().buscarModelos({ baseUrl: 'https://x/v1' });
    expect(loja.getState().erroModelos).toMatch(/Conecte o bridge/);
    expect(loja.getState().buscandoModelos).toBe(false);
  });

  it('limparModelos esquece a lista e descarta resposta de busca em voo', async () => {
    const transporte = new TransporteFalso();
    transporte.modelosValue = { models: [{ id: 'antigo' }] };
    let liberar: () => void = () => undefined;
    transporte.modelosEspera = new Promise((resolver) => {
      liberar = resolver;
    });
    const loja = lojaDeTeste(transporte);
    const busca = loja.getState().buscarModelos({ baseUrl: 'https://a/v1' });
    expect(loja.getState().buscandoModelos).toBe(true);
    loja.getState().limparModelos(); // troca de provedor/base no painel
    liberar();
    await busca;
    expect(loja.getState().modelos).toEqual([]);
    expect(loja.getState().buscandoModelos).toBe(false);
  });

  it('busca numa base diferente não mostra a lista da base anterior', async () => {
    const transporte = new TransporteFalso();
    transporte.modelosValue = { models: [{ id: 'da-base-a' }] };
    const loja = lojaDeTeste(transporte);
    await loja.getState().buscarModelos({ baseUrl: 'https://a/v1' });
    transporte.modelosValue = { models: [{ id: 'da-base-b' }] };
    const busca = loja.getState().buscarModelos({ baseUrl: 'https://b/v1' });
    expect(loja.getState().modelos).toEqual([]); // some já no começo, não só no fim
    await busca;
    expect(loja.getState().modelos.map((m) => m.id)).toEqual(['da-base-b']);
  });

  it('configurar outra base esquece o catálogo da base anterior (e mantém na mesma base)', async () => {
    const transporte = new TransporteFalso();
    transporte.modelosValue = { models: [{ id: 'gpt-4o' }] };
    const loja = lojaDeTeste(transporte);
    await loja.getState().buscarModelos({ baseUrl: 'https://a/v1' });
    expect(loja.getState().modelos).toHaveLength(1);
    expect(await loja.getState().configurar({ baseUrl: 'https://a/v1', model: 'gpt-4o-mini' })).toBe(true);
    expect(loja.getState().modelos).toHaveLength(1);
    expect(await loja.getState().configurar({ baseUrl: 'https://b/v1', model: 'gpt-4o-mini' })).toBe(true);
    expect(loja.getState().modelos).toEqual([]);
    expect(loja.getState().erroModelos).toBeNull();
  });
});

suite('ferramentas do assistente', () => {
  const evento = (
    threadId: string,
    callId: string,
    status: 'running' | 'done' | 'error',
    extra: { name?: string; detail?: string } = {},
  ): ChatEvent => ({
    type: 'tool',
    threadId,
    callId,
    name: extra.name ?? 'hestia_action',
    status,
    ...(extra.detail ? { detail: extra.detail } : {}),
  });

  async function conversando(): Promise<{
    transporte: TransporteFalso;
    loja: ReturnType<typeof createChatStore>;
    id: string;
  }> {
    const transporte = new TransporteFalso();
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('oi');
    return { transporte, loja, id: loja.getState().thread?.id ?? '' };
  }

  it('cria e atualiza a ferramenta pelo callId, sem duplicar', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir(evento(id, 'c1', 'running', { name: 'hestia_query' }));
    expect(loja.getState().tools).toEqual([{ callId: 'c1', name: 'hestia_query', status: 'running', at: 1_000 }]);

    transporte.emitir(evento(id, 'c1', 'done', { detail: 'parede.criar' }));
    expect(loja.getState().tools).toHaveLength(1);
    expect(loja.getState().tools[0]).toMatchObject({ callId: 'c1', status: 'done', detail: 'parede.criar' });
  });

  it('ignora ferramenta de outra thread', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir(evento(id, 'c1', 'running'));
    transporte.emitir(evento('outra', 'c2', 'running'));
    expect(loja.getState().tools.map((f) => f.callId)).toEqual(['c1']);
  });

  it('mantém no máximo 20 ferramentas, descartando as mais antigas', async () => {
    const { transporte, loja, id } = await conversando();
    for (let i = 0; i < 25; i++) transporte.emitir(evento(id, `c${i}`, 'running'));
    const tools = loja.getState().tools;
    expect(tools).toHaveLength(20);
    expect(tools[0]?.callId).toBe('c5');
    expect(tools.at(-1)?.callId).toBe('c24');
  });

  it('done e error limpam o status da resposta', async () => {
    const primeira = await conversando();
    primeira.transporte.emitir(evento(primeira.id, 'c1', 'running'));
    primeira.transporte.emitir({ type: 'done', threadId: primeira.id });
    expect(primeira.loja.getState().tools).toEqual([]);

    const segunda = await conversando();
    segunda.transporte.emitir(evento(segunda.id, 'c1', 'running'));
    segunda.transporte.emitir({ type: 'error', threadId: segunda.id, message: 'caiu' });
    expect(segunda.loja.getState().tools).toEqual([]);
  });

  it('um envio novo começa sem status (e o done do anterior já limpou)', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir(evento(id, 'c1', 'done', { detail: 'parede.criar' }));
    await loja.getState().stop(); // o "done" fica como histórico...
    expect(loja.getState().tools).toHaveLength(1);

    await loja.getState().send('outra');
    expect(loja.getState().tools).toEqual([]); // ...mas o envio novo zera tudo
  });

  it('parar limpa os running e preserva os concluídos', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir(evento(id, 'c1', 'running', { detail: 'parede.criar' }));
    transporte.emitir(evento(id, 'c2', 'done', { detail: 'parede.apagar' }));
    await loja.getState().stop();
    expect(loja.getState().tools.map((f) => f.callId)).toEqual(['c2']);
    expect(loja.getState().streaming).toBe(false);
  });

  it('status atrasado depois do done não reabre a lista', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir({ type: 'done', threadId: id });
    transporte.emitir(evento(id, 'c1', 'running'));
    expect(loja.getState().tools).toEqual([]);
  });

  it('limpar a conversa zera o status', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir(evento(id, 'c1', 'running'));
    await loja.getState().clear();
    expect(loja.getState().tools).toEqual([]);
  });
});

suite('gravação: confirmar antes de aplicar e desfazer o pedido', () => {
  async function conversando(): Promise<{ transporte: TransporteFalso; loja: ReturnType<typeof createChatStore>; id: string }> {
    const transporte = new TransporteFalso();
    const loja = lojaDeTeste(transporte);
    await loja.getState().load('p');
    await loja.getState().send('crie uma sala');
    return { transporte, loja, id: loja.getState().thread?.id ?? '' };
  }

  it('começa ligado e reenvia a política ao anexar o bridge', async () => {
    const transporte = new TransporteFalso();
    const loja = lojaDeTeste(transporte);
    expect(loja.getState().confirmarAntes).toBe(true);
    await Promise.resolve();
    expect(transporte.politicas).toEqual([true]);
    loja.getState().definirConfirmar(false);
    expect(loja.getState().confirmarAntes).toBe(false);
    await Promise.resolve();
    expect(transporte.politicas).toEqual([true, false]);
  });

  it('cartão: proposta aparece, Aplicar responde ao bridge e limpa o cartão', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir({ type: 'proposal', threadId: id, proposalId: 'prop_1', title: 'parede.criar', summary: '4 comandos +4' });
    expect(loja.getState().proposta).toEqual({ proposalId: 'prop_1', title: 'parede.criar', summary: '4 comandos +4' });
    await loja.getState().decidir(true);
    expect(transporte.decisoes).toEqual([{ proposalId: 'prop_1', apply: true }]);
    expect(loja.getState().proposta).toBeNull();
  });

  it('Descartar responde apply:false; parar o pedido some com o cartão', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir({ type: 'proposal', threadId: id, proposalId: 'prop_2', title: 't', summary: 's' });
    await loja.getState().decidir(false);
    expect(transporte.decisoes).toEqual([{ proposalId: 'prop_2', apply: false }]);
    transporte.emitir({ type: 'proposal', threadId: id, proposalId: 'prop_3', title: 't', summary: 's' });
    await loja.getState().stop();
    expect(loja.getState().proposta).toBeNull();
  });

  it('lotes aplicados habilitam "Desfazer este pedido", que desfaz uma vez e recusa avisa', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir({ type: 'applied', threadId: id, count: 3 });
    transporte.emitir({ type: 'done', threadId: id });
    expect(loja.getState().pedidoAplicado).toBe(3);
    await loja.getState().desfazerPedido();
    expect(transporte.undos).toBe(1);
    expect(loja.getState().pedidoAplicado).toBe(0);
    expect(loja.getState().avisoDesfazer).toMatch(/desfeito/i);
    await loja.getState().desfazerPedido();
    expect(transporte.undos).toBe(1);

    transporte.emitir({ type: 'applied', threadId: id, count: 1 });
    transporte.undoValue = { ok: false, code: 'undo_not_mine', message: 'o topo não é do assistente' };
    await loja.getState().desfazerPedido();
    expect(loja.getState().pedidoAplicado).toBe(1);
    expect(loja.getState().avisoDesfazer).toBe('o topo não é do assistente');
  });

  it('um novo pedido zera o contador de lotes aplicados', async () => {
    const { transporte, loja, id } = await conversando();
    transporte.emitir({ type: 'applied', threadId: id, count: 2 });
    transporte.emitir({ type: 'done', threadId: id });
    await loja.getState().send('outra coisa');
    expect(loja.getState().pedidoAplicado).toBe(0);
  });
});

suite('painel lateral docado (E2)', () => {
  it('abre/fecha/alterna e abre configuração automaticamente quando falta configurar', async () => {
    const transporte = new TransporteFalso();
    transporte.infoValue = { configured: false, model: '' };
    const loja = createChatStore({ persistence: persistenciaFalsa(), transport: transporte, createId: (p) => `${p}_1` });
    await loja.getState().refreshInfo();
    expect(loja.getState().painelAberto).toBe(false);
    expect(loja.getState().confirmarAntes).toBe(true);
    loja.getState().abrirPainel();
    expect(loja.getState().painelAberto).toBe(true);
    expect(loja.getState().configOpen).toBe(true);
    loja.getState().fecharPainel();
    expect(loja.getState().painelAberto).toBe(false);
    loja.getState().alternarPainel();
    expect(loja.getState().painelAberto).toBe(true);
  });

  it('limita e lembra a largura do painel lateral nas preferências', () => {
    const mapa = new Map<string, string>();
    const prefs = {
      getItem: (k: string) => mapa.get(k) ?? null,
      setItem: (k: string, v: string) => {
        mapa.set(k, v);
      },
    };
    const loja = createChatStore({ persistence: persistenciaFalsa(), prefs });
    expect(loja.getState().larguraPainel).toBe(320);
    loja.getState().definirLarguraPainel(500);
    expect(loja.getState().larguraPainel).toBe(440);
    const outra = createChatStore({ persistence: persistenciaFalsa(), prefs });
    expect(outra.getState().larguraPainel).toBe(440);
  });

  it('guarda o relatório do crítico arquitetônico após done e limpa sob demanda', async () => {
    const tr = new TransporteFalso();
    const loja = createChatStore({ persistence: persistenciaFalsa(), transport: tr, prefs: null });
    await loja.getState().load('p1');

    const report = {
      notaGeral: 8.2,
      grave: 0,
      importante: 1,
      observacao: 0,
      porPavimento: [{ pavimentoId: 'lv_0', nome: 'Térreo', nota: 8.2, grave: 0, importante: 1, observacao: 0 }],
      achados: [
        {
          regraId: 'porta.canto',
          familia: 'portas',
          nivel: 'importante' as const,
          pavimentoId: 'lv_0',
          pavimentoNome: 'Térreo',
          titulo: 'Porta no canto',
          mensagem: 'Folga curta.',
          sugestao: 'Afastar.',
          elementoIds: ['o_1'],
        },
      ],
      rodada: 1,
    };

    await loja.getState().send('ajusta porta');
    const threadId = tr.envios[0]!.threadId;
    tr.emitir({ type: 'critic', threadId, report });
    tr.emitir({ type: 'done', threadId });

    expect(loja.getState().critico).toEqual(report);
    loja.getState().limparCritico();
    expect(loja.getState().critico).toBeNull();
  });

  it('send não persiste placeholder vazio e stop/desconexão limpam mensagem vazia do assistente', async () => {
    const tr = new TransporteFalso();
    const p = persistenciaFalsa();
    const loja = createChatStore({ persistence: p, transport: tr, prefs: null });
    await loja.getState().load('rascunho_1');
    loja.getState().renomearProjeto('uid_1');
    await loja.getState().send('crie uma casa');
    expect(loja.getState().streaming).toBe(true);
    // Persistência não guarda a bolha vazia "…" do assistente enquanto espera resposta.
    expect(p.dados.get(loja.getState().thread!.id)?.messages.map((m) => m.role)).toEqual(['user']);

    // Stop remove placeholder vazio e mantém o envio do usuário limpo.
    await loja.getState().stop();
    expect(loja.getState().streaming).toBe(false);
    expect(loja.getState().thread?.messages.map((m) => m.role)).toEqual(['user']);

    // Desconexão no meio de um stream também remove placeholder vazio.
    await loja.getState().send('segunda');
    expect(loja.getState().thread?.messages.at(-1)?.role).toBe('assistant');
    loja.getState().setTransport(null);
    expect(loja.getState().streaming).toBe(false);
    expect(loja.getState().thread?.messages.at(-1)?.role).toBe('user');
  });
});

suite('assistente externo no app instalado', () => {
  it('o pedido dele vira cartão e a resposta volta pelo mesmo canal, sem trocar o transporte do chat', async () => {
    const chat = createChatStore();
    const nativo = new TransporteFalso();
    const ponte = new TransporteFalso();
    chat.getState().setTransport(nativo);
    chat.getState().vincularAgenteExterno(ponte);
    ponte.emitir({ type: 'proposal', threadId: 'mcp:ses_1', proposalId: 'p1', title: 'Criar parede', summary: '1 parede' } as ChatEvent);
    expect(chat.getState().propostaExterna?.proposalId).toBe('p1');
    expect(chat.getState().painelAberto).toBe(true);

    await chat.getState().decidir(true);
    expect(ponte.decisoes).toEqual([{ proposalId: 'p1', apply: true }]);
    expect(nativo.decisoes).toEqual([]);
    expect(chat.getState().propostaExterna).toBeNull();

    chat.getState().definirConfirmar(false);
    expect(ponte.politicas.at(-1)).toBe(false);

    chat.getState().vincularAgenteExterno(null);
    await chat.getState().refreshInfo();
    expect(chat.getState().info?.configured).toBe(true);
  });
});

suite('registro do assistente externo', () => {
  it('o fim do pedido tira o cartão, fica registrado e o vencido vira aviso', () => {
    const chat = createChatStore();
    const ponte = new TransporteFalso();
    chat.getState().vincularAgenteExterno(ponte);
    const detalhe = { nome: 'Sala', itens: [{ op: 'criar', tipo: 'parede', n: 4 }] } as const;
    ponte.emitir({ type: 'proposal', threadId: 'mcp:ses_1', proposalId: 'p1', title: 'x', summary: '', detalhe } as ChatEvent);
    expect(chat.getState().propostaExterna?.detalhe).toEqual(detalhe);
    ponte.emitir({ type: 'proposalEnd', threadId: 'mcp', proposalId: 'p1', resultado: 'vencido', title: 'x', summary: '', detalhe } as ChatEvent);
    expect(chat.getState().propostaExterna).toBeNull();
    expect(chat.getState().avisoVencido?.proposalId).toBe('p1');
    expect(chat.getState().atividadeExterna.map((a) => a.resultado)).toEqual(['vencido']);
    chat.getState().dispensarAvisoVencido();
    expect(chat.getState().avisoVencido).toBeNull();
  });
});
