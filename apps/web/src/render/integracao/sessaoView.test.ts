/**
 * Integração da view Render de ponta a ponta (F1.13/F1.14): abrir aba → `start` sobe o backend (fake)
 * → hello/welcome → snapshot/settings/câmera → primeiro frame → capturar; fechar manda `bye`.
 * Cobre também pausa manual × galeria e as capacidades do `hello` (nunca `previa: none`).
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall } from '@hestia/model';
import type { RenderCamera } from '@hestia/plugin-api';
import { editor } from '../../editor/controller.ts';
import { ControladorApresentacao } from '../present/controlador.ts';
import type { ApresentadorPrevia } from '../present/frame.ts';
import { capacidadesPadrao, useRenderView } from '../../editor/renderView.ts';
import { guardarCascaRender, lerCascaRender } from '../../editor/renderViewSessao.ts';
import { DEFAULT_OPTIONS, useUi } from '../../editor/state.ts';
import type { BackendRender, RelogioSessao } from '../session/boot.ts';
import { RenderSessionStore } from '../session/store.ts';
import type { RenderHelloResumo, RenderSessionSnapshot } from '../session/types.ts';
import {
  capacidadesDaSessao,
  deveAbrirSessaoDaView,
  IntegracaoRenderView,
  motivoSessaoIndisponivel,
  type JanelaEventos,
  type OpcoesIntegracao,
} from './sessaoView.ts';

class StorageFalso {
  private dados = new Map<string, string>();
  getItem(chave: string): string | null { return this.dados.get(chave) ?? null; }
  setItem(chave: string, valor: string): void { this.dados.set(chave, valor); }
  removeItem(chave: string): void { this.dados.delete(chave); }
}

/** `pagehide`/`beforeunload` sem DOM: guarda os ouvintes e deixa o teste disparar o F5. */
class JanelaFalsa implements JanelaEventos {
  private ouvintes = new Map<string, Set<() => void>>();
  addEventListener(tipo: string, ouvinte: () => void): void {
    const set = this.ouvintes.get(tipo) ?? new Set();
    set.add(ouvinte);
    this.ouvintes.set(tipo, set);
  }
  removeEventListener(tipo: string, ouvinte: () => void): void {
    this.ouvintes.get(tipo)?.delete(ouvinte);
  }
  disparar(tipo: string): void {
    for (const ouvinte of [...(this.ouvintes.get(tipo) ?? [])]) ouvinte();
  }
  quantidade(tipo: string): number {
    return this.ouvintes.get(tipo)?.size ?? 0;
  }
}

class BackendFalso implements BackendRender {
  enviados: Record<string, unknown>[] = [];
  iniciarChamadas = 0;
  fecharChamadas = 0;
  private mensagens = new Set<(m: Record<string, unknown>) => void>();
  private fechamentos = new Set<(motivo: string) => void>();

  constructor(private readonly respostaHello: RenderHelloResumo | null = HELLO) {}

  async iniciar(): Promise<void> { this.iniciarChamadas += 1; }
  enviar(mensagem: Record<string, unknown>): void { this.enviados.push(mensagem); }
  aoMensagem(ouvinte: (m: Record<string, unknown>) => void): () => void { this.mensagens.add(ouvinte); return () => this.mensagens.delete(ouvinte); }
  aoFechar(ouvinte: (motivo: string) => void): () => void { this.fechamentos.add(ouvinte); return () => this.fechamentos.delete(ouvinte); }
  hello(): RenderHelloResumo | null { return this.respostaHello; }
  async fechar(): Promise<void> { this.fecharChamadas += 1; }

  emitir(mensagem: Record<string, unknown>): void { this.mensagens.forEach((ouvinte) => ouvinte(mensagem)); }
  de(tipo: string): Record<string, unknown>[] { return this.enviados.filter((m) => m.t === tipo); }
}

const HELLO: RenderHelloResumo = {
  protocolo: '1.2',
  contrato: 'render-scene/1.2',
  previa: 'ws',
  features: ['mesh.inline', 'material.metalness'],
  largura: 1920,
  altura: 1080,
  webgpu: null,
};

const CAMERA: RenderCamera = {
  projection: 'perspective',
  target: { x: 2, y: 3, z: 0 },
  position: { x: 20, y: -12, z: 14 },
  up: { x: 0, y: 0, z: 1 },
  fovY: Math.PI / 3,
  orthoHeight: 0,
  near: 0.1,
  far: 2_000,
};

const cameraDeslocada: RenderCamera = {
  ...CAMERA,
  target: { x: 5, y: 6, z: 1 },
  position: { x: 30, y: -20, z: 18 },
};

