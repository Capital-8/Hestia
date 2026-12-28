/** Queda por silêncio da interface (máquina sobrecarregada, computador suspenso): a prévia volta sozinha. */
import { describe, expect, it } from 'vitest';
import type { BackendRender, RelogioSessao } from './boot.ts';
import { esperarReconexao, JANELA_RETOMADA_MS } from './retomadaSilencio.ts';
import { RenderSessionStore } from './store.ts';
import { CAMERA_TESTE, cenaDeTeste, SETTINGS_TESTE } from './testkit.ts';

const assentar = async (): Promise<void> => {
  for (let i = 0; i < 60; i += 1) await Promise.resolve();
};

const SILENCIO = { t: 'error', error: { code: 'heartbeat_timeout', message: 'sem sinal do host', fatal: true } };

function montar(): {
  store: RenderSessionStore;
  enviados: Record<string, unknown>[];
  emitir: (m: Record<string, unknown>) => void;
  reconectar: (ok: boolean) => void;
  andar: (ms: number) => void;
  de: (t: string) => Record<string, unknown>[];
} {
  const enviados: Record<string, unknown>[] = [];
  const ouvintes = new Set<(m: Record<string, unknown>) => void>();
  let agora = 0;
  let responder: ((ok: boolean) => void) | null = null;
  const relogio: RelogioSessao = { setTimeout: () => 0, clearTimeout: () => undefined, agora: () => agora };
  const backend: BackendRender = {
    iniciar: async () => undefined,
    enviar: (m) => void enviados.push(m),
    aoMensagem: (o) => (ouvintes.add(o), () => ouvintes.delete(o)),
    aoFechar: () => () => undefined,
    hello: () => ({ protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'ws' }),
    fechar: () => undefined,
    aguardarReconexao: () => new Promise<boolean>((r) => (responder = r)),
  };
  const store = new RenderSessionStore({ backend, relogio });
  return {
    store,
    enviados,
    emitir: (m) => ouvintes.forEach((o) => o(m)),
    reconectar: (ok) => responder?.(ok),
    andar: (ms) => (agora += ms),
    de: (t) => enviados.filter((m) => m.t === t),
  };
}

async function abrir(m: ReturnType<typeof montar>): Promise<void> {
  void m.store.abrir({ cena: cenaDeTeste(), settings: SETTINGS_TESTE, captureDraft: { dir: '/tmp/render' } });
  await assentar();
  m.store.primeiroFrameApresentado();
  await assentar();
  expect(m.store.estado()).toBe('preview');
}

describe('retomada depois do silêncio', () => {
  it('espera a conexão nova, reenvia cena e câmera atual e volta à prévia sem mostrar erro', async () => {
    const m = montar();
    await abrir(m);
    const camera = { ...CAMERA_TESTE, position: { x: 3, y: 4, z: 1.65 } };
    m.store.definirCamera(camera);
    m.emitir(SILENCIO);
    await assentar();
    expect(m.store.estado()).toBe('preparing');
    expect(m.store.snapshot().error).toBeNull();
    // Nada vai para o socket que está fechando.
    expect(m.de('welcome')).toHaveLength(1);
    m.reconectar(true);
    await assentar();
    expect(m.de('welcome')).toHaveLength(2);
    expect(m.de('scene.snapshot')).toHaveLength(2);
    expect(m.de('camera.update').at(-1)).toMatchObject({ camera: { position: camera.position } });
    m.store.primeiroFrameApresentado();
    await assentar();
    expect(m.store.estado()).toBe('preview');
  });

  it('a pausa pedida pela pessoa continua depois da retomada', async () => {
    const m = montar();
    await abrir(m);
    m.store.pausar();
    m.emitir(SILENCIO);
    m.reconectar(true);
    await assentar();
    m.store.primeiroFrameApresentado();
    await assentar();
    expect(m.store.snapshot()).toMatchObject({ state: 'paused', pauseReason: 'user' });
  });

  it('se a conexão não volta, o erro aparece', async () => {
    const m = montar();
    await abrir(m);
    m.emitir(SILENCIO);
    m.reconectar(false);
    await assentar();
    expect(m.store.estado()).toBe('error');
    expect(m.store.snapshot().error).toMatchObject({ code: 'heartbeat_timeout' });
  });

  it('a segunda queda na mesma janela mostra o erro; depois dela volta a retomar', async () => {
    const m = montar();
    await abrir(m);
    m.emitir(SILENCIO);
    m.reconectar(true);
    await assentar();
    m.store.primeiroFrameApresentado();
    await assentar();
    m.andar(JANELA_RETOMADA_MS - 1);
    m.emitir(SILENCIO);
    await assentar();
    expect(m.store.estado()).toBe('error');
    m.store.retomarErro();
    await assentar();
    m.store.primeiroFrameApresentado();
    await assentar();
    m.andar(1);
    m.emitir(SILENCIO);
    await assentar();
    expect(m.store.estado()).toBe('preparing');
  });

  it('fechar a vista durante a espera não reabre nada', async () => {
    const m = montar();
    await abrir(m);
    m.emitir(SILENCIO);
    await assentar();
    m.store.fechar();
    m.reconectar(true);
    await assentar();
    expect(m.store.estado()).toBe('idle');
    expect(m.de('welcome')).toHaveLength(1);
  });
});

describe('esperarReconexao', () => {
  const fonte = (inicial: string) => {
    let fase = inicial;
    const ouvintes = new Set<(e: { fase: string }) => void>();
    return {
      ouvintes,
      ir: (f: string) => ((fase = f), ouvintes.forEach((o) => o({ fase }))),
      estado: () => ({ fase }),
      aoMudar: (o: (e: { fase: string }) => void) => (ouvintes.add(o), o({ fase }), () => ouvintes.delete(o)),
    };
  };

  it('a fase `pronta` da conexão que ainda está fechando não conta', async () => {
    const f = fonte('pronta');
    let resultado: boolean | null = null;
    void esperarReconexao(f).then((ok) => (resultado = ok));
    await assentar();
    expect(resultado).toBeNull();
    f.ir('reconectando');
    f.ir('conectando');
    f.ir('pronta');
    await assentar();
    expect(resultado).toBe(true);
    expect(f.ouvintes.size).toBe(0);
  });

  it('já em falha responde na hora e não deixa ouvinte', async () => {
    const f = fonte('falha');
    await expect(esperarReconexao(f)).resolves.toBe(false);
    expect(f.ouvintes.size).toBe(0);
  });
});
