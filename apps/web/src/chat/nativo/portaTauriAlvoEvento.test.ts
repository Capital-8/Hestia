import { afterEach, describe, expect, it } from 'vitest';
import { criarPortaTauriIa } from './portaTauri.ts';

// O plugin de eventos do Tauri 2 exige `target` no `listen`; sem ele o comando falha ("missing required key target")
// e a conversa da IA (e os eventos do render nativo) nunca recebem nada.
describe('listen do Tauri pelas internas leva o alvo do evento', () => {
  const janela = globalThis as Record<string, unknown>;
  const anterior = janela.__TAURI_INTERNALS__;
  afterEach(() => { janela.__TAURI_INTERNALS__ = anterior; });

  function simular() {
    const chamadas: Array<[string, Record<string, unknown> | undefined]> = [];
    janela.__TAURI_INTERNALS__ = {
      transformCallback: () => 1,
      invoke: (comando: string, args?: Record<string, unknown>) => {
        chamadas.push([comando, args]);
        return Promise.resolve(comando === 'plugin:event|listen' ? 7 : undefined);
      },
    };
    return chamadas;
  }

  it('chat: ouvirStream manda target', async () => {
    const chamadas = simular();
    const porta = criarPortaTauriIa();
    expect(porta).not.toBeNull();
    await porta!.ouvirStream(() => undefined);
    const listen = chamadas.find(([c]) => c === 'plugin:event|listen');
    expect(listen?.[1]).toMatchObject({ event: 'ia:stream', target: { kind: 'Any' } });
  });

});
