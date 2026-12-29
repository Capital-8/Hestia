/**
 * Store da `RenderSession` (F1.12): preparação, pausas, câmera silenciosa, still com pins/progresso/
 * cancelamento/timeout, confirmação de fechamento e falha de backend.
 */

import { describe, expect, it, vi } from 'vitest';
import { cleanRenderSettings, renderSettingsHash, type RenderSettings } from '@hestia/plugin-api';
import type { BackendRender, RelogioSessao } from './boot.ts';
import { RenderSessionStore, PAUSA_OCULTA_MS } from './store.ts';
import { CANCELAMENTO_SEGURO_MS, MARGEM_TIMEOUT_JOB_MS, PARAR_SALVAR_SEGURO_MS, PRAZO_ACEITE_JOB_MS } from './jobController.ts';
import type { RenderHelloResumo } from './types.ts';
import { cenaDeTeste, SETTINGS_TESTE } from './testkit.ts';
import pinsFixture from '../../../../../tests/render/fixtures/job.pins.json';

async function assentar(): Promise<void> {
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
}

class RelogioFalso implements RelogioSessao {
  t = 0;
  private proximo = 1;
  private tarefas = new Map<number, { quando: number; fn: () => void }>();

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.proximo++;
    this.tarefas.set(id, { quando: this.t + ms, fn });
    return id;
  }

  clearTimeout(id: unknown): void {
    if (typeof id === 'number') this.tarefas.delete(id);
  }

  agora(): number {
    return this.t;
  }

  avancar(ms: number): void {
    const alvo = this.t + ms;
    for (;;) {
      let escolhida: [number, { quando: number; fn: () => void }] | null = null;
      for (const item of this.tarefas) {
        if (item[1].quando > alvo) continue;
        if (!escolhida || item[1].quando < escolhida[1].quando) escolhida = item;
      }
      if (!escolhida) break;
      this.tarefas.delete(escolhida[0]);
      this.t = escolhida[1].quando;
      escolhida[1].fn();
    }
    this.t = alvo;
  }
}

class BackendFalso implements BackendRender {
  enviados: Record<string, unknown>[] = [];
  iniciarChamadas = 0;
  fecharChamadas = 0;
  private mensagens = new Set<(m: Record<string, unknown>) => void>();
  private fechamentos = new Set<(motivo: string) => void>();

  constructor(private readonly respostaHello: RenderHelloResumo | null = { protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'shm' }) {}

  async iniciar(): Promise<void> {
    this.iniciarChamadas += 1;
    // O `welcome` é host→plugin: este fake só o recebe (como o `render-service` real).
  }

  enviar(mensagem: Record<string, unknown>): void {
    this.enviados.push(mensagem);
  }

  aoMensagem(ouvinte: (m: Record<string, unknown>) => void): () => void {
    this.mensagens.add(ouvinte);
    return () => this.mensagens.delete(ouvinte);
  }

  aoFechar(ouvinte: (motivo: string) => void): () => void {
    this.fechamentos.add(ouvinte);
    return () => this.fechamentos.delete(ouvinte);
  }

  hello(): RenderHelloResumo | null {
    return this.respostaHello;
  }

  async fechar(): Promise<void> {
    this.fecharChamadas += 1;
  }

  emitir(mensagem: Record<string, unknown>): void {
    this.mensagens.forEach((ouvinte) => ouvinte(mensagem));
  }

  derrubar(motivo = 'processo morreu'): void {
    this.fechamentos.forEach((ouvinte) => ouvinte(motivo));
  }

  de(tipo: string): Record<string, unknown>[] {
    return this.enviados.filter((m) => m.t === tipo);
  }
}

interface SessaoAberta {
  store: RenderSessionStore;
  backend: BackendFalso;
  relogio: RelogioFalso;
}

async function abrirPronta(opcoes: { deadlineMs?: number; dicaCena?: number; dir?: string } = {}): Promise<SessaoAberta> {
  const backend = new BackendFalso();
  const relogio = new RelogioFalso();
  const store = new RenderSessionStore({
    backend,
    relogio,
    deadlineMs: opcoes.deadlineMs ?? 1_000,
    criarJobId: (_agora, sequencia) => `job-${sequencia}`,
  });
  const abertura = store.abrir({
    cena: cenaDeTeste(opcoes.dicaCena ?? 3),
    settings: SETTINGS_TESTE,
    captureDraft: { dir: opcoes.dir ?? '/tmp/render', basename: 'teste', formats: ['png'], samples: 32 },
  });
  await assentar();
  store.primeiroFrameApresentado();
  await abertura;
  await assentar();
  return { store, backend, relogio };
}

/** Cena com uma parede a mais (edição real); o diff v2 (`upserts`/`removes`) gera um delta. */
function cenaComParedeExtra(revisao: number): ReturnType<typeof cenaDeTeste> {
  const base = cenaDeTeste(revisao);
  return { ...base, entities: [...base.entities, { ...base.entities[0]!, id: 'parede-extra' }] };
}

