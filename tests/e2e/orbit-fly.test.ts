/**
 * `T-V1-037` — integração órbita/voo com supervisor fake, sem browser.
 *
 * O teste usa a `RenderSessionStore` real e o mesmo caminho de câmera da view; o "supervisor" é um
 * backend em memória que só registra o fio. Prova o que o card exige: navegar não notifica a UI,
 * não toca no projeto/cena e um delta de cena não reseta a câmera.
 */

import { describe, expect, it } from 'vitest';
import type { BackendRender, RelogioSessao } from '../../apps/web/src/render/session/boot.ts';
import type { RenderHelloResumo } from '../../apps/web/src/render/session/types.ts';
import { RenderSessionStore } from '../../apps/web/src/render/session/store.ts';
import { CAMERA_TESTE, cenaDeTeste, SETTINGS_TESTE } from '../../apps/web/src/render/session/testkit.ts';
import { orbitar, zoomOrbita } from '../../apps/web/src/render/camera/orbit.ts';
import { multiplicadorDeVelocidade, voar } from '../../apps/web/src/render/camera/fly.ts';
import type { SceneCamera } from '@hestia/plugin-api';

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

class SupervisorFalso implements BackendRender {
  enviados: Record<string, unknown>[] = [];
  private mensagens = new Set<(m: Record<string, unknown>) => void>();

  async iniciar(): Promise<void> {}
  enviar(mensagem: Record<string, unknown>): void {
    this.enviados.push(mensagem);
  }
  aoMensagem(ouvinte: (m: Record<string, unknown>) => void): () => void {
    this.mensagens.add(ouvinte);
    return () => this.mensagens.delete(ouvinte);
  }
  aoFechar(): () => void {
    return () => undefined;
  }
  hello(): RenderHelloResumo {
    return { protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'shm' };
  }
  async fechar(): Promise<void> {}

  de(tipo: string): Record<string, unknown>[] {
    return this.enviados.filter((m) => m.t === tipo);
  }
}

async function assentar(): Promise<void> {
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
}

describe('orbit-fly (T-V1-037)', () => {
  it('órbita e voo movem só a câmera da sessão; delta não reseta e o projeto fica intacto', async () => {
    const backend = new SupervisorFalso();
    const relogio = new RelogioFalso();
    const cena = cenaDeTeste();
    const store = new RenderSessionStore({ backend, relogio });
    const abertura = store.abrir({ cena, settings: SETTINGS_TESTE, camera: CAMERA_TESTE, captureDraft: { dir: '/tmp/render' } });
    await assentar();
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(store.estado()).toBe('preview');

    let notificacoes = 0;
    store.assinar(() => {
      notificacoes += 1;
    });
    notificacoes = 0;

    let camera: SceneCamera = store.cameraAtual();
    for (let i = 0; i < 30; i += 1) {
      camera = orbitar(camera, 4, -2);
      store.definirCamera(camera);
      relogio.avancar(16);
    }
    camera = zoomOrbita(camera, -120);
    store.definirCamera(camera);
    const velocidade = 3 * multiplicadorDeVelocidade(true, false);
    camera = voar(camera, { frente: 1, direita: 0.4, cima: 0 }, 0.1, velocidade);
    store.definirCamera(camera);
    relogio.avancar(120);

    expect(notificacoes).toBe(0);
    const enviados = backend.de('camera.update');
    expect(enviados.length).toBeGreaterThan(0);
    expect(enviados.length).toBeLessThanOrEqual(32);
    expect(store.cameraAtual().position).toEqual(camera.position);

    const antesDoDelta = store.cameraAtual();
    store.aplicarDelta({ baseRevision: 3, revision: 4, ops: [] });
    expect(store.cameraAtual()).toEqual(antesDoDelta);
    expect(store.snapshot().sceneRevision).toBe(4);
    expect(backend.de('scene.delta')).toHaveLength(1);

    // O host (o editor) continua dono da cena: a sessão devolve uma cópia, não muta o snapshot.
    expect(cena.revision).toBe(3);
    expect(cena.entities).toHaveLength(1);
    store.fechar({ confirmar: true });
  });
});