const relogio: RelogioSessao = {
  setTimeout: (fn) => setTimeout(fn, 0),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  agora: () => 0,
};

async function assentar(): Promise<void> {
  for (let i = 0; i < 60; i += 1) await Promise.resolve();
}

function reiniciar(): void {
  useUi.setState({ options: DEFAULT_OPTIONS, openViews: [] });
  editor.load(createEmptyProject(), 'integracao.hestia.json');
  editor.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  useRenderView.setState({
    gallery: false,
    navMode: 'orbit',
    paused: false,
    state: 'idle',
    backend: 'absent',
    message: null,
    captureError: null,
    elements: null,
    capacidades: capacidadesPadrao('desktop'),
    actions: null,
  });
}

interface Aberta {
  integracao: IntegracaoRenderView;
  store: RenderSessionStore;
  backend: BackendFalso;
}

function montar(hello: RenderHelloResumo = HELLO, perfil: 'desktop' | 'web' = 'desktop', extra: Partial<OpcoesIntegracao> = {}): Aberta {
  const backend = new BackendFalso(hello);
  const store = new RenderSessionStore({ backend, relogio, perfil });
  const integracao = new IntegracaoRenderView({ criarSessao: () => store, perfil, ...extra });
  return { integracao, store, backend };
}

async function chegarNaPrevia(a: Aberta): Promise<void> {
  a.integracao.abrir();
  await assentar();
  a.store.primeiroFrameApresentado();
  await assentar();
}

let atual: IntegracaoRenderView | null = null;

beforeEach(reiniciar);

afterEach(() => {
  atual?.destruir();
  atual = null;
  delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
});

