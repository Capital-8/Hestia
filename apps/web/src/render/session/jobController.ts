/**
 * Controle do job de still (F1.12): request, progresso, `done`/`error` e watchdog.
 *
 * Fica separado do store para manter cada arquivo pequeno (`docs/01 §9`). O controlador não conhece
 * a máquina de estados: avisa o store por callbacks (`aoFalhar`, `aoConcluir`, `aoCancelar`) e o
 * store decide `error`/`done`/`preview` com `machine.ts`. Nenhum pixel trafega aqui.
 */

import type { JobProgressMsg, RenderCamera } from '@hestia/plugin-api';
import type { RelogioSessao } from './boot.ts';
import { conferirDone, montarPedidoStill, montarPedidoVideo, RastreadorProgresso, JOB_DEADLINE_PADRAO_MS } from './job.ts';
import { falhaDe, falhaDeJob, type RenderFailure, type RenderJob, type StillPins, type StillResult, type VideoPins } from './types.ts';

/** Margem local sobre o `deadlineMs` pedido ao backend (o watchdog não preempta o backend). */
export const MARGEM_TIMEOUT_JOB_MS = 10_000;
/** W71: se o backend não confirmar o cancelamento, o front encerra o diálogo sozinho. */
export const CANCELAMENTO_SEGURO_MS = 8_000;
/** W71: idem para "Parar e salvar" — parar nunca pode deixar a faixa presa. */
export const PARAR_SALVAR_SEGURO_MS = 8_000;

export interface PinsDoJob extends Omit<StillPins, 'settingsHash'> {
  settingsHash: string;
}

export interface PinsDoVideo extends Omit<VideoPins, 'settingsHash'> {
  settingsHash: string;
}

export interface AcoesControladorJob {
  relogio: RelogioSessao;
  perfil: 'desktop' | 'web';
  /** Override do `deadlineMs` (default `PROTOCOLO §3.6`). */
  deadlineMs?: number;
  criarJobId?: (agora: number, sequencia: number) => string;
  enviar(mensagem: Record<string, unknown>): void;
  notificar(): void;
  aoFalhar(falha: RenderFailure): void;
  aoConcluir(resultado: StillResult): void;
  aoCancelar(): void;
}

function copiarCamera(camera: RenderCamera): RenderCamera {
  return { ...camera, position: { ...camera.position }, target: { ...camera.target }, up: { ...camera.up } };
}

export class ControladorStill {
  private job: RenderJob | null = null;
  private rastreador: RastreadorProgresso | null = null;
  private timer: unknown = null;
  private timerCancelamento: unknown = null;
  private timerParar: unknown = null;
  private sequencia = 0;
  /** Último job encerrado por `error cancelled`; um `done` seguinte é descartado com registro (R3). */
  private ultimoCancelado: string | null = null;

  constructor(private readonly acoes: AcoesControladorJob) {}

  jobAtual(): RenderJob | null {
    return this.job;
  }

  temJob(): boolean {
    return this.job !== null && this.job.terminal === null;
  }

  /** Monta o request com os pins e envia. Em falha local chama `aoFalhar` e devolve `null`. */
  iniciar(pins: PinsDoJob): string | null {
    const jobId = (this.acoes.criarJobId ?? ((agora, sequencia) => `still-${agora.toString(36)}-${sequencia.toString(36)}`))(
      this.acoes.relogio.agora(),
      (this.sequencia += 1),
    );
    try {
      const pedido = montarPedidoStill(jobId, pins, this.acoes.perfil);
      this.ultimoCancelado = null;
      this.job = {
        jobId,
        kind: 'still',
        sceneRevision: pins.sceneRevision,
        cameraRev: pins.cameraRev,
        settingsRev: pins.settingsRev,
        settingsHash: pins.settingsHash,
        camera: copiarCamera(pins.camera),
        output: pins.output,
        phase: 'queued',
        fraction: 0,
        etaMs: null,
        samplesDone: null,
        doneUnits: null,
        totalUnits: null,
        stage: null,
        frame: null,
        totalFrames: null,
        paused: false,
        accepted: false,
        cancelRequested: false,
        stopRequested: false,
        terminal: null,
        startedAt: this.acoes.relogio.agora(),
        deadlineMs: pins.deadlineMs ?? this.acoes.deadlineMs ?? JOB_DEADLINE_PADRAO_MS,
        estimatedMs: null,
      };
      this.rastreador = new RastreadorProgresso();
      this.agendarWatchdog();
      this.acoes.enviar(pedido as unknown as Record<string, unknown>);
      this.acoes.notificar();
      return jobId;
    } catch (erro) {
      this.job = null;
      this.rastreador = null;
      this.acoes.aoFalhar(falhaDe(erro, 'job', jobId));
      return null;
    }
  }

