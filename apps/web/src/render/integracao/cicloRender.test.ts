/**
 * Ciclo de vida da view Render (W46): abrir → 1º quadro → trocar de vista → voltar; fechar a aba
 * e reabrir; repetir 20×; trocar de projeto; fechar durante `Preparando…` e reabrir na corrida.
 *
 * A sessão é a real (`RenderSessionStore`), o supervisor é o real (`SupervisorRender`) e só as
 * bordas são dublês: `PortaRender` (processo/porta), conector (transporte já autenticado) e o
 * relógio (manual). Assim dá para contar literalmente processos vivos, conexões, assinaturas e
 * timers — e o teste falha se a prévia ficar em `Preparando…` para sempre.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createEmptyProject, makeWall } from '@hestia/model';
import type { RenderCamera } from '@hestia/plugin-api';
import { editor } from '../../editor/controller.ts';
import { capacidadesPadrao, useRenderView } from '../../editor/renderView.ts';
import { DEFAULT_OPTIONS, useUi } from '../../editor/state.ts';
import { backendDoSupervisor, type BackendRender, type RelogioSessao } from '../session/boot.ts';
import { RenderSessionStore } from '../session/store.ts';
import type { RenderSessionSnapshot } from '../session/types.ts';
import {
  SupervisorRender,
  type Conector,
  type PortaRender,
  type ProntoSidecar,
  type Relogio,
  type StatusSidecar,
} from '../supervisor.ts';
import type { Transporte } from '../transport.ts';
import type { JanelaEventos } from './sessaoView.ts';
import { IntegracaoRenderView } from './sessaoView.ts';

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

/** Relógio manual (sessão + supervisor): conta e executa timers sem tempo real. */
class RelogioFalso implements RelogioSessao, Relogio {
  private tarefas = new Map<number, { quando: number; fn: () => void }>();
  private proximo = 1;
  private t = 0;

  pendentes(): number {
    return this.tarefas.size;
  }

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.proximo;
    this.proximo += 1;
    this.tarefas.set(id, { quando: this.t + ms, fn });
    return id;
  }

  clearTimeout(id: unknown): void {
    this.tarefas.delete(Number(id));
  }

  agora(): number {
    return this.t;
  }

  avancar(ms: number): void {
    const alvo = this.t + ms;
    for (;;) {
      let escolhido: [number, { quando: number; fn: () => void }] | null = null;
      for (const entrada of this.tarefas.entries()) {
        if (entrada[1].quando > alvo) continue;
        if (!escolhido || entrada[1].quando < escolhido[1].quando) escolhido = entrada;
      }
      if (!escolhido) break;
      const [id, tarefa] = escolhido;
      this.tarefas.delete(id);
      this.t = Math.max(this.t, tarefa.quando);
      tarefa.fn();
    }
    this.t = alvo;
  }
}

/** Processo do sidecar: `iniciar` sobe um e `parar` derruba; opcionalmente atrasa a parada. */
class PortaFalsa implements PortaRender {
  vivos = 0;
  geracoes = 0;
  paradas = 0;
  paradasPendentes = 0;
  atrasarParada = false;
  private liberar: (() => void) | null = null;

  emDesktop(): boolean {
    return true;
  }

  async iniciar(): Promise<ProntoSidecar> {
    this.geracoes += 1;
    this.vivos += 1;
    return {
      pid: 500 + this.geracoes,
      porta: 9_000 + this.geracoes,
      protocolo: '1.2',
      contrato: 'render-scene/1.2',
      previa: 'ws',
    };
  }

  assinar = async (): Promise<string> => 'prova-hmac';

  async parar(): Promise<void> {
    this.paradas += 1;
    if (this.atrasarParada) {
      this.paradasPendentes += 1;
      await new Promise<void>((resolve) => {
        this.liberar = () => {
          this.paradasPendentes -= 1;
          this.vivos = Math.max(0, this.vivos - 1);
          resolve();
        };
      });
      return;
    }
    this.vivos = Math.max(0, this.vivos - 1);
  }

