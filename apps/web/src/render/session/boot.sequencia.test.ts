/** Numeração `seq` do host reinicia a cada novo processo do sidecar (regressão: `seq 1022 after 0`). */
import { describe, expect, it } from 'vitest';
import { backendDoSupervisor } from './boot.ts';
import type { EstadoSupervisor, SupervisorRender } from '../supervisor.ts';

function supervisorFalso(manterVivo = false) {
  const enviados: Array<Record<string, unknown>> = [];
  let ouvinte: ((estado: EstadoSupervisor) => void) | null = null;
  let fase = 'ociosa';
  const estado = (): EstadoSupervisor => ({ fase, protocolo: null, features: [] }) as unknown as EstadoSupervisor;
  const supervisor = {
    estado,
    aoMudar: (fn: (e: EstadoSupervisor) => void) => {
      ouvinte = fn;
      return () => {
        ouvinte = null;
      };
    },
    aoMensagem: () => () => undefined,
    enviar: (m: Record<string, unknown>) => enviados.push(m),
    iniciar: async () => {
      fase = 'pronta';
    },
    reiniciar: async () => {
      fase = 'pronta';
    },
    parar: async () => {
      // W10: com o pré-aquecimento segurando uma referência, `parar` não encerra o processo/conexão.
      if (!manterVivo) fase = 'ociosa';
    },
  } as unknown as SupervisorRender;
  return { supervisor, enviados, mudar: (f: string) => { fase = f; ouvinte?.(estado()); } };
}

describe('backendDoSupervisor: numeração seq', () => {
  it('numera de 1 em 1 e volta a 1 depois de fechar e reabrir', async () => {
    const { supervisor, enviados } = supervisorFalso();
    const backend = backendDoSupervisor(supervisor);
    await backend.iniciar();
    backend.enviar({ t: 'camera.update' });
    backend.enviar({ t: 'camera.update' });
    expect(enviados.map((m) => m.seq)).toEqual([1, 2]);
    await backend.fechar();
    await backend.iniciar();
    backend.enviar({ t: 'welcome' });
    expect(enviados[2]?.seq).toBe(1);
  });

  it('zera quando o supervisor reconecta a um processo novo (fase conectando)', async () => {
    const { supervisor, enviados, mudar } = supervisorFalso();
    const backend = backendDoSupervisor(supervisor);
    await backend.iniciar();
    backend.enviar({ t: 'a' });
    backend.enviar({ t: 'b' });
    mudar('conectando');
    backend.enviar({ t: 'welcome' });
    expect(enviados[2]?.seq).toBe(1);
  });

  it('mantém a numeração quando o processo continua vivo (reabrir com pré-aquecimento)', async () => {
    const { supervisor, enviados } = supervisorFalso(true);
    const backend = backendDoSupervisor(supervisor);
    await backend.iniciar();
    backend.enviar({ t: 'welcome' });
    backend.enviar({ t: 'scene.snapshot' });
    expect(enviados.map((m) => m.seq)).toEqual([1, 2]);
    // W10: fechar a aba não encerra o sidecar (referência do pré-aquecimento); a fase segue `pronta` e a mesma
    // conexão continua — repetir `seq 1` faria o sidecar descartar a cena como duplicata.
    await backend.fechar();
    await backend.iniciar();
    backend.enviar({ t: 'welcome' });
    expect(enviados[2]?.seq).toBe(3);
  });

  it('ack/pong/bye seguem sem seq', async () => {
    const { supervisor, enviados } = supervisorFalso();
    const backend = backendDoSupervisor(supervisor);
    await backend.iniciar();
    backend.enviar({ t: 'ack', ack: 1 });
    expect(enviados[0]?.seq).toBeUndefined();
  });
});
