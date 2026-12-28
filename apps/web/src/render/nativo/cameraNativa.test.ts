import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RenderCamera } from '@hestia/plugin-api';
import {
  cameraNativaAtiva,
  COMANDO_CAMERA_NATIVA,
  reiniciarCameraNativa,
  tentarEnviarCameraNativa,
} from './cameraNativa.ts';

function cam(x: number): RenderCamera {
  return {
    projection: 'perspective',
    position: { x, y: -5, z: 2 },
    target: { x: 0, y: 0, z: 1 },
    up: { x: 0, y: 0, z: 1 },
    fovY: 1.0,
    orthoHeight: 0,
    near: 0.1,
    far: 1000,
  };
}

afterEach(() => {
  reiniciarCameraNativa();
});

describe('cameraNativa (Bloco A)', () => {
  it('cai automaticamente para WebSocket quando invoke está ausente ou devolve false', async () => {
    const fb = vi.fn();
    expect(tentarEnviarCameraNativa(cam(1), 1, fb, () => null)).toBe(false);
    expect(cameraNativaAtiva()).toBe(false);

    reiniciarCameraNativa();
    const invokeFalse = vi.fn(async () => false);
    // Na primeira sondagem devolve false (o chamador já envia por WS), sem duplicar o fallback.
    expect(tentarEnviarCameraNativa(cam(2), 2, fb, () => invokeFalse)).toBe(false);
    await Promise.resolve();
    await Promise.resolve();
    expect(invokeFalse).toHaveBeenCalledWith(COMANDO_CAMERA_NATIVA, { camera: cam(2), rev: 2 });
    expect(fb).toHaveBeenCalledTimes(0);
    expect(cameraNativaAtiva()).toBe(false);
    // Depois de marcar indisponível, não volta a chamar invoke.
    expect(tentarEnviarCameraNativa(cam(3), 3, fb, () => invokeFalse)).toBe(false);
    expect(invokeFalse).toHaveBeenCalledTimes(1);
  });

  it('usa último-vence sem fila quando o canal nativo está ativo e cai para WS em erro', async () => {
    const resolvers: Array<(v: boolean) => void> = [];
    const sent: number[] = [];
    const invoke = vi.fn(async (_cmd: string, args?: Record<string, unknown>) => {
      sent.push((args?.rev as number) ?? 0);
      return await new Promise<boolean>((resolve) => resolvers.push(resolve));
    });
    const fb = vi.fn();

    tentarEnviarCameraNativa(cam(1), 1, fb, () => invoke);
    resolvers.shift()!(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(cameraNativaAtiva()).toBe(true);

    // Envia rev 2, depois 3 e 4 enquanto 2 ainda está em voo: rev 3 deve ser descartada.
    expect(tentarEnviarCameraNativa(cam(2), 2, fb, () => invoke)).toBe(true);
    expect(tentarEnviarCameraNativa(cam(3), 3, fb, () => invoke)).toBe(true);
    expect(tentarEnviarCameraNativa(cam(4), 4, fb, () => invoke)).toBe(true);
    resolvers.shift()!(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(sent).toEqual([1, 2, 4]);

    // Falha no meio do gesto cai para WebSocket.
    invoke.mockRejectedValueOnce(new Error('superfície encerrada'));
    resolvers.shift()!(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(tentarEnviarCameraNativa(cam(5), 5, fb, () => invoke)).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(fb).toHaveBeenCalledTimes(1);
    expect(cameraNativaAtiva()).toBe(false);
  });
});
