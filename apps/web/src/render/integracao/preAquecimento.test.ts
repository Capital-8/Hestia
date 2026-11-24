/**
 * Pré-aquecimento do sidecar (W10): só no desktop, sem duplicar spawn, falha silenciosa e encerramento por ociosidade.
 * Usa o `SupervisorRender` real com porta/conector dublês e relógio manual (nenhum processo é criado).
 */

import { describe, expect, it } from 'vitest';
import type { Assinador, Fechamento, Transporte } from './../transport.ts';
import {
  SupervisorRender,
  type PortaRender,
  type ProntoSidecar,
  type Relogio,
  type StatusSidecar,
} from './../supervisor.ts';
import { ATRASO_PREAQUECIMENTO_MS, OCIOSIDADE_SIDECAR_MS, PreAquecimento } from './preAquecimento.ts';

async function assentar(): Promise<void> {
  for (let i = 0; i < 24; i += 1) await Promise.resolve();
}

/** Relógio manual (mesma forma do teste do supervisor): `avancar` roda os timers por vencimento, inclusive os novos. */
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
}

class PortaFalsa implements PortaRender {
  desktop = true;
  lancarNoInicio = false;
  pronto: ProntoSidecar = { pid: 4242, porta: 50123, protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'none' };
  statusFalso: StatusSidecar = { rodando: false, porta: null, saida: 1, stderr: ['falha simulada'] };
  iniciarChamadas = 0;
  pararChamadas = 0;
  assinar: Assinador = async () => 'prova';

  emDesktop(): boolean {
    return this.desktop;
  }

  async iniciar(): Promise<ProntoSidecar> {
    this.iniciarChamadas += 1;
    if (this.lancarNoInicio) throw new Error('spawn simulado falhou');
    return this.pronto;
  }

  async parar(): Promise<void> {
    this.pararChamadas += 1;
  }

  async status(): Promise<StatusSidecar> {
    return this.statusFalso;
  }

  async pastaSaidaPadrao(): Promise<string | null> {
    return null;
  }

  async quadroPrevia(): Promise<Uint8Array | null> {
    return null;
  }
}

function criar() {
  const porta = new PortaFalsa();
  const relogio = new RelogioFalso();
  const transportes: TransporteFalso[] = [];
  const supervisor = new SupervisorRender({
    porta,
    relogio,
    viewId: 'teste-pre-aquecimento',
    conector: async () => {
      const transporte = new TransporteFalso();
      transportes.push(transporte);
      return transporte;
    },
  });
  const diags: string[] = [];
  const pre = new PreAquecimento({
    supervisor,
    emDesktop: () => porta.emDesktop(),
    relogio,
    diag: (linha) => diags.push(linha),
  });
  return { porta, relogio, supervisor, transportes, pre, diags };
}

describe('pré-aquecimento do sidecar', () => {
  it('só age no desktop: no navegador não agenda nem sobe processo', async () => {
    const { porta, relogio, pre, supervisor } = criar();
    porta.desktop = false;

    pre.agendar();
    await relogio.avancar(ATRASO_PREAQUECIMENTO_MS + 5_000);

    expect(pre.estado()).toBe('parado');
    expect(porta.iniciarChamadas).toBe(0);
    expect(supervisor.estado().fase).toBe('parada');
  });

  it('no desktop sobe e autentica uma única vez, mesmo com agenda repetida', async () => {
    const { porta, relogio, pre, supervisor } = criar();

    pre.agendar();
    pre.agendar();
    await relogio.avancar(ATRASO_PREAQUECIMENTO_MS);

    expect(porta.iniciarChamadas).toBe(1);
    expect(supervisor.estado().fase).toBe('pronta');
    expect(pre.estado()).toBe('pronto');

    // Depois de pronto, uma nova agenda (App/aba) não pode subir outro processo nem outro timer.
    pre.agendar();
    await relogio.avancar(ATRASO_PREAQUECIMENTO_MS);
    expect(porta.iniciarChamadas).toBe(1);
  });

  it('falha silenciosa: descarta a referência e a abertura seguinte usa o caminho normal', async () => {
    const { porta, relogio, pre, supervisor } = criar();
    porta.lancarNoInicio = true;

    pre.agendar();
    await relogio.avancar(ATRASO_PREAQUECIMENTO_MS);
    await relogio.avancar(60_000);

    expect(pre.estado()).toBe('falha');
    expect(pre.segurandoSidecar()).toBe(false);
    // Um spawn só; o backoff de crash não volta a subir o processo com a referência solta.
    expect(porta.iniciarChamadas).toBe(1);
    expect(porta.pararChamadas).toBeGreaterThanOrEqual(1);
    expect(supervisor.estado().fase).toBe('parada');
  });

  it('ao fechar a aba não manda bye: o sidecar fica vivo até a ociosidade vencer', async () => {
    const { porta, relogio, pre, supervisor, transportes } = criar();

    // A view abre (referência 1) antes do pré-aquecimento, como numa abertura sem espera.
    await supervisor.iniciar();
    pre.aoAbrirView();
    pre.aoFecharView();
    // A view fecha de verdade logo depois: só a referência adotada segura o processo.
    await supervisor.parar();
    await relogio.avancar(0);

    expect(porta.iniciarChamadas).toBe(1);
    expect(supervisor.estado().fase).toBe('pronta');
    expect(porta.pararChamadas).toBe(0);
    expect(transportes[0]?.enviados.filter((m) => m.t === 'bye')).toEqual([]);

    await relogio.avancar(OCIOSIDADE_SIDECAR_MS);

    expect(pre.segurandoSidecar()).toBe(false);
    expect(pre.estado()).toBe('parado');
    expect(porta.pararChamadas).toBe(1);
    expect(supervisor.estado().fase).toBe('parada');
  });

  it('aba aberta cancela o encerramento por ociosidade e ele é reprogramado ao sair', async () => {
    const { porta, relogio, pre } = criar();

    pre.agendar();
    await relogio.avancar(ATRASO_PREAQUECIMENTO_MS);
    expect(pre.estado()).toBe('pronto');

    pre.aoAbrirView();
    await relogio.avancar(OCIOSIDADE_SIDECAR_MS + 1_000);
    expect(porta.pararChamadas).toBe(0);

    pre.aoFecharView();
    await relogio.avancar(OCIOSIDADE_SIDECAR_MS - 1);
    expect(porta.pararChamadas).toBe(0);
    await relogio.avancar(1);
    expect(porta.pararChamadas).toBe(1);
  });

  it('encerrar no fechamento do app solta a referência na hora e cancela a agenda pendente', async () => {
    const { porta, relogio, pre } = criar();

    // Agenda ainda pendente: encerrar antes do atraso não pode subir processo depois.
    pre.agendar();
    pre.encerrar();
    await relogio.avancar(ATRASO_PREAQUECIMENTO_MS + 5_000);
    expect(porta.iniciarChamadas).toBe(0);

    // Já aquecido: encerrar solta a referência e o supervisor desliga.
    pre.agendar();
    await relogio.avancar(ATRASO_PREAQUECIMENTO_MS);
    expect(porta.iniciarChamadas).toBe(1);

    pre.encerrar();
    await relogio.avancar(0);

    expect(pre.estado()).toBe('parado');
    expect(pre.segurandoSidecar()).toBe(false);
    expect(porta.pararChamadas).toBe(1);
  });
});
