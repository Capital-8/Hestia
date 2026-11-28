/**
 * W72 — "controles sem travar": mede, só em CPU, o custo de um arraste de 50 passos no painel Render.
 *
 * Sessão real (`RenderSessionStore`) com backend dublê; a única borda trocada é o relógio do
 * limitador da prévia (manual, determinístico). Conta literalmente:
 * - `scene.snapshot`/`scene.delta` enviados (a cena não pode ser reenviada por mudança só de `render`);
 * - `montarCenaDoProjeto` executado (a `ModelScene` não pode ser remontada);
 * - `render.settings.set` no fio (a prévia é limitada a ~10 Hz, o commit manda o valor final);
 * - e que o arraste inteiro vira **um** passo de desfazer.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createEmptyProject, makeWall, renderOf } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { capacidadesPadrao, useRenderView } from '../../editor/renderView.ts';
import { DEFAULT_OPTIONS, useUi } from '../../editor/state.ts';
import type { BackendRender, RelogioSessao } from '../session/boot.ts';
import { RenderSessionStore } from '../session/store.ts';
import type { RenderHelloResumo } from '../session/types.ts';
import { contadoresDeControles, reiniciarContadoresDeControles } from './metricasRender.ts';
import type { RelogioDeEnvio } from './limitadorEnvio.ts';
import { IntegracaoRenderView, type OpcoesIntegracao } from './sessaoView.ts';

const HELLO: RenderHelloResumo = {
  protocolo: '1.2',
  contrato: 'render-scene/1.2',
  previa: 'ws',
  features: ['mesh.inline'],
  largura: 1_920,
  altura: 1_080,
  webgpu: null,
};

const relogioSessao: RelogioSessao = {
  setTimeout: (fn) => setTimeout(fn, 0),
  clearTimeout: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
  agora: () => 0,
};

/** Relógio manual do limitador (mesmo modelo do `RelogioFalso` de `cicloRender.test.ts`). */
class RelogioManual implements RelogioDeEnvio {
  private tarefas = new Map<number, { quando: number; fn: () => void }>();
  private proximo = 1;
  private t = 0;

  agora(): number {
    return this.t;
  }

  agendar(fn: () => void, ms: number): unknown {
    const id = this.proximo;
    this.proximo += 1;
    this.tarefas.set(id, { quando: this.t + ms, fn });
    return id;
  }