  /** Inicia pedido de vídeo offline (`render.video.request`, `G-video`). */
  iniciarVideo(pins: PinsDoVideo): string | null {
    const jobId = (this.acoes.criarJobId ?? ((agora, sequencia) => `video-${agora.toString(36)}-${sequencia.toString(36)}`))(
      this.acoes.relogio.agora(),
      (this.sequencia += 1),
    );
    try {
      const pedido = montarPedidoVideo(jobId, pins, this.acoes.perfil);
      this.ultimoCancelado = null;
      this.job = {
        jobId,
        kind: 'video',
        sceneRevision: pins.sceneRevision,
        cameraRev: pins.cameraRev,
        settingsRev: pins.settingsRev,
        settingsHash: pins.settingsHash,
        camera: copiarCamera(pins.camera),
        output: {
          ...(pins.output.dir ? { dir: pins.output.dir } : {}),
          basename: pins.output.basename,
          width: pins.output.width,
          height: pins.output.height,
          formats: ['png'],
          samples: pins.path.samplesPerFrame ?? 16,
          alpha: false,
          layers: [],
          layerFormat: 'exr',
          objectIdMap: false,
        },
        phase: 'queued',
        fraction: 0,
        etaMs: null,
        samplesDone: null,
        doneUnits: null,
        totalUnits: null,
        stage: null,
        frame: 0,
        totalFrames: Math.max(1, Math.round(pins.path.durationSeconds * pins.path.fps)),
        paused: false,
        accepted: false,
        cancelRequested: false,
        stopRequested: false,
        terminal: null,
        startedAt: this.acoes.relogio.agora(),
        deadlineMs: pins.deadlineMs ?? 1_800_000,
        estimatedMs: null,
      };
      this.rastreador = new RastreadorProgresso();
      this.agendarWatchdog();
      this.acoes.enviar(pedido as unknown as Record<string, unknown>);
      this.acoes.notificar();
      return jobId;
    } catch (erro) {
      this.job = null;
      this.rastreador = null;
      this.acoes.aoFalhar(falhaDe(erro, 'job', jobId));
      return null;
    }
  }

  /** Pausa ou retoma um job de vídeo em execução (`render.job.pause` / `render.job.resume`). */
  pausar(): void {
    const job = this.job;
    if (!job || job.terminal || job.paused || job.cancelRequested) return;
    job.paused = true;
    this.acoes.enviar({ t: 'render.job.pause', jobId: job.jobId });
    this.acoes.notificar();
  }

  retomar(): void {
    const job = this.job;
    if (!job || job.terminal || !job.paused || job.cancelRequested) return;
    job.paused = false;
    this.acoes.enviar({ t: 'render.job.resume', jobId: job.jobId });
    this.acoes.notificar();
  }

  /** Cancelamento idempotente; a UI só considera concluído no terminal (`FLUXO §3.5`). */
  cancelar(): void {
    const job = this.job;
    if (!job || job.terminal || job.cancelRequested) return;
    job.cancelRequested = true;
    this.acoes.enviar({ t: 'render.cancel', jobId: job.jobId });
    this.agendarCancelamentoSeguro(job.jobId);
    this.acoes.notificar();
  }