describe('view Render — sessão de ponta a ponta', () => {
  it('abrir a aba sobe o backend, envia snapshot/settings/câmera e espera o primeiro frame', async () => {
    const a = montar();
    atual = a.integracao;
    a.integracao.abrir();
    await assentar();

    expect(a.backend.iniciarChamadas).toBe(1);
    expect(a.backend.de('welcome')).toHaveLength(1);
    expect(a.backend.de('scene.snapshot')).toHaveLength(1);
    expect(a.backend.de('render.settings.set')).toHaveLength(1);
    expect(a.backend.de('camera.update')).toHaveLength(1);
    expect(useRenderView.getState().state).toBe('preparing');
    expect(useRenderView.getState().backend).toBe('preparing');

    a.store.primeiroFrameApresentado();
    await assentar();
    expect(useRenderView.getState().state).toBe('preview');
    expect(useRenderView.getState().backend).toBe('ready');
    expect(useRenderView.getState().paused).toBe(false);
  });

  it('capturar só habilita pronto e manda o still; fechar manda bye', async () => {
    // Web: o rascunho do projeto não tem pasta de saída; no desktop o `bad_output` bloquearia antes do fio.
    const a = montar(HELLO, 'web');
    atual = a.integracao;
    await chegarNaPrevia(a);
    expect(a.integracao.podeCapturar()).toBe(true);

    a.integracao.acoes().capturar();
    await assentar();
    expect(useRenderView.getState().state).toBe('rendering-still');
    expect(a.backend.de('render.still.request')).toHaveLength(1);

    a.integracao.fechar();
    await assentar();
    expect(a.backend.fecharChamadas).toBe(1);
  });

  it('W71: falha do job fecha a faixa de captura, volta à prévia e mostra a mensagem traduzida', async () => {
    const a = montar(HELLO, 'web');
    atual = a.integracao;
    await chegarNaPrevia(a);
    a.integracao.acoes().capturar();
    await assentar();
    expect(useRenderView.getState().state).toBe('rendering-still');
    expect(useRenderView.getState().capture).not.toBeNull();
    const jobId = a.store.snapshot().job!.jobId;

    a.backend.emitir({
      t: 'render.job.error',
      jobId,
      code: 'bad_output',
      message: 'bad output: output.dir does not resolve: /tmp/projeto/Renders: No such file or directory (os error 2)',
      retryable: false,
    });
    await assentar();
    expect(useRenderView.getState().capture).toBeNull();
    expect(useRenderView.getState().state).toBe('preview');
    expect(useRenderView.getState().captureError).toBe(
      'A captura falhou: a pasta de saída não está disponível. Escolha outra pasta no painel e tente de novo.',
    );
    expect(a.store.estado()).toBe('preview');
    expect(a.store.snapshot().job).toBeNull();
    // A prévia segue utilizável: uma nova captura abre a faixa de novo.
    a.integracao.acoes().capturar();
    await assentar();
    expect(useRenderView.getState().state).toBe('rendering-still');
    expect(a.backend.de('render.still.request')).toHaveLength(2);
  });

  it('W71: sair da view durante a captura cancela o job sem bloquear', async () => {
    const a = montar(HELLO, 'web');
    atual = a.integracao;
    await chegarNaPrevia(a);
    a.integracao.acoes().capturar();
    await assentar();
    expect(a.store.estado()).toBe('rendering-still');

    a.integracao.abaInativa();
    expect(a.backend.de('render.cancel')).toHaveLength(1);
    expect(a.store.snapshot().job?.cancelRequested).toBe(true);
    // O terminal chega normalmente e a sessão pausa por aba inativa, sem travar a UI.
    a.backend.emitir({ t: 'render.job.error', jobId: a.store.snapshot().job!.jobId, code: 'cancelled', message: 'cancelado', retryable: false });
    await assentar();
    expect(useRenderView.getState().capture).toBeNull();
    expect(a.store.estado()).toBe('paused');
    expect(useRenderView.getState().state).toBe('paused');
  });

  it('capacidades vêm do hello (features/buffer/webgpu) e nunca anunciam none', async () => {
    const hello: RenderHelloResumo = { ...HELLO, previa: 'none', features: ['mesh.inline'], largura: 1280, altura: 720, webgpu: false };
    const a = montar(hello, 'web');
    atual = a.integracao;
    a.integracao.abrir();
    await assentar();
    a.store.primeiroFrameApresentado();
    await assentar();

    const c = useRenderView.getState().capacidades;
    expect(c.previa).toBe('ws');
    expect(c.features).toEqual(['mesh.inline']);
    expect(c.largura).toBe(1280);
    expect(c.altura).toBe(720);
    expect(c.perfil).toBe('web');
  });

  it('pausa manual não é retomada ao abrir/fechar a galeria (E3)', async () => {
    const a = montar();
    atual = a.integracao;
    await chegarNaPrevia(a);

    a.integracao.acoes().pausar();
    await assentar();
    expect(a.store.snapshot().pauseReason).toBe('user');
    a.integracao.acoes().abrirGaleria?.();
    await assentar();
    a.integracao.acoes().fecharGaleria?.();
    await assentar();
    expect(a.store.snapshot().pauseReason).toBe('user');
    expect(useRenderView.getState().paused).toBe(true);

    a.integracao.acoes().retomar();
    await assentar();
    expect(useRenderView.getState().state).toBe('preview');
  });

  it('abrir a galeria pausa e fechar retoma quando a pausa era da galeria', async () => {
    const a = montar();
    atual = a.integracao;
    await chegarNaPrevia(a);

    a.integracao.acoes().abrirGaleria?.();
    await assentar();
    expect(a.store.snapshot().pauseReason).toBe('gallery');
    a.integracao.acoes().fecharGaleria?.();
    await assentar();
    expect(useRenderView.getState().state).toBe('preview');
  });

  it('restaura a câmera da sessão ao reabrir a view (A3)', async () => {
    (globalThis as { sessionStorage?: Storage }).sessionStorage = new StorageFalso() as unknown as Storage;
    guardarCascaRender({
      navMode: 'orbit',
      panel: { advanced: false, openSections: ['quality', 'output'], width: 320 },
      panelSession: { preview: 'balanced', temporalAA: true, maxFps: 60 },
      camera: CAMERA,
    });
    const a = montar();
    atual = a.integracao;
    a.integracao.abrir();
    await assentar();
    const cameraEnviada = a.backend.de('camera.update')[0]?.camera as RenderCamera | undefined;
    expect(cameraEnviada).toEqual(CAMERA);
  });
});