  async status(): Promise<StatusSidecar> {
    return { rodando: this.vivos > 0, porta: null, saida: null, stderr: [] };
  }

  async quadroPrevia(): Promise<Uint8Array | null> {
    return null;
  }

  async pastaSaidaPadrao(): Promise<string | null> {
    return null;
  }

  liberarParada(): void {
    this.liberar?.();
    this.liberar = null;
  }
}

/** Transportes autenticados: conta conexões e guarda tudo que a sessão mandou. */
class FrotaFalsa {
  conexoes = 0;
  enviados: Record<string, unknown>[] = [];

  conector: Conector = async ({ aoFechar }) => {
    this.conexoes += 1;
    const enviados = this.enviados;
    let aberto = true;
    return {
      hello: {
        protocolo: '1.2',
        contrato: 'render-scene/1.2',
        previa: 'ws',
        nonce: '',
        features: ['mesh.inline', 'material.metalness'],
        largura: 1920,
        altura: 1080,
        webgpu: null,
        versaoBackend: 'teste',
      },
      get aberto() {
        return aberto;
      },
      enviar(mensagem: Record<string, unknown>) {
        if (!aberto) throw new Error('transporte fechado');
        enviados.push(mensagem);
      },
      bye(motivo?: string) {
        aberto = false;
        aoFechar({ codigo: 1000, motivo: motivo ?? 'view_closed', limpo: true });
      },
      fechar() {
        aberto = false;
      },
    } satisfies Transporte;
  };

  de(tipo: string): Record<string, unknown>[] {
    return this.enviados.filter((mensagem) => mensagem.t === tipo);
  }
}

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

  quantidade(tipo: string): number {
    return this.ouvintes.get(tipo)?.size ?? 0;
  }
}

/** Sessão real com contagem de assinantes (o ciclo não pode vazar um ouvinte por abertura). */
class SessaoContada extends RenderSessionStore {
  assinaturasAtivas = 0;
  assinaturasTotais = 0;

  override assinar(ouvinte: (snap: RenderSessionSnapshot) => void): () => void {
    this.assinaturasAtivas += 1;
    this.assinaturasTotais += 1;
    const off = super.assinar(ouvinte);
    let ativo = true;
    return () => {
      if (!ativo) return;
      ativo = false;
      this.assinaturasAtivas -= 1;
      off();
    };
  }
}

interface Montagem {
  integracao: IntegracaoRenderView;
  store: SessaoContada;
  porta: PortaFalsa;
  frota: FrotaFalsa;
  relogio: RelogioFalso;
  janela: JanelaFalsa;
  timersGlobaisBase: number;
}

async function assentar(): Promise<void> {
  for (let i = 0; i < 120; i += 1) await Promise.resolve();
}

function reiniciar(): void {
  useUi.setState({ options: DEFAULT_OPTIONS, openViews: [] });
  editor.load(createEmptyProject(), 'ciclo.hestia.json');
  editor.store.exec({ type: 'addWall', wall: makeWall({ id: 'w1', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 0 }, b: { x: 4, y: 0 } }) });
  useRenderView.setState({
    gallery: false,
    navMode: 'orbit',
    paused: false,
    state: 'idle',
    backend: 'absent',
    message: null,
    elements: null,
    capacidades: capacidadesPadrao('desktop'),
    actions: null,
  });
}

function montar(atrasarParada = false): Montagem {
  const relogio = new RelogioFalso();
  const porta = new PortaFalsa();
  porta.atrasarParada = atrasarParada;
  const frota = new FrotaFalsa();
  const janela = new JanelaFalsa();
  const supervisor = new SupervisorRender({ porta, conector: frota.conector, relogio, viewId: 'render-ciclo' });
  const backend: BackendRender = backendDoSupervisor(supervisor);
  let store: SessaoContada | null = null;
  const integracao = new IntegracaoRenderView({
    perfil: 'desktop',
    janela,
    intervaloCenaMs: 0,
    intervaloPersistenciaMs: 0,
    criarSessao: () => (store = new SessaoContada({ backend, relogio, perfil: 'desktop' })),
  });
  return {
    integracao,
    get store() {
      if (!store) throw new Error('sessão ainda não foi criada');
      return store;
    },
    porta,
    frota,
    relogio,
    janela,
    timersGlobaisBase: vi.getTimerCount(),
  };
}