const arquivo = (): Record<string, unknown> => ({
  kind: 'image',
  format: 'png',
  path: '/tmp/render/a.png',
  width: 1920,
  height: 1080,
  bytes: 10,
  hash: `blake3:${'a'.repeat(64)}`,
});

function doneValido(jobId: string, hash: string, revisao = 3): Record<string, unknown> {
  return {
    t: 'render.job.done',
    jobId,
    kind: 'still',
    sceneRevision: revisao,
    settingsHash: hash,
    seed: 42,
    frameIndex: 0,
    outputs: [arquivo()],
    stats: { ms: 10, backend: 'vulkan' },
  };
}

describe('RenderSessionStore — preparação (E1/E2)', () => {
  it('abre com cena, prepara e chega em preview com a câmera enquadrada', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    const abertura = store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: '/tmp/render' } });
    await assentar();
    expect(store.estado()).toBe('preparing');
    expect(store.snapshot().etapa).toBe('primeiro-frame');
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().sceneRevision).toBe(3);
    expect(store.snapshot().firstFrameAt).toBe(0);
    expect(backend.de('scene.snapshot')).toHaveLength(1);
    expect(backend.de('render.settings.set')).toHaveLength(1);
    expect(backend.de('camera.update')).toHaveLength(1);
  });

  it('primeiro feedback vem antes de qualquer espera (E2)', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    const estados: string[] = [];
    store.assinar((s) => estados.push(s.state));
    const abertura = store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE });
    expect(estados).toContain('preparing');
    expect(store.estado()).toBe('preparing');
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(store.estado()).toBe('preview');
  });

  it('projeto sem geometria fica idle e não sobe backend (E1)', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    const cena = { ...cenaDeTeste(), entities: [] };
    await store.abrir({ cena, settings: SETTINGS_TESTE });
    expect(store.estado()).toBe('idle');
    expect(backend.iniciarChamadas).toBe(0);
  });

  it('cancelar a preparação encerra o backend e volta a idle', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    const abertura = store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE });
    await assentar();
    await store.cancelarPreparacao();
    await abertura;
    await assentar();
    expect(store.estado()).toBe('idle');
    expect(backend.fecharChamadas).toBe(1);
    expect(store.snapshot().backend.estado).toBe('ausente');
  });
});

describe('RenderSessionStore — settingsHash sobre o objeto limpo (captura)', () => {
  it('usa o hash do mesmo settings que o fio envia, não o do objeto bruto', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    // Campo que a allowlist do serde (`cleanRenderSettings`) descarta: o hash bruto difere do fio.
    const sujo = {
      ...SETTINGS_TESTE,
      debugDaInterface: { aberto: true, aba: 'qualidade' },
    } as unknown as RenderSettings;
    expect(renderSettingsHash(sujo)).not.toBe(renderSettingsHash(cleanRenderSettings(sujo)));

    const abertura = store.abrir({ cena: cenaDeTeste(), settings: sujo, captureDraft: { dir: '/tmp/render' } });
    await assentar();
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();

    const enviado = backend.de('render.settings.set').at(-1)!.settings;
    const hashDoFio = renderSettingsHash(enviado);
    expect(hashDoFio).toBe(renderSettingsHash(cleanRenderSettings(sujo)));
    expect(store.snapshot().settingsHash).toBe(hashDoFio);
    expect(store.snapshot().settingsHash).not.toBe(renderSettingsHash(sujo));

    // A captura usa o mesmo hash pinado; se fosse o do objeto bruto, `montarPedidoStill` recusaria.
    const id = store.iniciarStill();
    const pedido = backend.de('render.still.request').at(-1)!;
    expect(id).not.toBeNull();
    expect(pedido.settingsHash).toBe(renderSettingsHash(pedido.settings));
    expect(pedido.settingsHash).toBe(hashDoFio);
  });
});

describe('RenderSessionStore — pausas (§3.8, E3)', () => {
  it('aba oculta pausa após 5 s e retoma ao voltar', async () => {
    const { store, relogio } = await abrirPronta();
    store.abaOculta();
    relogio.avancar(PAUSA_OCULTA_MS - 1);
    expect(store.estado()).toBe('preview');
    relogio.avancar(1);
    expect(store.snapshot()).toMatchObject({ state: 'paused', pauseReason: 'hidden' });
    store.abaVisivel();
    expect(store.snapshot()).toMatchObject({ state: 'preview', pauseReason: null });
  });

  it('pausa manual não retoma com aba visível/ativa', async () => {
    const { store } = await abrirPronta();
    store.pausar();
    expect(store.snapshot()).toMatchObject({ state: 'paused', pauseReason: 'user' });
    store.abaVisivel();
    store.abaAtiva();
    expect(store.snapshot()).toMatchObject({ state: 'paused', pauseReason: 'user' });
    store.retomar();
    expect(store.estado()).toBe('preview');
  });

  it('aba inativa e galeria retomam só pelo evento correspondente', async () => {
    const { store } = await abrirPronta();
    store.abaInativa();
    expect(store.snapshot().pauseReason).toBe('inactive');
    store.abaVisivel();
    expect(store.snapshot().pauseReason).toBe('inactive');
    store.abaAtiva();
    expect(store.estado()).toBe('preview');

    store.abrirGaleria();
    expect(store.snapshot().pauseReason).toBe('gallery');
    store.abaVisivel();
    expect(store.snapshot().pauseReason).toBe('gallery');
    store.fecharGaleria();
    expect(store.estado()).toBe('preview');
  });
});

