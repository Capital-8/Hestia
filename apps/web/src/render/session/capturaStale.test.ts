/**
 * Regressão `stale_scene` (i027): depois de edições, texturas prontas ou cenas coalescidas, a revisão local da cena andava
 * além da que o sidecar aplicou e TODA captura falhava na hora. O still agora pina a revisão que o backend aplicou, e
 * `stale_*` recebido mesmo assim reenvia o que faltou e refaz o pedido uma vez.
 */

import { describe, expect, it } from 'vitest';
import type { SceneSnapshot } from '@hestia/plugin-api';
import type { BackendRender, RelogioSessao } from './boot.ts';
import { RenderSessionStore } from './store.ts';
import { cenaDeTeste, SETTINGS_TESTE } from './testkit.ts';
import type { RenderHelloResumo } from './types.ts';
import { mensagemDeFalhaDeCaptura } from '../integracao/sessaoViewTipos.ts';
import { useI18n } from '../../editor/i18n.ts';

async function assentar(): Promise<void> {
  for (let i = 0; i < 40; i += 1) await Promise.resolve();
}

const relogio: RelogioSessao = {
  setTimeout: () => 0,
  clearTimeout: () => undefined,
  agora: () => 0,
};

/** Sidecar mínimo com a mesma regra do `render-service`: snapshot define a revisão, delta exige `base == aplicada`. */
class SidecarFalso implements BackendRender {
  aplicada = 0;
  cenasEntidades = 0;
  enviados: Record<string, unknown>[] = [];
  /** Força `stale_*` mesmo com o pin certo (simula divergência que o front não conhece). */
  recusar: 'stale_scene' | 'stale_camera' | 'stale_settings' | null = null;
  private mensagens = new Set<(m: Record<string, unknown>) => void>();

  async iniciar(): Promise<void> {}

  enviar(m: Record<string, unknown>): void {
    this.enviados.push(m);
    if (m.t === 'scene.snapshot') {
      const snap = m.snapshot as { revision: number; entities: unknown[] };
      this.aplicada = snap.revision;
      this.cenasEntidades = snap.entities.length;
    } else if (m.t === 'scene.delta') {
      const d = m.delta as { baseRevision: number; revision: number };
      if (d.baseRevision !== this.aplicada) {
        this.emitir({ t: 'scene.resync', reason: 'base_revision_mismatch' });
      } else {
        this.aplicada = d.revision;
      }
    } else if (m.t === 'render.still.request') {
      const jobId = m.jobId as string;
      if (this.recusar) {
        const code = this.recusar;
        if (code === 'stale_scene' && m.sceneRevision === this.aplicada) return this.aceitar(jobId);
        void Promise.resolve().then(() =>
          this.emitir({ t: 'render.job.error', jobId, code, message: 'scene/camera/settings pins were checked before any work', retryable: true }),
        );
        return;
      }
      if (m.sceneRevision !== this.aplicada) {
        void Promise.resolve().then(() =>
          this.emitir({ t: 'render.job.error', jobId, code: 'stale_scene', message: 'pins were checked before any work', retryable: true }),
        );
        return;
      }
      this.aceitar(jobId);
    }
  }

  private aceitar(jobId: string): void {
    void Promise.resolve().then(() => this.emitir({ t: 'render.job.accepted', jobId }));
  }

  aoMensagem(ouvinte: (m: Record<string, unknown>) => void): () => void {
    this.mensagens.add(ouvinte);
    return () => this.mensagens.delete(ouvinte);
  }

  aoFechar(): () => void {
    return () => undefined;
  }

  hello(): RenderHelloResumo | null {
    return { protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'shm' };
  }

  async fechar(): Promise<void> {}

  emitir(m: Record<string, unknown>): void {
    this.mensagens.forEach((o) => o(m));
  }

  de(tipo: string): Record<string, unknown>[] {
    return this.enviados.filter((m) => m.t === tipo);
  }
}

async function abrir(): Promise<{ store: RenderSessionStore; sidecar: SidecarFalso }> {
  const sidecar = new SidecarFalso();
  const store = new RenderSessionStore({ backend: sidecar, relogio, criarJobId: (_a, seq) => `job-${seq}` });
  const abertura = store.abrir({
    cena: cenaDeTeste(3),
    settings: SETTINGS_TESTE,
    captureDraft: { dir: '/tmp/render', basename: 'teste', formats: ['png'], samples: 32 },
  });
  await assentar();
  store.primeiroFrameApresentado();
  await abertura;
  await assentar();
  expect(store.estado()).toBe('preview');
  expect(sidecar.aplicada).toBe(3);
  return { store, sidecar };
}

/** Mesma geometria, revisão nova: o que `montarCena` produz depois de uma edição sem efeito visível. */
const mesmaCena = (revisao: number): SceneSnapshot => cenaDeTeste(revisao);

function comParede(revisao: number, id: string): SceneSnapshot {
  const base = cenaDeTeste(revisao);
  return { ...base, entities: [...base.entities, { ...base.entities[0]!, id }] };
}

