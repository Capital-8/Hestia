/**
 * Roteiro de 20 s, **por eventos no canvas** (o mesmo caminho do mouse e do teclado): orbita em
 * torno do que está enquadrado e depois anda para a frente e volta. O projeto fica na vista o tempo
 * todo (câmera olhando para o vazio daria um número otimista). No fim devolve a câmera ao início.
 */
import type { SceneCamera } from '@hestia/plugin-api';
import { ORBITAR } from '../camera/navegacao.ts';

export const FASE_MS = 10_000;
export const PASSO_MS = 16;
/** Depois do último comando, tempo para os quadros em voo chegarem. */
export const ESCOAMENTO_MS = 1_000;
/** O arrasto solta antes do fim da fase para a inércia acabar antes de a pose ser reposta. */
export const ASSENTAR_MS = 500;
/** Dois vaivéns completos: o arrasto termina no pixel onde começou. */
const CICLO_MS = (FASE_MS - ASSENTAR_MS) / 2;
const TECLAS_DO_PERCURSO = ['w', 's', 'w', 's'] as const;

export interface AlvoRoteiro {
  focar(): void;
  /** Retângulo do canvas na janela (CSS px). */
  retangulo(): { left: number; top: number; width: number; height: number };
  ponteiro(tipo: 'pointerdown' | 'pointermove' | 'pointerup', x: number, y: number): void;
  tecla(tipo: 'keydown' | 'keyup', tecla: string): void;
}

export interface OpcoesRoteiro {
  alvo: AlvoRoteiro;
  agora(): number;
  agendar(fn: () => void, ms: number): unknown;
  cancelar(id: unknown): void;
  camera(): SceneCamera;
  definirCamera(camera: SceneCamera): void;
  /** `inicio` = relógio do primeiro comando; `completo` = `false` se foi interrompido. */
  aoTerminar(completo: boolean, inicio: number): void;
}

export class Roteiro {
  private timer: unknown = null;
  private inicio = 0;
  private partida: SceneCamera | null = null;
  private arrastando = false;
  private andando = false;
  private tecla: string | null = null;
  private x = 0;
  private y = 0;

  constructor(private readonly op: OpcoesRoteiro) {}

  rodando(): boolean {
    return this.partida !== null;
  }

  iniciar(): void {
    if (this.rodando()) return;
    this.partida = this.op.camera();
    this.andando = false;
    this.op.alvo.focar();
    this.inicio = this.op.agora();
    this.passo();
  }

  /** Interação da pessoa: solta o que o roteiro segura e **não** mexe mais na câmera. */
  interromper(): void {
    if (!this.rodando()) return;
    this.encerrar(false);
  }

  private readonly passo = (): void => {
    const t = this.op.agora() - this.inicio;
    if (t < FASE_MS - ASSENTAR_MS) this.girar(t);
    else if (t < FASE_MS) this.soltarPonteiro();
    else if (t < 2 * FASE_MS) this.andar(t - FASE_MS);
    else {
      this.soltar();
      if (t >= 2 * FASE_MS + ESCOAMENTO_MS) {
        const partida = this.partida!;
        this.encerrar(true);
        this.op.definirCamera(partida);
        return;
      }
    }
    this.timer = this.op.agendar(this.passo, PASSO_MS);
  };

  private girar(t: number): void {
    const r = this.op.alvo.retangulo();
    const cx = r.left + r.width / 2;
    this.y = r.top + r.height / 2;
    if (!this.arrastando) {
      this.arrastando = true;
      this.x = cx;
      this.op.alvo.ponteiro('pointerdown', this.x, this.y);
    }
    // Vai e volta: o percurso é função só do tempo e termina onde começou.
    this.x = cx + r.width * 0.2 * Math.sin((2 * Math.PI * t) / CICLO_MS);
    this.op.alvo.ponteiro('pointermove', this.x, this.y);
  }

  private andar(t: number): void {
    this.soltarPonteiro();
    // Anda a partir da mesma pose em toda execução: o que sobrou do giro é desfeito.
    if (!this.andando) {
      this.andando = true;
      this.op.definirCamera(this.partida!);
    }
    const tecla = TECLAS_DO_PERCURSO[Math.min(3, Math.floor(t / (FASE_MS / 4)))]!;
    if (tecla === this.tecla) return;
    this.soltarTecla();
    this.tecla = tecla;
    this.op.alvo.tecla('keydown', tecla);
  }

  private soltarPonteiro(): void {
    if (!this.arrastando) return;
    this.arrastando = false;
    this.op.alvo.ponteiro('pointerup', this.x, this.y);
  }

  private soltarTecla(): void {
    if (this.tecla === null) return;
    const tecla = this.tecla;
    this.tecla = null;
    this.op.alvo.tecla('keyup', tecla);
  }

  private soltar(): void {
    this.soltarPonteiro();
    this.soltarTecla();
  }

  private encerrar(completo: boolean): void {
    if (this.timer !== null) this.op.cancelar(this.timer);
    this.timer = null;
    this.partida = null;
    this.soltar();
    this.op.aoTerminar(completo, this.inicio);
  }
}

/** Alvo real: eventos do DOM no canvas. `pointerId` -1 dispensa a captura de ponteiro. */
export function alvoNoCanvas(canvas: HTMLCanvasElement): AlvoRoteiro {
  return {
    focar: () => canvas.focus(),
    retangulo: () => canvas.getBoundingClientRect(),
    ponteiro: (tipo, x, y) => {
      canvas.dispatchEvent(
        new PointerEvent(tipo, {
          bubbles: true,
          cancelable: true,
          pointerId: -1,
          button: ORBITAR.botao,
          buttons: tipo === 'pointerup' ? 0 : 2,
          clientX: x,
          clientY: y,
        }),
      );
    },
    tecla: (tipo, key) => {
      canvas.dispatchEvent(new KeyboardEvent(tipo, { bubbles: true, cancelable: true, key }));
    },
  };
}
