/**
 * Pontos de escuta da medição no caminho normal da prévia. Desligada, `sonda.atual` é `null` e cada
 * ponto custa uma comparação. Todo chamador se protege com `MEDICAO_ATIVA`.
 */
import type { TemposMotor } from './fio.ts';

export interface EventoMedido {
  type: string;
  timeStamp?: number;
  isTrusted?: boolean;
  buttons?: number;
  repeat?: boolean;
  key?: string;
}

export interface QuadroMedido {
  width: number;
  height: number;
  cameraRev?: number;
  motor?: TemposMotor;
}

export interface Sonda {
  /** Evento de ponteiro/tecla/roda no canvas, antes de a navegação tratá-lo. */
  entrada(evento: EventoMedido): void;
  /** A navegação entregou uma pose nova à sessão. */
  mudouCamera(): void;
  /** A pose foi ao motor com esta revisão. */
  enviada(cameraRev: number): void;
  /** Instante (ms) em que o quadro chegou à interface. */
  chegou(): number;
  /** O quadro foi desenhado no canvas. */
  desenhado(quadro: QuadroMedido, chegada: number): void;
}

export const sonda: { atual: Sonda | null } = { atual: null };