describe('RenderSessionStore — câmera (T-V1-037)', () => {
  it('navegar não notifica a UI nem toca no projeto; o envio é coalescido a ≤60 Hz', async () => {
    const { store, backend, relogio } = await abrirPronta();
    let notificacoes = 0;
    const cancelarAssinatura = store.assinar(() => {
      notificacoes += 1;
    });
    notificacoes = 0;
    let camera = store.cameraAtual();
    for (let i = 0; i < 60; i += 1) {
      camera = { ...camera, position: { ...camera.position, x: camera.position.x + 0.1 } };
      store.definirCamera(camera);
      relogio.avancar(16);
    }
    relogio.avancar(100);
    expect(notificacoes).toBe(0);
    // premissa atualizada: envio a 60 Hz (intervalo de 16 ms) em vez de 30 Hz; ver render-impl-decisoes.md
    expect(backend.de('camera.update').length).toBeLessThanOrEqual(62);
    const ultimo = backend.de('camera.update').at(-1)!;
    expect((ultimo.camera as { position: { x: number } }).position.x).toBeCloseTo(store.cameraAtual().position.x, 5);
    cancelarAssinatura();
  });

  it('delta de cena não reseta nem altera a câmera (E3/T-V1-037)', async () => {
    const { store, backend } = await abrirPronta();
    const antes = store.cameraAtual();
    store.aplicarDelta({ baseRevision: 3, revision: 4, ops: [] });
    expect(store.cameraAtual()).toEqual(antes);
    expect(store.snapshot().sceneRevision).toBe(4);
    expect(backend.de('scene.delta')).toHaveLength(1);
  });

  it('durante o still a câmera fica travada', async () => {
    const { store } = await abrirPronta();
    const antes = store.cameraAtual();
    store.iniciarStill();
    const durante = { ...antes, position: { ...antes.position, x: 99 } };
    store.definirCamera(durante);
    expect(store.cameraAtual().position.x).toBe(antes.position.x);
  });
});

