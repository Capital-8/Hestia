import { describe, expect, it } from 'vitest';
import type { Assinador, Fechamento, Transporte } from './transport.ts';
import {
  esquecerSupervisor,
  SupervisorRender,
  supervisorDaView,
  type Conector,
  type PortaRender,
  type ProntoSidecar,
  type Relogio,
  type StatusSidecar,
} from './supervisor.ts';

/** Cede o event loop: as transições do supervisor encadeiam promessas. */
async function assentar(): Promise<void> {
  for (let i = 0; i < 24; i += 1) await Promise.resolve();
}

/** Relógio manual: `avancar` executa os timers em ordem de vencimento (inclui os agendados durante). */
class RelogioFalso implements Relogio {
  t = 0;
  private proximoId = 1;
  private tarefas = new Map<number, { quando: number; fn: () => void }>();

  setTimeout(fn: () => void, ms: number): unknown {
    const id = this.proximoId;
    this.proximoId += 1;
    this.tarefas.set(id, { quando: this.t + ms, fn });
    return id;
  }

  clearTimeout(id: unknown): void {
    if (typeof id === 'number') this.tarefas.delete(id);
  }

  agora(): number {
    return this.t;
  }

  async avancar(ms: number): Promise<void> {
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
      await assentar();
    }
    this.t = alvo;
    await assentar();
  }
}

class TransporteFalso implements Transporte {
  readonly hello = { protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'none', nonce: '', versaoBackend: null } as const;
  aberto = true;
  enviados: Record<string, unknown>[] = [];
  aoFechar: ((fechamento: Fechamento) => void) | null = null;
  aoMensagem: ((mensagem: Record<string, unknown>) => void) | null = null;

  enviar(mensagem: Record<string, unknown>): void {
    this.enviados.push(mensagem);
  }

  bye(motivo?: string): void {
    this.enviados.push({ t: 'bye', reason: motivo ?? 'host_closed' });
    this.aberto = false;
  }

  fechar(): void {
    this.aberto = false;
  }

  cair(motivo = 'queda'): void {
    this.aberto = false;
    this.aoFechar?.({ codigo: 1006, motivo, limpo: false });
  }

  receber(mensagem: Record<string, unknown>): void {
    this.aoMensagem?.(mensagem);
  }
}

class PortaFalsa implements PortaRender {
  desktop = true;
  pronto: ProntoSidecar = { pid: 4242, porta: 50123, protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'none' };
  statusFalso: StatusSidecar = { rodando: true, porta: 50123, saida: null, stderr: [] };
  iniciarChamadas = 0;
  pararChamadas = 0;
  assinar: Assinador = async () => 'prova';

  emDesktop(): boolean {
    return this.desktop;
  }

  async iniciar(): Promise<ProntoSidecar> {
    this.iniciarChamadas += 1;
    return this.pronto;
  }

  async parar(): Promise<void> {
    this.pararChamadas += 1;
  }

  async status(): Promise<StatusSidecar> {
    return this.statusFalso;
  }

  async pastaSaidaPadrao(): Promise<string | null> {
    return '/home/teste/Documents/Hestia/Renderizacoes';
  }

  async quadroPrevia(): Promise<Uint8Array | null> {
    return null;
  }
}

function conectorControlado(): { conector: Conector; transportes: TransporteFalso[] } {
  const transportes: TransporteFalso[] = [];
  const conector: Conector = async (opcoes) => {
    const transporte = new TransporteFalso();
    transporte.aoFechar = opcoes.aoFechar;
    transporte.aoMensagem = opcoes.aoMensagem;
    transportes.push(transporte);
    return transporte;
  };
  return { conector, transportes };
}

function criar(opcoes?: { conector?: Conector; porta?: PortaFalsa }) {
  const porta = opcoes?.porta ?? new PortaFalsa();
  const relogio = new RelogioFalso();
  const controle = opcoes?.conector ? { conector: opcoes.conector, transportes: [] as TransporteFalso[] } : conectorControlado();
  const supervisor = new SupervisorRender({ porta, conector: controle.conector, relogio, viewId: 'teste' });
  return { porta, relogio, supervisor, transportes: controle.transportes };
}