  /**
   * "Parar e salvar" (W35a): encerra a acumulação no próximo quadro e grava com a qualidade já
   * obtida. O terminal continua sendo `render.job.done`; repetir o clique é no-op.
   */
  pararESalvar(): void {
    const job = this.job;
    if (!job || job.terminal || job.stopRequested || job.cancelRequested) return;
    job.stopRequested = true;
    this.acoes.enviar({ t: 'render.job.stop', jobId: job.jobId });
    this.agendarPararSalvarSeguro(job.jobId);
    this.acoes.notificar();
  }

  /** Trata mensagens de job; devolve `true` quando a mensagem era do job. */
  aoMensagem(mensagem: Record<string, unknown>): boolean {
    switch (mensagem.t) {
      case 'render.job.accepted':
        if (!this.job || this.job.terminal || mensagem.jobId !== this.job.jobId) return true;
        this.job.accepted = true;
        if (typeof mensagem.estimatedMs === 'number') this.job.estimatedMs = mensagem.estimatedMs;
        this.acoes.notificar();
        return true;
      case 'render.job.progress':
        this.aoProgresso(mensagem as unknown as JobProgressMsg);
        return true;
      case 'render.job.done':
        this.aoDone(mensagem);
        return true;
      case 'render.job.error':
        this.aoErro(mensagem);
        return true;
      default:
        return false;
    }
  }

  /** Limpa sem terminal (fechar/dispensar); o cancelamento é enviado por quem chama. */
  limpar(): void {
    this.cancelarTimer();
    this.job = null;
    this.rastreador = null;
    this.ultimoCancelado = null;
  }

  private aoProgresso(mensagem: JobProgressMsg): void {
    const job = this.job;
    if (!job || job.terminal || mensagem.jobId !== job.jobId || !this.rastreador) return;
    if (!this.rastreador.atualizar(mensagem, this.acoes.relogio.agora())) return;
    const visivel = this.rastreador.valor();
    if (!visivel) return;
    job.phase = visivel.phase;
    job.fraction = visivel.fraction;
    job.etaMs = visivel.etaMs;
    job.samplesDone = visivel.samplesDone;
    job.doneUnits = visivel.doneUnits;
    job.totalUnits = visivel.totalUnits;
    job.stage = visivel.stage;
    job.frame = visivel.frame;
    job.totalFrames = visivel.totalFrames;
    this.acoes.notificar();
  }

  private aoDone(mensagem: Record<string, unknown>): void {
    const job = this.job;
    if (!job) {
      // R3: o protocolo manda um único terminal; um `done` que chega logo depois do `cancelled`
      // não pode ser aplicado (o job já saiu de foco), mas fica registrado em vez de sumir.
      if (this.ultimoCancelado !== null && mensagem.jobId === this.ultimoCancelado) {
        this.ultimoCancelado = null;
        console.debug(`[render] render.job.done ignorado após cancelamento: ${String(mensagem.jobId)}`);
      }
      return;
    }
    if (job.terminal || mensagem.jobId !== job.jobId) return;
    const issues = conferirDone(mensagem, job.settingsHash);
    if (issues.length > 0) {
      this.encerrarComErro('internal', `done inválido: ${issues[0]!.message}`, false);
      return;
    }
    this.cancelarTimer();
    job.terminal = 'done';
    job.phase = 'done';
    job.fraction = 1;
    const thumb =
      mensagem.thumbnail && typeof mensagem.thumbnail === 'object'
        ? (mensagem.thumbnail as StillResult['thumbnail'])
        : undefined;
    const resultado: StillResult = {
      jobId: job.jobId,
      sceneRevision: job.sceneRevision,
      settingsHash: job.settingsHash,
      seed: Number(mensagem.seed ?? 0),
      frameIndex: Number(mensagem.frameIndex ?? 0),
      outputs: Array.isArray(mensagem.outputs) ? (mensagem.outputs as StillResult['outputs']) : [],
      ...(thumb ? { thumbnail: thumb } : {}),
      stats: mensagem.stats as StillResult['stats'],
      finishedAt: this.acoes.relogio.agora(),
    };
    this.job = null;
    this.rastreador = null;
    this.acoes.aoConcluir(resultado);
  }

