/**
 * Agendador do HUD (F1.14; `UI §5.1`).
 *
 * O caminho de apresentação não pode re-renderizar o React a cada quadro. O medidor de fps é
 * atualizado por frame (barato); este agendador lê o valor a cada 100 ms e só então entrega ao
 * consumidor, que faz no máximo **10 atualizações por segundo** no HUD.
 *
 * O timer e o relógio são injetáveis para o teste unitário rodar sem DOM e sem espera real.
 * `tick()` é público de propósito: o teste prova o limite de 10 Hz sem depender de `setTimeout`.
 */

/** Intervalo máximo de atualização do HUD: 100 ms = 10 Hz. */
export const INTERVALO_HUD_MS = 100;
/** Só vale a pena re-renderizar quando o inteiro exibido muda. */
export const DIFERENCA_FPS = 0.5;

export interface AgendadorHudRelogio {
  agendar(fn: () => void, ms: number): number;
  cancelar(id: number): void;
}

function agendadorPadrao(): AgendadorHudRelogio {
  const tempos = globalThis as {
    setTimeout?: (fn: () => void, ms: number) => number;
    clearTimeout?: (id: number) => void;
  };
  if (typeof tempos.setTimeout !== 'function' || typeof tempos.clearTimeout !== 'function') {
    throw new Error('sem setTimeout: o HUD precisa de um agendador injetado');
  }
  return {
    agendar: (fn, ms) => tempos.setTimeout!(fn, ms),
    cancelar: (id) => tempos.clearTimeout!(id),
  };
}

export interface OpcoesAgendadorHud {
  /** Lê o fps medido agora (normalmente `MedidorFps.fps`). */
  lerFps(): number;
  /** Entrega o valor já limitado a 10 Hz; o consumidor decide como pintar. */
  aoAtualizar(fps: number): void;
  intervaloMs?: number;
  agendar?: (fn: () => void, ms: number) => number;
  cancelar?: (id: number) => void;
}

export class AgendadorHud {
  private readonly intervaloMs: number;
  private readonly agenda: AgendadorHudRelogio;
  private timer: number | null = null;
  private ativo = false;
  private ultimo: number | null = null;

  constructor(private readonly opcoes: OpcoesAgendadorHud) {
    this.intervaloMs = opcoes.intervaloMs ?? INTERVALO_HUD_MS;
    this.agenda =
      opcoes.agendar && opcoes.cancelar
        ? { agendar: opcoes.agendar, cancelar: opcoes.cancelar }
        : agendadorPadrao();
  }

  /** Começa a amostragem periódica; idempotente. */
  iniciar(): void {
    if (this.ativo) return;
    this.ativo = true;
    this.agendarProximo();
  }

  /** Para a amostragem (pausa/visibilidade/desmontagem). */
  parar(): void {
    this.ativo = false;
    if (this.timer !== null) {
      this.agenda.cancelar(this.timer);
      this.timer = null;
    }
  }

  /** Um passo: entrega o fps se mudou o suficiente e agenda o próximo. */
  tick(): void {
    this.timer = null;
    if (!this.ativo) return;
    let fps = 0;
    try {
      fps = this.opcoes.lerFps();
    } catch {
      fps = 0;
    }
    if (!Number.isFinite(fps) || fps < 0) fps = 0;
    if (this.ultimo === null || Math.abs(fps - this.ultimo) >= DIFERENCA_FPS) {
      this.ultimo = fps;
      this.opcoes.aoAtualizar(fps);
    }
    this.agendarProximo();
  }

  /** Força a próxima leitura mesmo com valor repetido (ex.: ao retomar). */
  sujar(): void {
    this.ultimo = null;
  }

  private agendarProximo(): void {
    if (!this.ativo) return;
    this.timer = this.agenda.agendar(() => this.tick(), this.intervaloMs);
  }
}