  cancelar(id: unknown): void {
    this.tarefas.delete(Number(id));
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

class BackendFalso implements BackendRender {
  enviados: Record<string, unknown>[] = [];
  private mensagens = new Set<(m: Record<string, unknown>) => void>();
  private fechamentos = new Set<(motivo: string) => void>();

  async iniciar(): Promise<void> {}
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
    return HELLO;
  }
  async fechar(): Promise<void> {}

  de(tipo: string): Record<string, unknown>[] {
    return this.enviados.filter((m) => m.t === tipo);
  }
}

interface Aberta {
  integracao: IntegracaoRenderView;
  store: RenderSessionStore;
  backend: BackendFalso;
  relogio: RelogioManual;
}

async function assentar(): Promise<void> {
  for (let i = 0; i < 60; i += 1) await Promise.resolve();
}

/** Dá uma volta no laço de eventos (o `agendarCena` usa `setTimeout`). */
function esperar(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function reiniciar(): void {
  reiniciarContadoresDeControles();
  useUi.setState({ options: DEFAULT_OPTIONS, openViews: [] });
  editor.load(createEmptyProject(), 'w72.hestia.json');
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

function montar(extra: Partial<OpcoesIntegracao> = {}): Aberta {
  const backend = new BackendFalso();
  const store = new RenderSessionStore({ backend, relogio: relogioSessao, perfil: 'desktop' });
  const relogio = new RelogioManual();
  const integracao = new IntegracaoRenderView({ criarSessao: () => store, perfil: 'desktop', relogioPrevia: relogio, intervaloCenaMs: 0, ...extra });
  return { integracao, store, backend, relogio };
}

async function chegarNaPrevia(a: Aberta): Promise<void> {
  a.integracao.abrir();
  await assentar();
  a.store.primeiroFrameApresentado();
  await assentar();
  expect(a.store.estado()).toBe('preview');
}

let atual: IntegracaoRenderView | null = null;

beforeEach(reiniciar);

afterEach(() => {
  atual?.destruir();
  atual = null;
  useUi.setState({ openViews: [] });
});

describe('W72 — painel Render sem travar', () => {
  it('50 passos de deslizador: 9 envios de settings, 0 remontagens/reenvios de cena e 1 undo', async () => {
    const a = montar();
    atual = a.integracao;
    await chegarNaPrevia(a);

    const horaInicial = renderOf(editor.project).atmosphere.timeOfDay;
    expect(a.backend.de('scene.snapshot')).toHaveLength(1);
    expect(a.backend.de('render.settings.set')).toHaveLength(1);
    expect(contadoresDeControles()).toMatchObject({ cenasMontadas: 1, cenasEnviadas: 1 });

    // Arraste de 50 passos a 16 ms (60 Hz de ponteiro), como o dono faz no app.
    for (let passo = 0; passo < 50; passo += 1) {
      a.integracao.previaSettings({ atmosphere: { timeOfDay: 8 + passo * 0.02 } });
      a.relogio.avancar(16);
    }
    a.relogio.avancar(100);
    const durante = a.backend.de('render.settings.set');
    expect(durante).toHaveLength(1 + 9);

    // Soltar: um commit (setRender) = valor final + um único passo de desfazer.
    editor.store.exec({ type: 'setRender', patch: { atmosphere: { timeOfDay: 9 } } }, 'w72.arraste');
    await esperar(20);
    const fim = a.backend.de('render.settings.set');
    expect(fim).toHaveLength(1 + 9 + 1);
    const ultimo = fim.at(-1) as { settings: { atmosphere: { timeOfDay: number } } };
    expect(ultimo.settings.atmosphere.timeOfDay).toBe(9);

    // A cena não foi remontada nem reenviada por mudança só de `Project.render`.
    expect(a.backend.de('scene.snapshot')).toHaveLength(1);
    expect(a.backend.de('scene.delta')).toHaveLength(0);
    expect(contadoresDeControles()).toMatchObject({ cenasMontadas: 1, cenasEnviadas: 1 });
    expect(contadoresDeControles().previasEnviadas).toBe(9);
    expect(contadoresDeControles().previasCoalescidas).toBe(49);

    // Um arraste = um passo de desfazer: um Ctrl+Z volta ao valor de antes do gesto.
    expect(editor.store.undoLabel).toBe('w72.arraste');
    editor.undo();
    expect(renderOf(editor.project).atmosphere.timeOfDay).toBe(horaInicial);
  });

  it('mudança só de Project.render não remonta a cena nem reenvia snapshot', async () => {
    const a = montar();
    atual = a.integracao;
    await chegarNaPrevia(a);

    editor.store.exec({ type: 'setRender', patch: { atmosphere: { exposure: { ev: -1.25 } } } }, 'w72.exposicao');
    await esperar(20);
    editor.store.exec({ type: 'setRender', patch: { atmosphere: { grade: { bloom: 0.4 } } } }, 'w72.bloom');
    await esperar(20);

    expect(a.backend.de('scene.snapshot')).toHaveLength(1);
    expect(a.backend.de('scene.delta')).toHaveLength(0);
    expect(contadoresDeControles().cenasMontadas).toBe(1);
    expect(contadoresDeControles().cenasEnviadas).toBe(1);
    expect(a.backend.de('render.settings.set').length).toBeGreaterThan(1);
  });

  it('mudança de geometria remonta a cena uma vez (o cache não engole edição de verdade)', async () => {
    const a = montar();
    atual = a.integracao;
    await chegarNaPrevia(a);

    editor.store.exec({ type: 'addWall', wall: makeWall({ id: 'w2', typeId: 'wt_alv14', levelId: 'lv_0', a: { x: 0, y: 3 }, b: { x: 4, y: 3 } }) });
    await esperar(20);
    expect(contadoresDeControles().cenasMontadas).toBe(2);
    expect(contadoresDeControles().cenasEnviadas).toBe(2);
  });
});