describe('ciclo de vida da aba (B1/A1/A3/M2/M4/M5/M6)', () => {
  it('B1: F5 (pagehide) com a view aberta grava câmera, painel, largura e navegação correntes', async () => {
    const storage = new StorageFalso();
    (globalThis as { sessionStorage?: Storage }).sessionStorage = storage as unknown as Storage;
    const janela = new JanelaFalsa();
    const a = montar(HELLO, 'desktop', { janela, intervaloPersistenciaMs: 0 });
    atual = a.integracao;
    await chegarNaPrevia(a);
    expect(storage.getItem('hestia.render.casca')).toBeNull();

    a.integracao.sessao().definirCamera(cameraDeslocada);
    useRenderView.setState({ navMode: 'fly', panel: { advanced: true, openSections: ['camera'], width: 380 } });
    janela.disparar('pagehide');

    const casca = lerCascaRender();
    expect(casca?.camera).toEqual(cameraDeslocada);
    expect(casca?.navMode).toBe('fly');
    expect(casca?.panel.width).toBe(380);
    expect(casca?.panel.openSections).toEqual(['camera']);

    // Fechar tira os ouvintes de F5 (nada fica pendurado no window).
    a.integracao.fechar();
    expect(janela.quantidade('pagehide')).toBe(0);
  });

  it('A1: trocar de vista pausa a prévia, mas mantém a sessão e o backend vivos', async () => {
    const a = montar();
    atual = a.integracao;
    await chegarNaPrevia(a);
    expect(a.backend.iniciarChamadas).toBe(1);

    a.integracao.abaInativa();
    await assentar();
    expect(a.store.snapshot().state).toBe('paused');
    expect(a.store.snapshot().pauseReason).toBe('inactive');
    expect(a.backend.fecharChamadas).toBe(0);

    a.integracao.abaAtiva();
    await assentar();
    expect(a.store.snapshot().state).toBe('preview');
    expect(a.backend.iniciarChamadas).toBe(1);
    expect(a.backend.fecharChamadas).toBe(0);
  });

  it('A4: novo projeto fecha a sessão com bye; trocar de vista antes não fechou', async () => {
    const a = montar();
    atual = a.integracao;
    await chegarNaPrevia(a);

    // A1 continua valendo: troca de vista só pausa.
    a.integracao.abaInativa();
    await assentar();
    expect(a.backend.fecharChamadas).toBe(0);

    // Novo/abrir projeto: `load` muda a geração e zera `openViews`; a sessão não pode sobreviver.
    editor.load(createEmptyProject(), 'outro.hestia.json');
    await assentar();
    expect(useUi.getState().openViews.some((v) => v.kind === 'render')).toBe(false);
    expect(a.backend.fecharChamadas).toBe(1);
    expect(a.store.estado()).toBe('idle');
    expect(useRenderView.getState().state).toBe('idle');
    expect(useRenderView.getState().backend).toBe('absent');
  });

  it('M9: navMode trocado pelo teclado chega à casca e ao F5, sem voltar ao órbita', async () => {
    const storage = new StorageFalso();
    (globalThis as { sessionStorage?: Storage }).sessionStorage = storage as unknown as Storage;
    const janela = new JanelaFalsa();
    const a = montar(HELLO, 'desktop', { janela, intervaloPersistenciaMs: 0 });
    atual = a.integracao;
    await chegarNaPrevia(a);
    expect(useRenderView.getState().navMode).toBe('orbit');

    // Caminho do teclado: `RenderStage.aoModo` → `sessao.definirModo` → snapshot → casca.
    a.integracao.sessao().definirModo('fly');
    expect(useRenderView.getState().navMode).toBe('fly');
    janela.disparar('pagehide');
    expect(lerCascaRender()?.navMode).toBe('fly');

    // Reabrir com a casca em voo: o snapshot inicial (`orbit`) não pode sobrescrever o F5.
    a.integracao.fechar();
    a.store.definirModo('orbit');
    a.integracao.abrir();
    expect(useRenderView.getState().navMode).toBe('fly');
  });

  it('M5: fechar cancela a assinatura do snapshot (não vaza ouvinte por ciclo)', async () => {
    let cancelamentos = 0;
    class StoreContado extends RenderSessionStore {
      override assinar(ouvinte: (snap: RenderSessionSnapshot) => void): () => void {
        const off = super.assinar(ouvinte);
        return () => {
          cancelamentos += 1;
          off();
        };
      }
    }
    const backend = new BackendFalso();
    const store = new StoreContado({ backend, relogio, perfil: 'desktop' });
    const integracao = new IntegracaoRenderView({ criarSessao: () => store, perfil: 'desktop' });
    atual = integracao;
    await chegarNaPrevia({ integracao, store, backend });
    expect(cancelamentos).toBe(0);
    integracao.fechar();
    expect(cancelamentos).toBe(1);
  });

  it('M2: o motivo do fallback `ws` chega às capacidades e a queda de canal atualiza o estado', () => {
    const snap = {
      backend: { previa: 'shm', nomeShm: null, largura: 1920, altura: 1080, features: [], webgpu: true },
    } as unknown as RenderSessionSnapshot;
    expect(capacidadesDaSessao(snap, 'desktop').motivoPrevia).toBe('shm_sem_nome');

    useRenderView.setState({ capacidades: { ...capacidadesPadrao('desktop'), previa: 'shm', nomeShm: 'x' } });
    const integracao = new IntegracaoRenderView({ perfil: 'desktop', janela: null });
    integracao.previa().aoMudancaCanal?.('ws', 'canal_none');
    expect(useRenderView.getState().capacidades.previa).toBe('ws');
    expect(useRenderView.getState().capacidades.motivoPrevia).toBe('canal_none');
  });

  it('M4: a galeria (sem palco) não inicia sessão e a captura pedida ali espera o preview', async () => {
    expect(deveAbrirSessaoDaView({ gallery: true })).toBe(false);
    expect(deveAbrirSessaoDaView({ gallery: false })).toBe(true);

    const a = montar(HELLO, 'web');
    atual = a.integracao;
    a.integracao.acoes().capturar();
    await assentar();
    expect(a.backend.de('render.still.request')).toHaveLength(0);

    a.integracao.abrir();
    await assentar();
    a.store.primeiroFrameApresentado();
    await assentar();
    expect(a.backend.de('render.still.request')).toHaveLength(1);
  });

  it('M6: web sem worker F1.17 falha cedo em vez de esperar o timeout de 60 s', () => {
    expect(motivoSessaoIndisponivel('web', false)).toBe('worker_webgpu_ausente');
    expect(motivoSessaoIndisponivel('web', true)).toBeNull();
    expect(motivoSessaoIndisponivel('desktop', false)).toBeNull();

    useRenderView.setState({ state: 'idle', backend: 'absent', message: null });
    const integracao = new IntegracaoRenderView({ perfil: 'web', janela: null });
    integracao.abrir();
    expect(useRenderView.getState().state).toBe('error');
    expect(useRenderView.getState().message).toContain('worker_webgpu_ausente');
    integracao.destruir();
  });

  it('queda por silêncio com a vista aberta: o quadro da conexão nova tira a tela de "Preparando…"', async () => {
    const a = montar();
    atual = a.integracao;
    let reconectar: (ok: boolean) => void = () => undefined;
    (a.backend as BackendRender).aguardarReconexao = () => new Promise((r) => (reconectar = r));
    const ctrl = (): ControladorApresentacao => new ControladorApresentacao({
      canal: 'none',
      apresentador: { descricao: 'duble-test', desenhar: () => true, redimensionar: () => {}, destruir: () => {} },
      sessao: a.integracao.sessao(),
      aoFps: () => undefined,
      agora: () => 0,
    });
    const quadro = (frameId: number) => ({
      frameId, timestampNs: frameId, width: 8, height: 2, stride: 256, format: 'rgba8' as const, colorSpace: 'srgb' as const,
      flags: 0, writeSeq: 2, pixels: new Uint8Array(8 * 2 * 4),
    });
    a.integracao.abrir();
    await assentar();
    const palco = ctrl();
    palco.iniciar();
    palco.apresentar(quadro(1));
    await assentar();
    expect(useRenderView.getState().state).toBe('preview');

    a.backend.emitir({ t: 'error', error: { code: 'heartbeat_timeout', message: 'sem sinal do host', fatal: true } });
    palco.apresentar(quadro(2)); // atrasado, da conexão que caiu
    await assentar();
    expect(useRenderView.getState().state).toBe('preparing');
    reconectar(true);
    await assentar();
    palco.apresentar(quadro(3));
    await assentar();
    expect(useRenderView.getState()).toMatchObject({ state: 'preview', message: null });
    palco.parar();
  });

  it('reabrir a view Render 20 vezes seguidas pelo ControladorApresentacao chega a preview em todas', async () => {
    const a = montar();
    atual = a.integracao;
    const apresentador: ApresentadorPrevia = {
      descricao: 'duble-test',
      desenhar: () => true,
      redimensionar: () => {},
      destruir: () => {},
    };

    for (let i = 1; i <= 20; i += 1) {
      a.integracao.abrir();
      await assentar();
      expect(useRenderView.getState().state, `ciclo ${i} não entrou em preparing`).toBe('preparing');

      const ctrl = new ControladorApresentacao({
        canal: 'none',
        apresentador,
        sessao: a.integracao.sessao(),
        aoFps: () => undefined,
        agora: () => i * 16,
      });
      ctrl.iniciar();
      expect(ctrl.apresentar({
        frameId: i,
        timestampNs: i * 1_000_000,
        width: 8,
        height: 2,
        stride: 256,
        format: 'rgba8',
        colorSpace: 'srgb',
        flags: 0,
        writeSeq: 2,
        pixels: new Uint8Array(8 * 2 * 4),
      })).toBe(true);
      await assentar();
      expect(useRenderView.getState().state, `ciclo ${i} não saiu de preparing para preview`).toBe('preview');

      ctrl.parar();
      a.integracao.fechar();
      await assentar();
    }
  });
});