describe('RenderSessionStore — still (T-V1-008/T-V1-010)', () => {
  it('monta o request com os pins da cena, câmera e settings', async () => {
    const { store, backend } = await abrirPronta();
    const id = store.iniciarStill();
    expect(id).toBe('job-1');
    expect(store.estado()).toBe('rendering-still');
    const pedido = backend.de('render.still.request').at(-1)!;
    const snapshot = store.snapshot();
    expect(pedido).toMatchObject({
      jobId: id,
      sceneRevision: 3,
      cameraRev: snapshot.cameraRev,
      settingsRev: snapshot.settingsRev,
      settingsHash: renderSettingsHash(SETTINGS_TESTE),
      deterministic: true,
      seed: 42,
    });
    expect(pedido.camera).toEqual(snapshot.camera);
    expect(JSON.stringify(pedido)).not.toContain('data:image');
    expect(pedido.output).toMatchObject({ layers: [], layerFormat: 'exr', objectIdMap: false, width: 1920, height: 1080 });
  });

  it('progresso é monotônico e notifica no máximo a 10 Hz', async () => {
    const { store, backend, relogio } = await abrirPronta();
    const id = store.iniciarStill()!;
    const fracoes: number[] = [];
    store.assinar((s) => {
      if (s.job) fracoes.push(s.job.fraction);
    });
    backend.emitir({ t: 'render.job.accepted', jobId: id, kind: 'still', sceneRevision: 3 });
    for (let i = 0; i < 100; i += 1) {
      backend.emitir({ t: 'render.job.progress', jobId: id, phase: 'rendering', fraction: 0.2 + i * 0.005 });
    }
    expect(fracoes.length).toBeLessThanOrEqual(3);
    relogio.avancar(100);
    backend.emitir({ t: 'render.job.progress', jobId: id, phase: 'rendering', fraction: 0.1 });
    backend.emitir({ t: 'render.job.progress', jobId: id, phase: 'rendering', fraction: 0.8 });
    const atual = store.snapshot().job!;
    expect(atual.fraction).toBeCloseTo(0.8, 5);
    expect(fracoes.every((f, i) => i === 0 || f >= fracoes[i - 1]!)).toBe(true);
  });

  it('done vence a corrida com cancel e mantém o resultado', async () => {
    const { store, backend } = await abrirPronta();
    const id = store.iniciarStill()!;
    const hash = store.snapshot().settingsHash!;
    store.cancelarStill();
    expect(store.snapshot().job?.cancelRequested).toBe(true);
    expect(backend.de('render.cancel').length).toBe(1);
    backend.emitir(doneValido(id, hash));
    await assentar();
    expect(store.estado()).toBe('done');
    expect(store.snapshot().result?.outputs).toHaveLength(1);
    backend.emitir({ t: 'render.job.error', jobId: id, code: 'cancelled', message: 'cancelado', retryable: false });
    await assentar();
    expect(store.estado()).toBe('done');
    expect(store.snapshot().result).not.toBeNull();
  });

  it('cancelamento confirmado volta à prévia e aplica deltas pendentes', async () => {
    const { store, backend } = await abrirPronta();
    const id = store.iniciarStill()!;
    store.aplicarDelta({ baseRevision: 3, revision: 4, ops: [] });
    expect(store.snapshot().pendingDeltas).toBe(true);
    expect(backend.de('scene.delta')).toHaveLength(0);
    store.cancelarStill();
    backend.emitir({ t: 'render.job.error', jobId: id, code: 'cancelled', message: 'cancelado', retryable: false });
    await assentar();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().sceneRevision).toBe(4);
    expect(store.snapshot().pendingDeltas).toBe(false);
    expect(backend.de('scene.delta')).toHaveLength(1);
  });

  it('delta de cena durante o still é enfileirado e aplicado ao voltar', async () => {
    const { store, backend } = await abrirPronta();
    const id = store.iniciarStill()!;
    store.definirCena(cenaComParedeExtra(9));
    expect(store.snapshot()).toMatchObject({ pendingDeltas: true, sceneRevision: 3 });
    expect(backend.de('scene.snapshot')).toHaveLength(1);
    expect(backend.de('scene.delta')).toHaveLength(0);
    backend.emitir({ t: 'render.job.error', jobId: id, code: 'cancelled', message: 'cancelado', retryable: false });
    await assentar();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().sceneRevision).toBe(9);
    // Revisão do fio = base + 1 (o delta parte do que o backend aplicou); a revisão local segue 9.
    expect(backend.de('scene.delta')).toHaveLength(1);
    expect(backend.de('scene.delta')[0]).toMatchObject({ sceneRevision: 4, upserts: [{ id: 'parede-extra' }], removes: [] });
  });

  it('erro de job vira error com escopo job; retry cria novo job e dismiss volta à prévia', async () => {
    const { store, backend } = await abrirPronta();
    const id = store.iniciarStill()!;
    backend.emitir({ t: 'render.job.error', jobId: id, code: 'io', message: 'disco cheio', retryable: true });
    await assentar();
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ scope: 'job', code: 'io', retryable: true });
    store.retentarStill();
    await assentar();
    expect(store.estado()).toBe('rendering-still');
    expect(store.snapshot().job?.jobId).toBe('job-2');
    backend.emitir({ t: 'render.job.error', jobId: 'job-2', code: 'invalid_settings', message: 'inválido', retryable: false });
    await assentar();
    expect(store.snapshot().error?.scope).toBe('job');
    store.dispensarErro();
    await assentar();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().error).toBeNull();
  });

  it('pedido de captura que o renderizador nunca aceita falha em 15 s em vez de ficar em 0 %', async () => {
    const { store, backend, relogio } = await abrirPronta({ deadlineMs: 600_000 });
    store.iniciarStill();
    await assentar();
    expect(store.estado()).toBe('rendering-still');
    relogio.avancar(PRAZO_ACEITE_JOB_MS - 100);
    await assentar();
    expect(store.estado()).toBe('rendering-still');
    relogio.avancar(200);
    await assentar();
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ scope: 'job', code: 'timeout' });
    expect(String(store.snapshot().error?.message)).toContain('não aceitou');
    expect(backend.de('render.cancel').length).toBe(1);
  });

  it('com o `accepted` o prazo de aceite não dispara (a captura longa segue)', async () => {
    const { store, backend, relogio } = await abrirPronta({ deadlineMs: 600_000 });
    const id = store.iniciarStill()!;
    backend.emitir({ t: 'render.job.accepted', jobId: id, kind: 'still' });
    relogio.avancar(PRAZO_ACEITE_JOB_MS * 3);
    await assentar();
    expect(store.estado()).toBe('rendering-still');
    expect(backend.de('render.cancel').length).toBe(0);
  });

  it('timeout local pede cancelamento e reporta timeout', async () => {
    const { store, backend, relogio } = await abrirPronta({ deadlineMs: 100 });
    store.iniciarStill();
    relogio.avancar(100 + MARGEM_TIMEOUT_JOB_MS + 1);
    await assentar();
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ scope: 'job', code: 'timeout', retryable: true });
    expect(backend.de('render.cancel').length).toBe(1);
  });

  it('W71: cancelar sem resposta encerra no timeout de segurança (8 s) e volta à prévia', async () => {
    const { store, backend, relogio } = await abrirPronta();
    expect(CANCELAMENTO_SEGURO_MS).toBe(8_000);
    store.iniciarStill();
    store.cancelarStill();
    expect(store.snapshot().job?.cancelRequested).toBe(true);
    relogio.avancar(CANCELAMENTO_SEGURO_MS - 1);
    await assentar();
    expect(store.estado()).toBe('rendering-still');
    expect(store.snapshot().job).not.toBeNull();
    relogio.avancar(1);
    await assentar();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().job).toBeNull();
    expect(store.snapshot().error).toBeNull();
    expect(backend.de('render.cancel')).toHaveLength(1);
  });

  it('W71: parar e salvar sem resposta encerra a faixa no timeout e reporta timeout', async () => {
    const { store, relogio } = await abrirPronta();
    expect(PARAR_SALVAR_SEGURO_MS).toBe(8_000);
    store.iniciarStill();
    store.pararESalvarStill();
    expect(store.snapshot().job?.stopRequested).toBe(true);
    relogio.avancar(PARAR_SALVAR_SEGURO_MS);
    await assentar();
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ scope: 'job', code: 'timeout' });
  });

  it('fechar com job pede confirmação e só então cancela/encerra (E6)', async () => {
    const { store, backend } = await abrirPronta();
    store.iniciarStill();
    expect(store.precisaConfirmacaoFechamento()).toBe(true);
    expect(store.fechar()).toBe('confirmar');
    expect(store.estado()).toBe('rendering-still');
    expect(store.fechar({ confirmar: true })).toBe('fechado');
    await assentar();
    expect(store.estado()).toBe('idle');
    expect(backend.de('render.cancel').length).toBe(1);
    expect(backend.fecharChamadas).toBe(1);
  });
});