describe('supervisor do sidecar', () => {
  it('sobe o processo sob demanda, lê o ready e conecta', async () => {
    const { porta, supervisor } = criar();
    expect(porta.iniciarChamadas).toBe(0);
    expect(supervisor.estado().fase).toBe('parada');

    await supervisor.iniciar();

    const estado = supervisor.estado();
    expect(porta.iniciarChamadas).toBe(1);
    expect(estado.fase).toBe('pronta');
    expect(estado.porta).toBe(50123);
    expect(estado.pid).toBe(4242);
    expect(estado.protocolo).toBe('1.2');
    expect(estado.previa).toBe('none');
  });

  it('entrega quadros binários de prévia só aos assinantes, sem contar como mensagem', async () => {
    let aoBinario: ((bytes: Uint8Array) => void) | undefined;
    const conector: Conector = async (opcoes) => {
      aoBinario = opcoes.aoBinario;
      return new TransporteFalso();
    };
    const { supervisor } = criar({ conector });
    await supervisor.iniciar();

    const recebidos: Uint8Array[] = [];
    const cancelar = supervisor.aoBinario((bytes) => recebidos.push(bytes));
    aoBinario?.(new Uint8Array([1, 2, 3]));
    expect(recebidos).toHaveLength(1);
    expect(supervisor.estado().mensagens).toBe(0);

    cancelar();
    aoBinario?.(new Uint8Array([4]));
    expect(recebidos).toHaveLength(1);
  });

  it('uma instância por view: iniciar/parar são contados por referência', async () => {
    const { porta, relogio, supervisor } = criar();
    await supervisor.iniciar();
    await supervisor.iniciar();
    expect(porta.iniciarChamadas).toBe(1);

    await supervisor.parar();
    await supervisor.parar();
    await relogio.avancar(0);
    expect(porta.pararChamadas).toBe(1);
    expect(supervisor.estado().fase).toBe('parada');
  });

  it('A2: reabrir durante `encerrando` espera o teardown e sobe uma geração nova', async () => {
    class PortaLenta extends PortaFalsa {
      private liberar: (() => void) | null = null;
      override async parar(): Promise<void> {
        this.pararChamadas += 1;
        if (!this.liberar) await new Promise<void>((resolve) => { this.liberar = resolve; });
      }
      soltar(): void {
        this.liberar?.();
      }
    }
    const porta = new PortaLenta();
    const { supervisor, relogio } = criar({ porta });
    await supervisor.iniciar();
    await supervisor.parar();

    const avanco = relogio.avancar(0);
    await assentar();
    expect(supervisor.estado().fase).toBe('encerrando');

    const reabrir = supervisor.iniciar();
    await assentar();
    // Ainda aguardando o `bye`/terminate: não devolve cedo nem falha.
    expect(supervisor.estado().fase).toBe('encerrando');

    porta.soltar();
    await avanco;
    await reabrir;
    expect(supervisor.estado().fase).toBe('pronta');
    expect(porta.iniciarChamadas).toBe(2);
    expect(porta.pararChamadas).toBe(1);
  });

  it('StrictMode: parar e iniciar no mesmo tick não mata o sidecar', async () => {
    const { porta, relogio, supervisor } = criar();
    await supervisor.iniciar();
    await supervisor.parar();
    await supervisor.iniciar();
    await relogio.avancar(0);

    expect(porta.pararChamadas).toBe(0);
    expect(supervisor.estado().fase).toBe('pronta');
  });

  it('reconecta com recuo 1/2/4/8/15 s quando o processo continua vivo', async () => {
    const conector: Conector = async () => {
      throw new Error('socket fechou');
    };
    const { porta, relogio, supervisor } = criar({ conector });
    await supervisor.iniciar();
    expect(supervisor.estado().fase).toBe('reconectando');

    const atrasos: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const espera = supervisor.estado().proximaTentativaMs;
      expect(espera).not.toBeNull();
      atrasos.push(espera ?? -1);
      await relogio.avancar(espera ?? 0);
    }

    expect(atrasos).toEqual([1_000, 2_000, 4_000, 8_000, 15_000]);
    expect(porta.iniciarChamadas).toBe(1);
    const estado = supervisor.estado();
    expect(estado.fase).toBe('falha');
    expect(estado.diagnostico?.codigo).toBe('sem_conexao');
  });

  it('queda de WebSocket com processo vivo reconecta e volta a pronta', async () => {
    const { relogio, supervisor, transportes } = criar();
    await supervisor.iniciar();
    expect(transportes).toHaveLength(1);

    transportes[0]?.cair('heartbeat_timeout');
    await assentar();
    expect(supervisor.estado().fase).toBe('reconectando');
    expect(supervisor.estado().proximaTentativaMs).toBe(1_000);

    await relogio.avancar(1_000);
    expect(supervisor.estado().fase).toBe('pronta');
    expect(supervisor.estado().tentativa).toBe(0);
    expect(transportes).toHaveLength(2);
  });

  it('crash: uma tentativa, 2 em 60 s vira falha com stderr e código de saída', async () => {
    const porta = new PortaFalsa();
    porta.statusFalso = { rodando: false, porta: null, saida: 7, stderr: ['erro A', 'erro B'] };
    const conector: Conector = async () => {
      throw new Error('processo morreu');
    };
    const { relogio, supervisor } = criar({ porta, conector });

    await supervisor.iniciar();
    expect(supervisor.estado().fase).toBe('reconectando');
    expect(supervisor.estado().proximaTentativaMs).toBe(500);

    await relogio.avancar(500);
    const estado = supervisor.estado();
    expect(estado.fase).toBe('falha');
    expect(estado.diagnostico?.codigo).toBe('crash_loop');
    expect(estado.diagnostico?.codigoSaida).toBe(7);
    expect(estado.diagnostico?.stderr).toEqual(['erro A', 'erro B']);
    expect(estado.diagnostico?.dica).toContain('processo morreu');
    expect(porta.iniciarChamadas).toBe(2);

    // Terminal: não há novo spawn até uma ação manual.
    await relogio.avancar(60_000);
    expect(porta.iniciarChamadas).toBe(2);

    await supervisor.reiniciar();
    expect(supervisor.estado().fase).toBe('reconectando');
    expect(porta.iniciarChamadas).toBe(3);
  });

  it('queda no handshake com aoFechar + rejeição conta uma vez e faz a tentativa automática', async () => {
    const porta = new PortaFalsa();
    porta.statusFalso = { rodando: false, porta: null, saida: 1, stderr: ['morreu no handshake'] };
    let chamadas = 0;
    const conector: Conector = async (opcoes) => {
      chamadas += 1;
      if (chamadas === 1) {
        // O socket real emite `close` e o handshake rejeita pela mesma causa (B1).
        opcoes.aoFechar({ codigo: 1006, motivo: 'fechado durante o handshake', limpo: false });
        throw new Error('o sidecar fechou a conexão durante o handshake');
      }
      const transporte = new TransporteFalso();
      transporte.aoFechar = opcoes.aoFechar;
      return transporte;
    };
    const { relogio, supervisor } = criar({ porta, conector });

    await supervisor.iniciar();
    // Uma única queda: backoff de crash, nunca `crash_loop` terminal.
    expect(porta.iniciarChamadas).toBe(1);
    expect(supervisor.estado().fase).toBe('reconectando');
    expect(supervisor.estado().proximaTentativaMs).toBe(500);
    expect(supervisor.estado().diagnostico).toBeNull();

    await relogio.avancar(500);
    expect(porta.iniciarChamadas).toBe(2);
    expect(supervisor.estado().fase).toBe('pronta');
  });

  it('aoFechar + rejeição em duas tentativas: 2 em 60 s vira erro terminal sem duplicar spawn', async () => {
    const porta = new PortaFalsa();
    porta.statusFalso = { rodando: false, porta: null, saida: 9, stderr: ['caiu'] };
    const conector: Conector = async (opcoes) => {
      opcoes.aoFechar({ codigo: 1006, motivo: 'caiu', limpo: false });
      throw new Error('caiu');
    };
    const { relogio, supervisor } = criar({ porta, conector });

    await supervisor.iniciar();
    expect(porta.iniciarChamadas).toBe(1);
    expect(supervisor.estado().fase).toBe('reconectando');

    await relogio.avancar(500);
    expect(porta.iniciarChamadas).toBe(2);
    expect(supervisor.estado().fase).toBe('falha');
    expect(supervisor.estado().diagnostico?.codigo).toBe('crash_loop');
    expect(supervisor.estado().diagnostico?.codigoSaida).toBe(9);

    await relogio.avancar(60_000);
    expect(porta.iniciarChamadas).toBe(2);
  });

  it('fechar a view manda bye e encerra o processo uma vez', async () => {
    const { porta, relogio, supervisor, transportes } = criar();
    await supervisor.iniciar();
    await supervisor.parar();
    await relogio.avancar(0);

    expect(porta.pararChamadas).toBe(1);
    expect(transportes[0]?.enviados).toContainEqual({ t: 'bye', reason: 'view_closed' });
    expect(supervisor.estado().fase).toBe('parada');
    expect(supervisor.estado().porta).toBeNull();
  });

  it('sem desktop falha com diagnóstico e não tenta spawn', async () => {
    const porta = new PortaFalsa();
    porta.desktop = false;
    const { supervisor } = criar({ porta });
    await supervisor.iniciar();

    expect(porta.iniciarChamadas).toBe(0);
    expect(supervisor.estado().fase).toBe('falha');
    expect(supervisor.estado().diagnostico?.codigo).toBe('sem_desktop');
  });

  it('publica o estado para a UI e entrega mensagens autenticadas', async () => {
    const { supervisor, transportes } = criar();
    const fases: string[] = [];
    const recebidas: Record<string, unknown>[] = [];
    const cancelarEstado = supervisor.aoMudar((estado) => fases.push(estado.fase));
    supervisor.aoMensagem((mensagem) => recebidas.push(mensagem));
    expect(fases).toEqual(['parada']);

    await supervisor.iniciar();
    expect(fases).toContain('iniciando');
    expect(fases).toContain('conectando');
    expect(fases.at(-1)).toBe('pronta');

    transportes[0]?.receber({ t: 'stats', previewScale: 1 });
    expect(recebidas).toEqual([{ t: 'stats', previewScale: 1 }]);
    expect(supervisor.estado().mensagens).toBe(1);
    cancelarEstado();
  });

  it('o registro devolve a mesma instância por view', () => {
    const a = supervisorDaView('teste-f18');
    const b = supervisorDaView('teste-f18');
    expect(a).toBe(b);
    esquecerSupervisor('teste-f18');
    expect(supervisorDaView('teste-f18')).not.toBe(a);
    esquecerSupervisor('teste-f18');
  });
});