describe('captura depois de edições: a revisão do pin é a que o sidecar aplicou', () => {
  it('edições sem efeito visível (noop) não fazem o still pinar revisão desconhecida do sidecar', async () => {
    const { store, sidecar } = await abrir();
    store.definirCena(mesmaCena(4));
    store.definirCena(comParede(5, 'parede-2'));
    store.definirCena(comParede(6, 'parede-2'));
    store.definirCena(comParede(7, 'parede-2'));
    expect(sidecar.de('scene.delta')).toHaveLength(1);
    expect(sidecar.de('scene.resync')).toHaveLength(0);

    store.iniciarStill();
    await assentar();
    const pedido = sidecar.de('render.still.request').at(-1)!;
    expect(pedido.sceneRevision).toBe(sidecar.aplicada);
    expect(store.estado()).toBe('rendering-still');
    expect(store.snapshot().error).toBeNull();
  });

  it('noop seguido de edição real continua incremental (delta base+1, sem snapshot completo)', async () => {
    const { store, sidecar } = await abrir();
    store.definirCena(mesmaCena(4));
    store.definirCena(mesmaCena(5));
    store.definirCena(comParede(6, 'parede-2'));
    expect(sidecar.de('scene.delta')).toHaveLength(1);
    expect(sidecar.de('scene.snapshot')).toHaveLength(1); // só o da abertura
    expect(sidecar.aplicada).toBe(4);
    store.iniciarStill();
    await assentar();
    expect(sidecar.de('render.still.request').at(-1)!.sceneRevision).toBe(4);
  });

  it('cena que chega durante o preparo e não muda nada visível não deixa a captura obsoleta', async () => {
    const sidecar = new SidecarFalso();
    const store = new RenderSessionStore({ backend: sidecar, relogio, criarJobId: (_a, seq) => `job-${seq}` });
    const abertura = store.abrir({ cena: cenaDeTeste(3), settings: SETTINGS_TESTE, captureDraft: { dir: '/tmp/render', basename: 'teste', formats: ['png'], samples: 32 } });
    await assentar();
    expect(store.estado()).toBe('preparing');
    store.definirCena(mesmaCena(4)); // texturas prontas sem diferença para o sidecar
    store.primeiroFrameApresentado();
    await abertura;
    await assentar();
    expect(store.estado()).toBe('preview');
    store.iniciarStill();
    await assentar();
    expect(sidecar.de('render.still.request').at(-1)!.sceneRevision).toBe(sidecar.aplicada);
    expect(store.estado()).toBe('rendering-still');
  });
});

describe('rede de segurança: stale_* refaz o pedido uma vez', () => {
  it('stale_scene: reenvia o snapshot inteiro e captura sem mostrar erro', async () => {
    const { store, sidecar } = await abrir();
    sidecar.aplicada = 99; // o sidecar ficou numa revisão que o front não conhece
    store.iniciarStill();
    await assentar();
    expect(sidecar.de('render.still.request')).toHaveLength(2);
    expect(sidecar.de('scene.snapshot')).toHaveLength(2);
    expect(sidecar.de('render.still.request').at(-1)!.sceneRevision).toBe(sidecar.aplicada);
    expect(store.estado()).toBe('rendering-still');
    expect(store.snapshot().error).toBeNull();
  });

  it('stale_camera e stale_settings: reenviam o que faltou e refazem o pedido', async () => {
    for (const [codigo, reenvio] of [
      ['stale_camera', 'camera.update'],
      ['stale_settings', 'render.settings.set'],
    ] as const) {
      const { store, sidecar } = await abrir();
      sidecar.recusar = codigo;
      const antes = sidecar.de(reenvio).length;
      store.iniciarStill();
      await assentar();
      expect(sidecar.de('render.still.request')).toHaveLength(2);
      expect(sidecar.de(reenvio)).toHaveLength(antes + 1);
      expect(store.estado()).toBe('error');
      expect(store.snapshot().error).toMatchObject({ scope: 'job', code: codigo });
    }
  });

  it('se o segundo pedido também falhar, o erro aparece (uma tentativa só)', async () => {
    const { store, sidecar } = await abrir();
    sidecar.recusar = 'stale_scene';
    sidecar.aplicada = 99;
    // sempre recusa: ignora o snapshot reenviado
    const enviar = sidecar.enviar.bind(sidecar);
    sidecar.enviar = (m) => {
      enviar(m);
      if (m.t === 'scene.snapshot') sidecar.aplicada = 99;
    };
    store.iniciarStill();
    await assentar();
    expect(sidecar.de('render.still.request')).toHaveLength(2);
    expect(store.estado()).toBe('error');
    expect(store.snapshot().error).toMatchObject({ scope: 'job', code: 'stale_scene' });
  });

  it('uma captura nova depois do erro ganha a sua própria tentativa', async () => {
    const { store, sidecar } = await abrir();
    sidecar.recusar = 'stale_camera';
    store.iniciarStill();
    await assentar();
    expect(store.estado()).toBe('error');
    store.dispensarErro();
    await assentar();
    store.iniciarStill();
    await assentar();
    expect(sidecar.de('render.still.request')).toHaveLength(4);
  });
});

describe('mensagem de erro de pins traduzida', () => {
  it.each(['pt', 'en', 'es', 'de', 'fr', 'it', 'pl'] as const)('%s não mostra o texto cru do protocolo', (lang) => {
    useI18n.setState({ lang });
    for (const code of ['stale_scene', 'stale_camera', 'stale_settings']) {
      const texto = mensagemDeFalhaDeCaptura({
        scope: 'job',
        code,
        message: 'scene/camera/settings pins were checked before any work',
        retryable: true,
      });
      expect(texto).not.toContain('pins were checked');
      expect(texto).not.toContain('{detail}');
      expect(texto.length).toBeGreaterThan(20);
    }
  });
});