describe('RenderSessionStore — falhas de backend', () => {
  it('queda do backend vira error de sessão sem perder o diagnóstico', async () => {
    const { store, backend } = await abrirPronta();
    backend.derrubar('o processo caiu');
    await assentar();
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ scope: 'session', code: 'backend_crash', message: 'o processo caiu' });
    expect(store.snapshot().backend.estado).toBe('falha');
  });

  it('settings durante o still é recusado; antes/depois aplica e reenvia', async () => {
    const { store, backend } = await abrirPronta();
    store.iniciarStill();
    expect(store.definirSettings(SETTINGS_TESTE, 9)).toBe(false);
    expect(backend.de('render.settings.set')).toHaveLength(1);
    store.cancelarStill();
    backend.emitir({ t: 'render.job.error', jobId: 'job-1', code: 'cancelled', message: 'cancelado', retryable: false });
    await assentar();
    expect(store.definirSettings(SETTINGS_TESTE, 9)).toBe(true);
    expect(backend.de('render.settings.set').at(-1)).toMatchObject({ settingsRev: 9 });
  });
});

describe('RenderSessionStore — delta em estados que não desenham (A1)', () => {
  it('delta em preparing fica pendente e é enviado com a revisão nova depois do primeiro frame', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    const abertura = store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: '/tmp/render' } });
    await assentar();
    expect(store.estado()).toBe('preparing');
    store.aplicarDelta({ baseRevision: 3, revision: 4, ops: [] });
    expect(store.snapshot()).toMatchObject({ state: 'preparing', pendingDeltas: true, sceneRevision: 3 });
    expect(backend.de('scene.delta')).toHaveLength(0);
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(store.snapshot()).toMatchObject({ state: 'preview', sceneRevision: 4, pendingDeltas: false });
    expect(backend.de('scene.snapshot')).toHaveLength(1);
    expect(backend.de('scene.delta')).toHaveLength(1);
    expect(backend.de('scene.delta')[0]!.delta).toMatchObject({ baseRevision: 3, revision: 4 });
  });

  it('delta e cena em error de job ficam pendentes e são enviados ao dispensar', async () => {
    const { store, backend } = await abrirPronta();
    const id = store.iniciarStill()!;
    backend.emitir({ t: 'render.job.error', jobId: id, code: 'io', message: 'disco cheio', retryable: true });
    await assentar();
    expect(store.estado()).toBe('error');
    store.aplicarDelta({ baseRevision: 3, revision: 4, ops: [] });
    expect(store.snapshot()).toMatchObject({ state: 'error', pendingDeltas: true, sceneRevision: 3 });
    expect(backend.de('scene.delta')).toHaveLength(0);
    store.dispensarErro();
    await assentar();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot()).toMatchObject({ sceneRevision: 4, pendingDeltas: false });
    expect(backend.de('scene.delta')).toHaveLength(1);
  });

  it('definirCena em error não fala com o backend até voltar a desenhar', async () => {
    const { store, backend } = await abrirPronta();
    const id = store.iniciarStill()!;
    backend.emitir({ t: 'render.job.error', jobId: id, code: 'io', message: 'disco cheio', retryable: true });
    await assentar();
    store.definirCena(cenaComParedeExtra(9));
    expect(store.snapshot()).toMatchObject({ pendingDeltas: true, sceneRevision: 3 });
    expect(backend.de('scene.snapshot')).toHaveLength(1);
    expect(backend.de('scene.delta')).toHaveLength(0);
    store.dispensarErro();
    await assentar();
    expect(store.snapshot().sceneRevision).toBe(9);
    expect(backend.de('scene.delta')).toHaveLength(1);
  });
});