  private aoErro(mensagem: Record<string, unknown>): void {
    const job = this.job;
    const jobId = typeof mensagem.jobId === 'string' ? mensagem.jobId : job?.jobId;
    if (!job || !jobId || job.jobId !== jobId || job.terminal) return;
    const codigo = typeof mensagem.code === 'string' ? mensagem.code : 'internal';
    const texto = typeof mensagem.message === 'string' ? mensagem.message : 'o job falhou';
    if (codigo === 'cancelled') {
      this.cancelarTimer();
      job.terminal = 'cancelled';
      this.ultimoCancelado = job.jobId;
      this.job = null;
      this.rastreador = null;
      this.acoes.aoCancelar();
      return;
    }
    this.encerrarComErro(codigo, texto, mensagem.retryable === true);
  }

  private encerrarComErro(codigo: string, mensagem: string, retentavel: boolean): void {
    const job = this.job;
    if (!job) return;
    this.cancelarTimer();
    job.terminal = 'error';
    this.rastreador = null;
    this.acoes.aoFalhar(falhaDeJob(job.jobId, codigo, mensagem, retentavel));
  }

  private agendarWatchdog(): void {
    this.cancelarTimer();
    const job = this.job;
    if (!job) return;
    this.timer = this.acoes.relogio.setTimeout(() => {
      this.timer = null;
      if (!this.job || this.job.terminal) return;
      // Watchdog local não substitui o backend: pede o cancelamento e reporta `timeout`.
      this.acoes.enviar({ t: 'render.cancel', jobId: this.job.jobId });
      this.encerrarComErro('timeout', 'o job não terminou dentro do prazo', true);
    }, job.deadlineMs + MARGEM_TIMEOUT_JOB_MS);
  }

  /**
   * W71: o backend pode não responder ao `render.cancel` (GPU presa, sidecar morto). O diálogo
   * não pode ficar preso: sem terminal em N s, o front assume o terminal `cancelled` e volta à
   * prévia. Um `done` tardio é descartado com registro (`R3`).
   */
  private agendarCancelamentoSeguro(jobId: string): void {
    this.cancelarTimerCancelamento();
    this.timerCancelamento = this.acoes.relogio.setTimeout(() => {
      this.timerCancelamento = null;
      const job = this.job;
      if (!job || job.terminal || job.jobId !== jobId || !job.cancelRequested) return;
      this.cancelarTimer();
      job.terminal = 'cancelled';
      this.ultimoCancelado = job.jobId;
      this.job = null;
      this.rastreador = null;
      this.acoes.notificar();
      this.acoes.aoCancelar();
    }, CANCELAMENTO_SEGURO_MS);
  }

  /**
   * W71: "Parar e salvar" sem resposta também encerra a faixa. Pede o cancelamento ao backend e
   * encerra com `timeout` (a UI mostra a mensagem e volta à prévia); o arquivo não é prometido.
   */
  private agendarPararSalvarSeguro(jobId: string): void {
    this.cancelarTimerParar();
    this.timerParar = this.acoes.relogio.setTimeout(() => {
      this.timerParar = null;
      const job = this.job;
      if (!job || job.terminal || job.jobId !== jobId || !job.stopRequested) return;
      this.acoes.enviar({ t: 'render.cancel', jobId: job.jobId });
      this.encerrarComErro('timeout', 'o renderizador não respondeu a parar e salvar', true);
    }, PARAR_SALVAR_SEGURO_MS);
  }

  private cancelarTimer(): void {
    if (this.timer !== null) {
      this.acoes.relogio.clearTimeout(this.timer);
      this.timer = null;
    }
    this.cancelarTimerCancelamento();
    this.cancelarTimerParar();
  }

  private cancelarTimerCancelamento(): void {
    if (this.timerCancelamento !== null) {
      this.acoes.relogio.clearTimeout(this.timerCancelamento);
      this.timerCancelamento = null;
    }
  }

  private cancelarTimerParar(): void {
    if (this.timerParar !== null) {
      this.acoes.relogio.clearTimeout(this.timerParar);
      this.timerParar = null;
    }
  }
}
