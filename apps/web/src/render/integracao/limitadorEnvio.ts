/**
 * W72 — limitador de envio da prévia do painel Render (~10 Hz).
 *
 * O painel manda a prévia do deslizador a cada evento de ponteiro (~60–120 Hz). Cada envio custa
 * projeção do settings + hash + IPC + validação no sidecar; o dono relatou o app travando ao mexer
 * nos controles. Este limitador fica na **borda da sessão** (um só lugar para deslizador, arrasto
 * no número, estudo solar e gesto de céu):
 *
 * - o primeiro valor de um gesto sai na hora (resposta imediata);
 * - os seguintes são coalescidos: no máximo um envio a cada `intervaloMs`, com o **último** valor;
 * - `finalizar()` envia o valor pendente na hora (soltar do deslizador);
 * - `descartar()` joga o pendente fora **sem** enviar (o commit do gesto manda o valor final pelo
 *   caminho normal; um envio atrasado não pode sobrescrever o commit).
 *
 * Puro e determinístico: relógio e agendador são injetáveis e o teste usa timers falsos. Nada aqui
 * escreve no projeto nem cria passo de desfazer.
 */

/** Janela de envio da prévia: ~10 Hz durante o arraste. */
// spec: ficha W72 §2 — `~10 Hz durante o arraste, valor final ao soltar`.
export const INTERVALO_PREVIA_MS = 100;

/** Relógio mínimo usado pelo limitador (injetável no teste). */
export interface RelogioDeEnvio {
  /** Milissegundos monotônicos (default `Date.now`). */
  agora(): number;
  agendar(fn: () => void, ms: number): unknown;
  cancelar(id: unknown): void;
}

export const relogioDeEnvioPadrao: RelogioDeEnvio = {
  agora: () => Date.now(),
  agendar: (fn, ms) => setTimeout(fn, ms),
  cancelar: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
};

export class LimitadorDeEnvio<T> {
  private pendente: T | null = null;
  private timer: unknown = null;
  private ultimoEnvioMs: number | null = null;
  private enviados = 0;
  private coalescidos = 0;

  constructor(
    private readonly enviar: (valor: T) => void,
    private readonly relogio: RelogioDeEnvio = relogioDeEnvioPadrao,
    private readonly intervaloMs = INTERVALO_PREVIA_MS,
  ) {}

  /** Pede o envio de `valor`; envia agora ou coalesce até a janela vencer. */
  empurrar(valor: T): void {
    this.pendente = valor;
    const agora = this.relogio.agora();
    const desde = this.ultimoEnvioMs === null ? Number.POSITIVE_INFINITY : agora - this.ultimoEnvioMs;
    if (desde >= this.intervaloMs) {
      this.enviarPendente(agora);
      return;
    }
    this.coalescidos += 1;
    if (this.timer === null) {
      this.timer = this.relogio.agendar(() => {
        this.timer = null;
        if (this.pendente !== null) this.enviarPendente(this.relogio.agora());
      }, this.intervaloMs - desde);
    }
  }

  /** Soltou o controle: envia o pendente na hora e zera a janela. */
  finalizar(): void {
    this.cancelarTimer();
    if (this.pendente !== null) this.enviarPendente(this.relogio.agora());
  }

  /** Commit no projeto: o valor pendente é descartado (o commit manda o valor final). */
  descartar(): void {
    this.cancelarTimer();
    this.pendente = null;
    this.ultimoEnvioMs = null;
  }

  /** Só diagnóstico/teste: quantos envios saíram e quantos valores foram coalescidos. */
  contadores(): { enviados: number; coalescidos: number } {
    return { enviados: this.enviados, coalescidos: this.coalescidos };
  }

  private enviarPendente(agora: number): void {
    const valor = this.pendente;
    this.pendente = null;
    this.ultimoEnvioMs = agora;
    this.enviados += 1;
    if (valor !== null) this.enviar(valor);
  }

  private cancelarTimer(): void {
    if (this.timer === null) return;
    this.relogio.cancelar(this.timer);
    this.timer = null;
  }
}