describe('RenderSessionStore — primeiro frame e settings/câmera em preparing (M2/M4)', () => {
  it('frame precoce no snapshot preparing encontra o sinal e não vira timeout', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    let chamou = false;
    store.assinar((snapshot) => {
      if (chamou || snapshot.state !== 'preparing') return;
      chamou = true;
      store.primeiroFrameApresentado();
    });
    const abertura = store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: '/tmp/render' } });
    await abertura;
    await assentar();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().frames).toBeGreaterThanOrEqual(1);
  });

  it('settings e câmera mudados em preparing são reenviados e as revisões não regridem', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    const abertura = store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: '/tmp/render' } });
    await assentar();
    const settings2 = { ...SETTINGS_TESTE, quality: { ...SETTINGS_TESTE.quality, preview: 'high' as const } };
    const camera2 = { ...store.cameraAtual(), position: { x: 99, y: 99, z: 99 } };
    expect(store.definirSettings(settings2, 7)).toBe(true);
    store.definirCamera(camera2);
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().settingsRev).toBe(7);
    expect(backend.de('render.settings.set').at(-1)).toMatchObject({ settingsRev: 7, settings: settings2 });
    const cameraAtual = backend.de('camera.update').at(-1)!;
    expect(cameraAtual.camera).toMatchObject({ position: { x: 99, y: 99, z: 99 } });
    expect(store.snapshot().cameraRev).toBe(Number(cameraAtual.cameraRev));
    expect(store.snapshot().cameraRev).toBeGreaterThanOrEqual(1);
  });
});

describe('RenderSessionStore — salvaguarda do renderizador travado (primeiro quadro não chega)', () => {
  /** Backend que sabe responder a `ping` e reiniciar o processo (como o supervisor real). */
  class BackendTravavel extends BackendFalso {
    reinicios: string[] = [];
    constructor(private readonly responde: boolean) {
      super();
    }

    async pingar(): Promise<boolean> {
      return this.responde;
    }

    async reiniciarProcesso(motivo: string): Promise<void> {
      this.reinicios.push(motivo);
    }
  }

  it('sem primeiro quadro e sem resposta ao ping, a 40 % do teto reinicia o processo e reenvia a cena sozinho', async () => {
    const backend = new BackendTravavel(false);
    const relogio = new RelogioFalso();
    const store = new RenderSessionStore({ backend, relogio, timeoutPreparoMs: 5_000 });
    const abertura = store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: '/tmp/render' } });
    await assentar();
    expect(backend.de('scene.snapshot')).toHaveLength(1);
    relogio.avancar(1_900); // ainda antes do ponto de verificação (2 000 ms)
    await assentar();
    expect(backend.reinicios).toHaveLength(0);
    relogio.avancar(200); // passa dos 40 % do teto sem primeiro quadro
    await assentar();
    // A cena foi reenviada na nova tentativa e o usuário não viu erro.
    expect(backend.reinicios).toHaveLength(1);
    expect(backend.de('scene.snapshot')).toHaveLength(2);
    expect(backend.de('welcome')).toHaveLength(2);
    expect(store.estado()).toBe('preparing');
    expect(store.snapshot().error).toBeNull();
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(store.estado()).toBe('preview');
  });

  it('o renderizador responde ao ping: não reinicia e o erro de timeout aparece no teto', async () => {
    const backend = new BackendTravavel(true);
    const relogio = new RelogioFalso();
    const store = new RenderSessionStore({ backend, relogio, timeoutPreparoMs: 5_000 });
    void store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: '/tmp/render' } });
    await assentar();
    relogio.avancar(4_900);
    await assentar();
    expect(backend.reinicios).toHaveLength(0);
    expect(store.estado()).toBe('preparing');
    relogio.avancar(200);
    await assentar();
    expect(backend.reinicios).toHaveLength(0);
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ scope: 'session', code: 'timeout' });
  });

  it('o reinício acontece uma vez e NÃO zera o relógio: o erro aparece dentro do teto total', async () => {
    const backend = new BackendTravavel(false);
    const relogio = new RelogioFalso();
    const store = new RenderSessionStore({ backend, relogio, timeoutPreparoMs: 5_000 });
    void store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: '/tmp/render' } });
    await assentar();
    relogio.avancar(2_100);
    await assentar();
    expect(backend.reinicios).toHaveLength(1);
    expect(store.estado()).toBe('preparing');
    // Restante do teto = 5 000 − 2 000 (ponto de verificação) − 2 000 (prazo do ping) = 1 000 ms, nunca mais que isso.
    relogio.avancar(800);
    await assentar();
    expect(store.estado()).toBe('preparing');
    relogio.avancar(400);
    await assentar();
    expect(backend.reinicios).toHaveLength(1);
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ code: 'timeout' });
  });
});

