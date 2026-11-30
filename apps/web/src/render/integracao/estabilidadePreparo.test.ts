import { afterEach, describe, expect, it } from 'vitest';
import { createEmptyProject } from '@hestia/model';
import { editor } from '../../editor/controller.ts';
import { AberturaQuente } from './aberturaQuente.ts';
import { registrarPreparoRender, ultimoPreparoRender } from './metricasRender.ts';
import { RenderSessionStore } from '../session/store.ts';
import type { BackendRender } from '../session/boot.ts';
import { SETTINGS_TESTE, cenaDeTeste } from '../session/testkit.ts';
import type { Relogio } from '../supervisor.ts';

class RelogioFalso implements Relogio {
  private tempo = 0;
  private prox = 1;
  private tarefas = new Map<number, { quando: number; fn: () => void }>();

  agora(): number {
    return this.tempo;
  }

  setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const id = this.prox++;
    this.tarefas.set(id, { quando: this.tempo + ms, fn });
    return id as unknown as ReturnType<typeof setTimeout>;
  }

  clearTimeout(id: ReturnType<typeof setTimeout>): void {
    this.tarefas.delete(id as unknown as number);
  }

  async avancar(ms: number): Promise<void> {
    const alvo = this.tempo + ms;
    for (;;) {
      let prox: [number, { quando: number; fn: () => void }] | null = null;
      for (const item of this.tarefas) {
        if (item[1].quando <= alvo && (!prox || item[1].quando < prox[1].quando)) prox = item;
      }
      if (!prox) break;
      this.tarefas.delete(prox[0]);
      this.tempo = prox[1].quando;
      prox[1].fn();
      for (let i = 0; i < 10; i += 1) await Promise.resolve();
    }
    this.tempo = alvo;
  }
}

describe('estabilidadePreparo (Pilar 3: avanço de etapas do sidecar e telemetria)', () => {
  afterEach(() => {
    editor.load(createEmptyProject(), 'estabilidade-preparo');
  });

  it('avança prepareStep quando recebe render.prepare.stage do sidecar e limpa no 1º frame', async () => {
    const ouvintes = new Set<(msg: Record<string, unknown>) => void>();
    const etapas: Array<string | null> = [];
    const backend: BackendRender = {
      iniciar: async () => undefined,
      enviar: () => 1,
      aoMensagem: (cb) => {
        ouvintes.add(cb);
        return () => {
          ouvintes.delete(cb);
        };
      },
      aoFechar: () => () => undefined,
      hello: () => ({
        protocolo: '1.2',
        contrato: 'render-scene/1.2',
        previa: 'ws',
        features: ['mesh.inline', 'mesh.blob', 'scene.binary'],
        largura: 1920,
        altura: 1080,
        webgpu: true,
      }),
      fechar: () => undefined,
    };

    const emit = (msg: Record<string, unknown>): void => {
      for (const cb of ouvintes) cb(msg);
    };

    const store = new RenderSessionStore({ backend, perfil: 'desktop' });
    const parar = store.assinar((snap) => etapas.push(snap.etapa));
    const cena = cenaDeTeste();

    const abrindo = store.abrir({
      cena,
      camera: cena.camera,
      settings: SETTINGS_TESTE,
      captureDraft: { dir: '/tmp/renders' },
    });

    for (let i = 0; i < 40; i += 1) await Promise.resolve();
    emit({ t: 'render.prepare.stage', stage: 'materiais-shaders', warmupHit: true });
    emit({ t: 'render.prepare.stage', stage: 'iluminacao', warmupHit: true });
    store.primeiroFrameApresentado();
    await abrindo;
    parar();

    expect(etapas).toContain('materiais-shaders');
    expect(etapas).toContain('iluminacao');
    expect(store.snapshot().state).toBe('preview');
    expect(store.snapshot().etapa).toBeNull();
  });

  it('AberturaQuente sinaliza cena pré-aquecida após rodar no ocioso e registra telemetria', async () => {
    const relogio = new RelogioFalso();
    const abertura = new AberturaQuente({
      perfil: 'desktop',
      sessaoInjetada: false,
      janela: null,
      supervisor: () => ({
        iniciar: async () => undefined,
        parar: async () => undefined,
        estado: () => ({ fase: 'pronta' }),
      }),
      relogio,
      emDesktop: () => true,
      viewAberta: () => false,
    });

    expect(abertura.cenaPreAquecida(editor.project)).toBe(false);
    abertura.agendar();
    await relogio.avancar(2000);
    expect(abertura.cenaPreAquecida(editor.project)).toBe(true);
    abertura.descartar();

    registrarPreparoRender({ totalMs: 145, etapas: ['cena', 'materiais-shaders', 'iluminacao'], cenaPreAquecida: true });
    expect(ultimoPreparoRender()).toEqual({
      totalMs: 145,
      etapas: ['cena', 'materiais-shaders', 'iluminacao'],
      cenaPreAquecida: true,
    });
  });
});
