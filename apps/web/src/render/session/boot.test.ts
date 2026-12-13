/**
 * Preparação da sessão (F1.12): hello/welcome, snapshot/settings/câmera na ordem e espera do
 * primeiro frame, com timeout.
 */

import { describe, expect, it } from 'vitest';
import { prepararSessao, type BackendRender, type RelogioSessao } from './boot.ts';
import type { RenderHelloResumo } from './types.ts';
import { CAMERA_TESTE, cenaDeTeste, SETTINGS_TESTE } from './testkit.ts';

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

/** Backend que **recebe** o `welcome` (host→plugin) e nunca o envia de volta. */
class BackendFalso implements BackendRender {
  enviados: Record<string, unknown>[] = [];
  iniciarChamadas = 0;
  fecharChamadas = 0;
  private mensagens = new Set<(m: Record<string, unknown>) => void>();
  private fechamentos = new Set<(motivo: string) => void>();

  async iniciar(): Promise<void> {
    this.iniciarChamadas += 1;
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
    return { protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'shm' };
  }

  async fechar(): Promise<void> {
    this.fecharChamadas += 1;
    this.fechamentos.forEach((ouvinte) => ouvinte('bye'));
  }

  emitir(mensagem: Record<string, unknown>): void {
    this.mensagens.forEach((ouvinte) => ouvinte(mensagem));
  }
}

async function assentar(): Promise<void> {
  for (let i = 0; i < 20; i += 1) await Promise.resolve();
}

const opcoes = (backend: BackendRender, relogio: RelogioSessao, primeiroFrame: Promise<void>) => ({
  backend,
  cena: cenaDeTeste(),
  camera: CAMERA_TESTE,
  settings: SETTINGS_TESTE,
  outputRoots: ['/tmp/render'],
  sessionId: 'sessao-1',
  primeiroFrame,
  relogio,
  timeoutMs: 100,
});

describe('prepararSessao', () => {
  it('envia o welcome (host→plugin) antes do snapshot/settings/câmera e resolve com o canal', async () => {
    const backend = new BackendFalso();
    const resultado = await prepararSessao(opcoes(backend, new RelogioFalso(), Promise.resolve()));
    expect(backend.iniciarChamadas).toBe(1);
    expect(backend.enviados.map((m) => m.t)).toEqual(['welcome', 'scene.snapshot', 'render.settings.set', 'camera.update']);
    expect(backend.enviados[0]).toMatchObject({
      t: 'welcome',
      protocol: '1.2',
      sessionId: 'sessao-1',
      cameraMode: 'follow-hestia',
      heartbeatMs: 5_000,
      resumed: false,
      render: { contract: 'render-scene/1.2', sceneRevision: 3, settingsRev: 1, outputRoots: ['/tmp/render'], preview: 'shm' },
    });
    expect((backend.enviados[0]!.granted as string[])).toContain('render.still');
    expect(backend.enviados[1]!.snapshot).toEqual(cenaDeTeste());
    expect(backend.enviados[2]).toMatchObject({ settingsRev: 1, settings: SETTINGS_TESTE });
    expect(backend.enviados[3]).toMatchObject({ cameraRev: 1, origin: 'hestia', camera: CAMERA_TESTE });
    expect(resultado.canalPrevia).toBe('shm');
    expect(resultado.welcome?.sessionId).toBe('sessao-1');
    expect(resultado.hello.protocolo).toBe('1.2');
  });

  it('avisa as etapas nomeadas, sem % inventado (E2)', async () => {
    const etapas: string[] = [];
    await prepararSessao({ ...opcoes(new BackendFalso(), new RelogioFalso(), Promise.resolve()), aoEtapa: (etapa) => etapas.push(etapa) });
    expect(etapas).toEqual(['backend', 'handshake', 'cena', 'settings', 'primeiro-frame']);
  });

  it('não espera um welcome vindo do backend: só o primeiro frame segura a preparação', async () => {
    const backend = new BackendFalso();
    const relogio = new RelogioFalso();
    const promessa = prepararSessao(opcoes(backend, relogio, Promise.resolve()));
    await assentar();
    await expect(promessa).resolves.toMatchObject({ canalPrevia: 'shm' });
    expect(backend.enviados[0]!.t).toBe('welcome');
  });

  it('falha com timeout quando o primeiro frame não é apresentado', async () => {
    const backend = new BackendFalso();
    const relogio = new RelogioFalso();
    const promessa = prepararSessao(opcoes(backend, relogio, new Promise<void>(() => undefined)));
    await assentar();
    relogio.avancar(101);
    await expect(promessa).rejects.toMatchObject({ codigo: 'timeout' });
    expect(backend.enviados.map((m) => m.t)).toEqual(['welcome', 'scene.snapshot', 'render.settings.set', 'camera.update']);
  });

  it('cena recusada pelo sidecar (bad_request não fatal) falha na hora com o motivo, sem esperar o teto', async () => {
    const backend = new BackendFalso();
    const relogio = new RelogioFalso();
    const promessa = prepararSessao(opcoes(backend, relogio, new Promise<void>(() => undefined)));
    await assentar();
    backend.emitir({ t: 'error', error: { code: 'bad_request', fatal: false, message: 'invalid scene: materials.textures[0].textureId: textura "x" não existe no snapshot' } });
    await expect(promessa).rejects.toMatchObject({ codigo: 'scene_invalid', retryable: false });
    // um bad_request qualquer (fora de cena) continua não derrubando a preparação
    const backend2 = new BackendFalso();
    const relogio2 = new RelogioFalso();
    const p2 = prepararSessao(opcoes(backend2, relogio2, new Promise<void>(() => undefined)));
    await assentar();
    backend2.emitir({ t: 'error', error: { code: 'bad_request', fatal: false, message: 'camera inválida' } });
    relogio2.avancar(101);
    await expect(p2).rejects.toMatchObject({ codigo: 'timeout' });
  });

  it('sem raiz de saída não confirma shm: welcome cai no fallback ws', async () => {
    const backend = new BackendFalso();
    const resultado = await prepararSessao({ ...opcoes(backend, new RelogioFalso(), Promise.resolve()), outputRoots: [] });
    expect(resultado.canalPrevia).toBe('ws');
    expect(backend.enviados[0]).toMatchObject({ render: { outputRoots: [], preview: 'ws' } });
    expect((backend.enviados[0]!.granted as string[])).toContain('render.preview');
  });
});