describe('RenderSessionStore — T-V1-008 no fio (pins, stale_*, busy)', () => {
  it('pins do request batem com job.pins.json', async () => {
    const { store, backend } = await abrirPronta();
    store.iniciarStill();
    const pedido = backend.de('render.still.request').at(-1)!;
    expect(pedido).toMatchObject({
      sceneRevision: pinsFixture.sceneRevision,
      cameraRev: pinsFixture.cameraRev,
      settingsRev: pinsFixture.settingsRev,
      settingsHash: pinsFixture.settingsHash,
      output: pinsFixture.output,
    });
    expect(store.snapshot().settingsHash).toBe(pinsFixture.settingsHash);
  });

  it.each(['stale_scene', 'stale_camera', 'stale_settings'])(
    '%s vira error de escopo job e preserva a cena',
    async (code) => {
      const { store, backend } = await abrirPronta();
      const primeiro = store.iniciarStill()!;
      backend.emitir({ t: 'render.job.error', jobId: primeiro, code, message: `pin fora de ordem: ${code}`, retryable: true });
      await assentar();
      // Rede de segurança: a 1ª recusa de pins refaz o pedido sem mostrar erro; só a 2ª aparece.
      expect(store.estado()).toBe('rendering-still');
      expect(store.snapshot().error).toBeNull();
      const id = store.snapshot().job!.jobId;
      expect(id).not.toBe(primeiro);
      backend.emitir({ t: 'render.job.error', jobId: id, code, message: `pin fora de ordem: ${code}`, retryable: true });
      await assentar();
      expect(store.estado()).toBe('error');
      expect(store.snapshot().error).toMatchObject({ scope: 'job', code, jobId: id, retryable: true });
      expect(store.snapshot().sceneRevision).toBe(3);
      store.dispensarErro();
      await assentar();
      expect(store.estado()).toBe('preview');
      expect(store.snapshot().sceneRevision).toBe(3);
    },
  );

  it('segundo still com job ativo é recusado (busy local)', async () => {
    const { store } = await abrirPronta();
    expect(store.iniciarStill()).toBe('job-1');
    expect(store.iniciarStill()).toBeNull();
    expect(store.estado()).toBe('rendering-still');
  });

  it('galeria em done não inventa paused(gallery) e mantém o resultado em foco (M1)', async () => {
    const { store, backend } = await abrirPronta();
    const id = store.iniciarStill()!;
    backend.emitir(doneValido(id, store.snapshot().settingsHash!));
    await assentar();
    expect(store.estado()).toBe('done');
    store.abrirGaleria();
    expect(store.snapshot()).toMatchObject({ state: 'done', pauseReason: null });
    expect(store.snapshot().result).not.toBeNull();
    store.fecharGaleria();
    expect(store.estado()).toBe('done');
  });

  it('com a captura pronta o motor para, também na galeria e em outra aba, e volta com a prévia', async () => {
    const { store, backend } = await abrirPronta();
    const pausas = (): number[] => [backend.de('render.preview.pause').length, backend.de('render.preview.resume').length];
    const id = store.iniciarStill()!;
    expect(pausas()).toEqual([0, 0]);
    backend.emitir(doneValido(id, store.snapshot().settingsHash!));
    await assentar();
    expect(store.estado()).toBe('done');
    expect(pausas()).toEqual([1, 0]);
    store.abrirGaleria();
    store.fecharGaleria();
    store.abaInativa();
    store.abaAtiva();
    expect(pausas()).toEqual([1, 0]);
    store.voltarParaPrevia();
    await assentar();
    expect(store.estado()).toBe('preview');
    expect(pausas()).toEqual([1, 1]);
  });

  it('done que chega depois de cancelled é descartado com registro e não muda o estado (R3)', async () => {
    const { store, backend } = await abrirPronta();
    const id = store.iniciarStill()!;
    store.cancelarStill();
    backend.emitir({ t: 'render.job.error', jobId: id, code: 'cancelled', message: 'cancelado', retryable: false });
    await assentar();
    expect(store.estado()).toBe('preview');
    const registro = vi.spyOn(console, 'debug').mockImplementation(() => undefined);
    try {
      backend.emitir(doneValido(id, store.snapshot().settingsHash!));
      await assentar();
      expect(registro).toHaveBeenCalled();
      expect(store.estado()).toBe('preview');
      expect(store.snapshot().result).toBeNull();
    } finally {
      registro.mockRestore();
    }
  });
});