async function chegarNaPrevia(m: Montagem): Promise<void> {
  m.integracao.abrir();
  await assentar();
  m.store.primeiroFrameApresentado();
  await assentar();
}

let atual: IntegracaoRenderView | null = null;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  reiniciar();
});

afterEach(() => {
  atual?.destruir();
  atual = null;
  vi.useRealTimers();
});

describe('W46 — ciclo abrir/fechar da view Render', () => {
  it('C1: trocar de vista e voltar mantém a mesma sessão, a câmera e a prévia', async () => {
    const m = montar();
    atual = m.integracao;
    await chegarNaPrevia(m);

    expect(m.porta.geracoes).toBe(1);
    expect(m.porta.vivos).toBe(1);
    expect(m.frota.conexoes).toBe(1);
    expect(m.store.assinaturasAtivas).toBe(1);
    expect(m.janela.quantidade('pagehide')).toBe(1);
    expect(m.janela.quantidade('beforeunload')).toBe(1);
    expect(m.store.snapshot().frames).toBe(1);

    m.integracao.sessao().definirCamera(cameraDeslocada);
    m.relogio.avancar(33);

    m.integracao.abaInativa();
    await assentar();
    expect(m.store.estado()).toBe('paused');
    expect(m.store.snapshot().pauseReason).toBe('inactive');
    expect(m.porta.geracoes).toBe(1);
    expect(m.frota.conexoes).toBe(1);

    m.integracao.abaAtiva();
    await assentar();
    expect(m.store.estado()).toBe('preview');
    expect(useRenderView.getState().state).toBe('preview');
    expect(m.store.cameraAtual()).toEqual(cameraDeslocada);
    expect(m.porta.geracoes).toBe(1);
    expect(m.frota.conexoes).toBe(1);
  });

  it('C2: fechar a aba e reabrir deixa exatamente um sidecar vivo e o 1º quadro chega', async () => {
    const m = montar();
    atual = m.integracao;
    await chegarNaPrevia(m);
    const sessaoInicial = m.store;
    const timersGlobaisAbertos = vi.getTimerCount();

    m.integracao.fechar();
    m.relogio.avancar(0);
    await assentar();
    expect(m.porta.vivos).toBe(0);
    expect(m.porta.geracoes).toBe(1);
    expect(m.store.assinaturasAtivas).toBe(0);
    expect(m.janela.quantidade('pagehide')).toBe(0);
    expect(m.relogio.pendentes()).toBe(0);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(timersGlobaisAbertos);

    m.integracao.abrir();
    await assentar();
    // Desenho atual: a instância da sessão é reaproveitada; o processo é novo.
    expect(m.store).toBe(sessaoInicial);
    expect(m.porta.geracoes).toBe(2);
    expect(m.porta.vivos).toBe(1);
    expect(m.frota.conexoes).toBe(2);
    expect(m.store.assinaturasAtivas).toBe(1);

    m.store.primeiroFrameApresentado();
    await assentar();
    expect(useRenderView.getState().state).toBe('preview');
    expect(useRenderView.getState().backend).toBe('ready');
    expect(m.store.snapshot().frames).toBe(1);
  });

  it('C3: 20 trocas de vista e 20 fechar/reabrir sem vazar ouvintes nem timers', async () => {
    const m = montar();
    atual = m.integracao;
    await chegarNaPrevia(m);
    const timersGlobaisAbertos = vi.getTimerCount();

    for (let i = 0; i < 20; i += 1) {
      m.integracao.abaInativa();
      await assentar();
      expect(useRenderView.getState().state).toBe('paused');
      m.integracao.abaAtiva();
      await assentar();
      expect(useRenderView.getState().state).toBe('preview');
      expect(m.store.assinaturasAtivas).toBe(1);
      expect(m.janela.quantidade('pagehide')).toBe(1);
    }
    expect(m.porta.geracoes).toBe(1);

    for (let i = 0; i < 20; i += 1) {
      m.integracao.fechar();
      m.relogio.avancar(0);
      await assentar();
      expect(m.store.assinaturasAtivas).toBe(0);
      expect(m.janela.quantidade('beforeunload')).toBe(0);
      expect(vi.getTimerCount()).toBeLessThanOrEqual(timersGlobaisAbertos);

      m.integracao.abrir();
      await assentar();
      expect(m.store.assinaturasAtivas).toBe(1);
      expect(m.janela.quantidade('beforeunload')).toBe(1);
      m.store.primeiroFrameApresentado();
      await assentar();
      expect(useRenderView.getState().state).toBe('preview');
      expect(m.porta.vivos).toBe(1);
    }

    expect(m.porta.geracoes).toBe(21);
    expect(m.frota.conexoes).toBe(21);
    // 1 assinatura na abertura inicial + 1 por reabertura; trocar de vista não reassina.
    expect(m.store.assinaturasTotais).toBe(21);

    m.integracao.fechar();
    m.relogio.avancar(0);
    await assentar();
    expect(m.porta.vivos).toBe(0);
    expect(m.store.assinaturasAtivas).toBe(0);
    expect(m.janela.quantidade('pagehide')).toBe(0);
    expect(m.relogio.pendentes()).toBe(0);
    expect(vi.getTimerCount()).toBeLessThanOrEqual(timersGlobaisAbertos);
  });

  it('C4a: trocar de projeto com o render aberto fecha a sessão e a reabertura volta a desenhar', async () => {
    const m = montar();
    atual = m.integracao;
    await chegarNaPrevia(m);

    editor.load(createEmptyProject(), 'outro.hestia.json');
    editor.store.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 1, y: 1 }, b: { x: 5, y: 1 } }) });
    m.relogio.avancar(0);
    await assentar();

    expect(useUi.getState().openViews.some((v) => v.kind === 'render')).toBe(false);
    expect(m.porta.vivos).toBe(0);
    expect(m.store.estado()).toBe('idle');
    expect(useRenderView.getState().state).toBe('idle');

    m.integracao.abrir();
    await assentar();
    expect(m.porta.geracoes).toBe(2);
    expect(m.porta.vivos).toBe(1);
    m.store.primeiroFrameApresentado();
    await assentar();
    expect(useRenderView.getState().state).toBe('preview');
  });

  it('C4b: fechar durante Preparando e reabrir antes do encerramento ainda mostra a prévia', async () => {
    const m = montar(true);
    atual = m.integracao;
    m.integracao.abrir();
    await assentar();
    expect(useRenderView.getState().state).toBe('preparing');
    expect(m.porta.vivos).toBe(1);

    // Fecha no meio do preparo, o desligamento começa e trava no `parar` do processo…
    m.integracao.fechar();
    m.relogio.avancar(0);
    expect(m.porta.paradasPendentes).toBe(1);
    expect(useRenderView.getState().state).toBe('idle');

    // …e a view reabre na mesma volta do laço, antes de o preparo antigo continuar.
    m.integracao.abrir();
    await assentar();
    expect(useRenderView.getState().state).toBe('preparing');
    m.porta.liberarParada();
    await assentar();

    expect(m.porta.vivos).toBe(1);
    expect(m.porta.geracoes).toBe(2);
    m.store.primeiroFrameApresentado();
    await assentar();
    expect(useRenderView.getState().state).toBe('preview');
    expect(useRenderView.getState().backend).toBe('ready');
  });
});
