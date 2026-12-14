/**
 * Pausas imediatas da prévia de GPU (aba inativa, fechada, oculta/minimizada e perda de foco)
 * e aceitação de `render.preview.pause` / `render.preview.resume` no protocolo.
 */

import { describe, expect, it } from 'vitest';
import {
  checkRenderCapability,
  decodeRenderFrame,
  encodeRenderFrame,
  projectRenderMessage,
} from '@hestia/plugin-api';
import type { BackendRender, RelogioSessao } from './boot.ts';
import { PAUSA_OCULTA_MS, RenderSessionStore } from './store.ts';
import type { RenderHelloResumo } from './types.ts';
import { cenaDeTeste, SETTINGS_TESTE } from './testkit.ts';

async function assentar(): Promise<void> {
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
}

class RelogioManual implements RelogioSessao {
  t = 0;
  private prox = 1;
  private tarefas = new Map<number, { quando: number; fn: () => void }>();
  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.prox++;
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
      let menor: [number, { quando: number; fn: () => void }] | null = null;
      for (const item of this.tarefas) {
        if (item[1].quando <= alvo && (!menor || item[1].quando < menor[1].quando)) menor = item;
      }
      if (!menor) break;
      this.tarefas.delete(menor[0]);
      this.t = menor[1].quando;
      menor[1].fn();
    }
    this.t = alvo;
  }
}

class BackendEspiao implements BackendRender {
  enviados: Record<string, unknown>[] = [];
  private mensagens = new Set<(m: Record<string, unknown>) => void>();
  private fechamentos = new Set<(motivo: string) => void>();

  constructor(private readonly resumo: RenderHelloResumo = { protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'shm' }) {}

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
    return this.resumo;
  }
  async fechar(): Promise<void> {}
  de(tipo: string): Record<string, unknown>[] {
    return this.enviados.filter((m) => m.t === tipo);
  }
}

async function abrirSessaoPronta(): Promise<{
  store: RenderSessionStore;
  backend: BackendEspiao;
  relogio: RelogioManual;
}> {
  const backend = new BackendEspiao();
  const relogio = new RelogioManual();
  const store = new RenderSessionStore({ backend, relogio, deadlineMs: 1_000 });
  const p = store.abrir({
    cena: cenaDeTeste(1),
    settings: SETTINGS_TESTE,
    captureDraft: { dir: '/tmp/render', basename: 't', formats: ['png'], samples: 32 },
  });
  await assentar();
  store.primeiroFrameApresentado();
  await p;
  await assentar();
  return { store, backend, relogio };
}

describe('Pausa de prévia da GPU e protocolo', () => {
  it('codec e allowlist aceitam render.preview.pause e render.preview.resume', () => {
    for (const tipo of ['render.preview.pause', 'render.preview.resume'] as const) {
      const dec = decodeRenderFrame(JSON.stringify({ t: tipo, seq: 12, extraDescartado: true }));
      expect(dec.ok).toBe(true);
      if (dec.ok) {
        expect(dec.message).toEqual({ t: tipo, seq: 12 });
        expect(encodeRenderFrame(dec.message)).toBe(JSON.stringify({ t: tipo, seq: 12 }));
      }
      expect(projectRenderMessage({ t: tipo, seq: 3, lixo: 1 })).toEqual({ t: tipo, seq: 3 });
      expect(checkRenderCapability(tipo, ['render.control'])).toEqual([]);
      expect(checkRenderCapability(tipo, []).length).toBe(1);
    }
  });

  it('abaInativa/abaAtiva e pausarPreviaGpu/retomarPreviaGpu sincronizam render.preview.pause/resume sem quebrar PAUSA_OCULTA_MS', async () => {
    const { store, backend, relogio } = await abrirSessaoPronta();

    store.abaInativa();
    expect(backend.de('render.preview.pause')).toHaveLength(1);
    store.abaInativa();
    expect(backend.de('render.preview.pause')).toHaveLength(1);
    store.abaAtiva();
    expect(backend.de('render.preview.resume')).toHaveLength(1);

    // Pausa imediata por janela oculta/minimizada/sem foco sai na hora, enquanto PAUSA_OCULTA_MS fica intacto para a UI.
    store.abaOculta();
    store.pausarPreviaGpu();
    expect(backend.de('render.preview.pause')).toHaveLength(2);
    expect(store.estado()).toBe('preview');
    relogio.avancar(PAUSA_OCULTA_MS);
    expect(store.snapshot()).toMatchObject({ state: 'paused', pauseReason: 'hidden' });

    // Voltar visível retoma a prévia só quando `retomarPreviaGpu` também libera.
    store.abaVisivel();
    expect(backend.de('render.preview.resume')).toHaveLength(1);
    store.retomarPreviaGpu();
    expect(backend.de('render.preview.resume')).toHaveLength(2);
  });

  it('fechar a sessão envia render.preview.pause antes de desligar o backend', async () => {
    const { store, backend } = await abrirSessaoPronta();
    expect(backend.de('render.preview.pause')).toHaveLength(0);
    store.fechar({ confirmar: true });
    expect(backend.de('render.preview.pause')).toHaveLength(1);
  });
});