describe('RenderSessionStore — pasta de saída e allowlist (R1)', () => {
  it('canonicaliza a raiz do welcome e a pasta do pedido', async () => {
    const { store, backend } = await abrirPronta({ dir: '/tmp/render/./sub/../' });
    expect(backend.de('welcome')[0]).toMatchObject({ render: { outputRoots: ['/tmp/render'] } });
    expect(store.snapshot().captureDraft.dir).toBe('/tmp/render');
    expect(store.iniciarStill()).toBe('job-1');
    expect(backend.de('render.still.request').at(-1)!.output).toMatchObject({ dir: '/tmp/render' });
  });

  it('troca de pasta fora das raízes vira bad_output sem pedido no fio (aviso, não falha de sessão)', async () => {
    const { store, backend } = await abrirPronta();
    expect(store.iniciarStill({ dir: '/tmp/fora' })).toBeNull();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().error).toMatchObject({ scope: 'job', code: 'bad_output' });
    expect(store.snapshot().error!.message).toContain('/tmp/fora');
    expect(backend.de('render.still.request')).toHaveLength(0);
  });

  it('F1.20/D2: captura recusada não derruba a prévia e a próxima captura válida funciona', async () => {
    const { store, backend } = await abrirPronta();
    expect(store.iniciarStill({ dir: '/tmp/fora' })).toBeNull();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().error).toMatchObject({ scope: 'job', code: 'bad_output' });
    expect(store.iniciarStill({ dir: '/tmp/render/sub' })).toBe('job-1');
    expect(store.snapshot().error).toBeNull();
    expect(backend.de('render.still.request')).toHaveLength(1);
  });

  it('F1.20/D1: sem pasta no rascunho o desktop usa a pasta padrão como raiz do welcome e destino do still', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({
      backend,
      relogio: new RelogioFalso(),
      criarJobId: (_agora, sequencia) => `job-${sequencia}`,
      pastaSaidaPadrao: async () => '/home/teste/Documents/Hestia/Renderizacoes',
    });
    const abertura = store.abrir({ cena: cenaDeTeste(3), settings: SETTINGS_TESTE, captureDraft: { basename: 'teste', formats: ['png'], samples: 32 } });
    await assentar();
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(backend.de('welcome')[0]).toMatchObject({ render: { outputRoots: ['/home/teste/Documents/Hestia/Renderizacoes'] } });
    expect(store.iniciarStill()).toBe('job-1');
    expect(backend.de('render.still.request').at(-1)!.output).toMatchObject({ dir: '/home/teste/Documents/Hestia/Renderizacoes' });
  });

  it('F1.20/D1: sem pasta e sem padrão a captura avisa e a prévia segue (sem pedido no fio)', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso(), pastaSaidaPadrao: async () => null });
    const abertura = store.abrir({ cena: cenaDeTeste(3), settings: SETTINGS_TESTE, captureDraft: { basename: 'teste', formats: ['png'], samples: 32 } });
    await assentar();
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(store.iniciarStill()).toBeNull();
    expect(store.estado()).toBe('preview');
    expect(store.snapshot().error).toMatchObject({ scope: 'job', code: 'bad_output' });
    expect(store.snapshot().error!.message).toContain('pasta de saída obrigatória');
    expect(backend.de('render.still.request')).toHaveLength(0);
  });

  it('W71: cria a pasta pedida antes do welcome e usa o caminho canonicalizado', async () => {
    const backend = new BackendFalso();
    const chamadas: Array<string | null> = [];
    const store = new RenderSessionStore({
      backend,
      relogio: new RelogioFalso(),
      prepararPastaSaida: async (dir) => {
        chamadas.push(dir);
        return { dir: '/tmp/projeto-canonico/Renders', fallback: false };
      },
    });
    const abertura = store.abrir({
      cena: cenaDeTeste(3),
      settings: SETTINGS_TESTE,
      captureDraft: { dir: '/tmp/projeto/Renders', basename: 'teste', formats: ['png'], samples: 32 },
    });
    await assentar();
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(chamadas).toEqual(['/tmp/projeto/Renders']);
    expect(backend.de('welcome')[0]).toMatchObject({ render: { outputRoots: ['/tmp/projeto-canonico/Renders'] } });
    expect(store.snapshot().captureDraft.dir).toBe('/tmp/projeto-canonico/Renders');
    expect(store.snapshot().error).toBeNull();
  });

  it('W71: pasta pedida que falha cai na padrão do host e avisa com fallback', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({
      backend,
      relogio: new RelogioFalso(),
      prepararPastaSaida: async () => ({ dir: '/tmp/padrao-renderizacoes', fallback: true }),
    });
    const abertura = store.abrir({
      cena: cenaDeTeste(3),
      settings: SETTINGS_TESTE,
      captureDraft: { dir: '/tmp/projeto/Renders', basename: 'teste', formats: ['png'], samples: 32 },
    });
    await assentar();
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(backend.de('welcome')[0]).toMatchObject({ render: { outputRoots: ['/tmp/padrao-renderizacoes'] } });
    expect(store.snapshot().captureDraft.dir).toBe('/tmp/padrao-renderizacoes');
    expect(store.snapshot().error).toMatchObject({ scope: 'job', code: 'bad_output', detail: { fallback: true, dir: '/tmp/padrao-renderizacoes' } });
    expect(store.estado()).toBe('preview');
  });

  it('troca dentro da raiz é aceita e canonicalizada (`..` não escapa)', async () => {
    const { store, backend } = await abrirPronta();
    expect(store.iniciarStill({ dir: '/tmp/render/./sub/..' })).toBe('job-1');
    const pedido = backend.de('render.still.request').at(-1)!;
    expect(pedido.output).toMatchObject({ dir: '/tmp/render' });
    expect(store.snapshot().captureDraft.dir).toBe('/tmp/render');
  });

  it('raiz relativa na abertura vira bad_output de sessão e não sobe backend', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    await store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: 'renders/../saida' } });
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ scope: 'session', code: 'bad_output' });
    expect(backend.iniciarChamadas).toBe(0);
  });

  it('`..` acima da raiz do caminho também é recusado', async () => {
    const backend = new BackendFalso();
    const store = new RenderSessionStore({ backend, relogio: new RelogioFalso() });
    await store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: '/../etc' } });
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ scope: 'session', code: 'bad_output' });
    expect(backend.iniciarChamadas).toBe(0);
  });
});
