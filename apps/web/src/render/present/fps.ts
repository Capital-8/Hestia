/**
 * Medidor de fps da prévia (F1.14; `UI §5.1`).
 *
 * O fps do HUD é **medido**, não estimado: cada quadro realmente desenhado no canvas registra
 * um instante e o valor exibido é a média móvel da janela de 1 s. Nada aqui conhece React, DOM
 * ou o canal — o agendador (`hud.ts`) lê `fps()` a ≤10 Hz.
 *
 * A janela é deslizante e descarta marcas antigas; sem quadros por mais de 1 s o valor cai para
 * zero (o HUD não continua mostrando um fps que não existe).
 */

/** Janela da média móvel do HUD (`UI §5.1`). */
export const JANELA_FPS_MS = 1_000;

export interface RelogioApresentacao {
  agora(): number;
}

export const relogioApresentacaoPadrao: RelogioApresentacao = {
  agora: () => (typeof performance !== 'undefined' && typeof performance.now === 'function' ? performance.now() : Date.now()),
};

/** Média móvel de 1 s sobre os quadros desenhados. */
export class MedidorFps {
  private marcas: number[] = [];

  constructor(private readonly janelaMs: number = JANELA_FPS_MS) {}

  /** Registra um quadro desenhado. Instante inválido é ignorado (não vira `NaN` no HUD). */
  registrar(agoraMs: number): void {
    if (!Number.isFinite(agoraMs)) return;
    this.marcas.push(agoraMs);
    this.podar(agoraMs);
  }

  /** fps atual; `0` enquanto não há dois quadros na janela. */
  fps(agoraMs: number): number {
    if (!Number.isFinite(agoraMs)) return 0;
    this.podar(agoraMs);
    if (this.marcas.length < 2) return 0;
    const primeiro = this.marcas[0]!;
    const ultimo = this.marcas[this.marcas.length - 1]!;
    const intervalo = ultimo - primeiro;
    if (intervalo <= 0) return 0;
    return ((this.marcas.length - 1) * 1_000) / intervalo;
  }

  /** Quantos quadros estão na janela (diagnóstico/teste). */
  amostras(): number {
    return this.marcas.length;
  }

  limpar(): void {
    this.marcas = [];
  }

  private podar(agoraMs: number): void {
    const limite = agoraMs - this.janelaMs;
    let corte = 0;
    while (corte < this.marcas.length && this.marcas[corte]! < limite) corte += 1;
    if (corte > 0) this.marcas = this.marcas.slice(corte);
  }
}
