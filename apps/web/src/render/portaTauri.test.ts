import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { emDesktopComRender, portaRenderDoDesktop } from './portaTauri.ts';
import { assinadorWebCrypto } from './transport.ts';

type Chamada = { comando: string; args?: Record<string, unknown> };
type ComTauri = typeof globalThis & { __TAURI_INTERNALS__?: { invoke?: (comando: string, args?: Record<string, unknown>) => Promise<unknown> } };

const chamadas: Chamada[] = [];
let respostas: Record<string, unknown> = {};

function instalarTauri(resposta: Record<string, unknown>): void {
  chamadas.length = 0;
  respostas = resposta;
  (globalThis as ComTauri).__TAURI_INTERNALS__ = {
    invoke: async (comando, args) => {
      chamadas.push(args === undefined ? { comando } : { comando, args });
      const valor = respostas[comando];
      if (valor instanceof Error) throw valor;
      return valor;
    },
  };
}

afterEach(() => {
  delete (globalThis as ComTauri).__TAURI_INTERNALS__;
});

describe('porta Tauri do render', () => {
  it('detecta o desktop e mapeia o ready de render_spawn', async () => {
    instalarTauri({ render_spawn: { pid: 99, porta: 50123, protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'none' } });
    expect(emDesktopComRender()).toBe(true);

    const pronto = await portaRenderDoDesktop().iniciar();
    expect(chamadas).toEqual([{ comando: 'render_spawn' }]);
    expect(pronto).toEqual({ pid: 99, porta: 50123, protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'none' });
  });

  it('rejeita ready sem porta em vez de seguir com NaN', async () => {
    instalarTauri({ render_spawn: { pid: 99 } });
    await expect(portaRenderDoDesktop().iniciar()).rejects.toMatchObject({ codigo: 'ready_invalido' });
  });

  it('prova pelo render_auth_proof (caminho padrão), sem pedir o token ao webview', async () => {
    const token = 'b'.repeat(64);
    instalarTauri({ render_token: token, render_auth_proof: 'prova-do-rust' });

    const prova = await portaRenderDoDesktop().assinar('hestia-host', 'np', 'nh');
    expect(prova).toBe('prova-do-rust');
    expect(chamadas).toEqual([
      { comando: 'render_auth_proof', args: { rotulo: 'hestia-host', noncePlugin: 'np', nonceHost: 'nh' } },
    ]);
    expect(chamadas.map((c) => c.comando)).not.toContain('render_token');
  });

  it('assina o rótulo do plugin com os mesmos nonces (prova mútua)', async () => {
    instalarTauri({ render_auth_proof: 'prova-do-plugin' });
    const prova = await portaRenderDoDesktop().assinar('hestia-plugin', 'nonce-plugin', 'nonce-host');
    expect(prova).toBe('prova-do-plugin');
    expect(chamadas.at(-1)).toEqual({
      comando: 'render_auth_proof',
      args: { rotulo: 'hestia-plugin', noncePlugin: 'nonce-plugin', nonceHost: 'nonce-host' },
    });
  });

  it('a fórmula HMAC do host é a mesma do Rust (rótulo|noncePlugin|nonceHost)', async () => {
    const token = 'c'.repeat(64);
    const assinar = await assinadorWebCrypto(token);
    const prova = await assinar('hestia-host', 'np', 'nh');
    const esperado = createHmac('sha256', token).update('hestia-host|np|nh').digest('base64');
    expect(prova).toBe(esperado);
    expect(await assinar('hestia-plugin', 'np', 'nh')).not.toBe(prova);
  });

  it('erro do render_auth_proof vira token_indisponivel (fail-closed)', async () => {
    instalarTauri({ render_auth_proof: new Error('token ainda não existe') });
    await expect(portaRenderDoDesktop().assinar('hestia-host', 'np', 'nh')).rejects.toMatchObject({
      codigo: 'token_indisponivel',
    });
  });

  it('render_status devolve o ring de stderr e o código de saída', async () => {
    instalarTauri({ render_status: { rodando: false, porta: null, saida: 7, stderr: ['erro A'] } });
    await expect(portaRenderDoDesktop().status()).resolves.toEqual({ rodando: false, porta: null, saida: 7, stderr: ['erro A'] });
  });

  it('render_preview_frame devolve bytes crus do ArrayBuffer', async () => {
    const bytes = Uint8Array.from([1, 2, 3, 4]);
    instalarTauri({ render_preview_frame: bytes.buffer });
    const quadro = await portaRenderDoDesktop().quadroPrevia('preview');
    expect(quadro).toBeInstanceOf(Uint8Array);
    expect([...(quadro ?? [])]).toEqual([1, 2, 3, 4]);
    expect(chamadas.at(-1)).toEqual({ comando: 'render_preview_frame', args: { name: 'preview' } });
  });

  it('F1.20: pasta padrão de saída vem do comando do host; falha vira null (a captura avisa)', async () => {
    instalarTauri({ render_pasta_saida_padrao: '/home/teste/Documents/Hestia/Renderizacoes' });
    await expect(portaRenderDoDesktop().pastaSaidaPadrao()).resolves.toBe('/home/teste/Documents/Hestia/Renderizacoes');
    expect(chamadas.at(-1)).toEqual({ comando: 'render_pasta_saida_padrao' });
    instalarTauri({ render_pasta_saida_padrao: new Error('Documentos indisponível') });
    await expect(portaRenderDoDesktop().pastaSaidaPadrao()).resolves.toBeNull();
    instalarTauri({ render_pasta_saida_padrao: '' });
    await expect(portaRenderDoDesktop().pastaSaidaPadrao()).resolves.toBeNull();
  });

  it('fora do desktop falha com sem_desktop', async () => {
    expect(emDesktopComRender()).toBe(false);
    await expect(portaRenderDoDesktop().iniciar()).rejects.toMatchObject({ codigo: 'sem_desktop' });
  });
});
