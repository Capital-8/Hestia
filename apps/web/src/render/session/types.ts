/**
 * Tipos da `RenderSession` (F1.12; `FLUXO §3.1/§3.2`).
 *
 * A sessão vive **fora** de `UiState`/`DialogKind`: nada aqui importa o store do editor. O store é
 * observável (poucas notificações por mudança de estado) e a câmera é atualizada em canal silencioso,
 * para que um frame de prévia nunca dispare `setState` no React (`FLUXO §3.1`, risco da F1.12).
 *
 * A câmera e o settings do fio usam os tipos de `@hestia/plugin-api` (o Rust é o oráculo); não há
 * segunda forma de câmera, de snapshot nem de settings neste diretório.
 */

import type {
  JobErrorCode,
  JobStats,
  OutputFile,
  OutputSpec,
  Phase,
  PreviewChannel,
  RenderCamera,
  RenderSettings,
  StillFormat,
  VideoOutputSpec,
  VideoPath,
} from '@hestia/plugin-api';

/** Estados da máquina (`FLUXO §3.2`). */
export type RenderSessionState = 'idle' | 'preparing' | 'preview' | 'rendering-still' | 'paused' | 'done' | 'error';

/** Motivo da pausa (`FLUXO §3.2/§3.8`). Só `hidden`/`inactive`/`gallery` retomam sozinhos. */
export type RenderPauseReason = 'user' | 'hidden' | 'inactive' | 'gallery';

/**
 * Modo de navegação (`UI §6.1/§6.2`). W28-C1: `livre` (Enscape) é o padrão; `orbit`/`fly` ficam
 * por compatibilidade (atalhos `1`/`2` e cascas antigas). W28-C2: `caminhada` (olhos a 1,60 m,
 * gravidade, degraus e paredes) alterna com o modo de voo pela barra de espaço.
 */
export type RenderNavMode = 'livre' | 'orbit' | 'fly' | 'caminhada';

/** Etapas nomeadas da preparação (`FLUXO §3.2`; `E2` — sem % inventado). */
export type RenderPrepareStep =
  | 'backend'
  | 'handshake'
  | 'cena'
  | 'settings'
  | 'materiais-shaders'
  | 'iluminacao'
  | 'primeiro-frame';

/** O que a sessão sabe do backend; o supervisor é dono do ciclo de vida. */
export interface RenderBackendInfo {
  estado: 'ausente' | 'iniciando' | 'pronta' | 'falha';
  protocolo: string | null;
  contrato: string | null;
  previa: PreviewChannel | null;
  /** `hello.render.features` anunciadas (`T-V1-050`); vazio antes do handshake. */
  features?: string[];
  /** Buffer real da prévia (`hello.render.shm.preview`; 1920×1080 na v1). */
  largura?: number;
  altura?: number;
  /** Web sem WebGPU fica `unsupported` (F1.17); `null` no desktop. */
  webgpu?: boolean | null;
  /** Nome do segmento criado pelo app (`DV-71`); `null` no fallback `ws`. */
  nomeShm?: string | null;
}

/** `hello` reduzido ao que a sessão precisa (`PROTOCOLO §2.1`). */
export interface RenderHelloResumo {
  protocolo: string;
  contrato: string | null;
  previa: PreviewChannel;
  /** Bloco aditivo `hello.render.features` (F1.13/F1.14). */
  features?: string[];
  largura?: number;
  altura?: number;
  webgpu?: boolean | null;
}

/** Falha com escopo de sessão ou de job (`FLUXO §3.7`). Nunca carrega pixel/caminho interno. */
export interface RenderFailure {
  scope: 'session' | 'job';
  code: string;
  message: string;
  retryable: boolean;
  detail?: Record<string, unknown>;
  jobId?: string;
}

/** Job de captura/vídeo vivo (`FLUXO §3.1`). `terminal` decide a corrida `done` × `cancel`. */
export interface RenderJob {
  jobId: string;
  kind: 'still' | 'video';
  sceneRevision: number;
  cameraRev: number;
  settingsRev: number;
  settingsHash: string;
  /** Pose congelada no pedido (`FLUXO §3.8`): navegação fica travada até o terminal. */
  camera: RenderCamera;
  output: OutputSpec;
  phase: Phase;
  /** 0..1, **monotônico** (`E4`/`T-V1-008`). */
  fraction: number;
  etaMs: number | null;
  samplesDone: number | null;
  doneUnits: number | null;
  totalUnits: number | null;
  /** W75: etapa da preparação (`pipelines | clouds | gi`); `null` nas amostras. */
  stage: string | null;
  /** G-video: quadro atual (base 1) e total de quadros quando `kind === 'video'`. */
  frame: number | null;
  totalFrames: number | null;
  /** G-video: pausa solicitada entre quadros. */
  paused: boolean;
  accepted: boolean;
  /** Cancelamento pedido; a UI mostra “Cancelando…” até o terminal (`FLUXO §3.5`). */
  cancelRequested: boolean;
  /** "Parar e salvar" pedido (W35a); o terminal esperado é `done`, não `cancelled`. */
  stopRequested: boolean;
  terminal: 'done' | 'cancelled' | 'error' | null;
  startedAt: number;
  deadlineMs: number;
  estimatedMs: number | null;
}

/** Especificação de rascunho para pedido de vídeo offline (`G-video`). */
export interface VideoDraftSpec {
  path: VideoPath;
  output: VideoOutputSpec;
  deadlineMs?: number;
}

/** Pins do pedido de vídeo offline. */
export interface VideoPins {
  sceneRevision: number;
  cameraRev: number;
  settingsRev: number;
  settingsHash: string;
  camera: RenderCamera;
  settings: RenderSettings;
  path: VideoPath;
  output: VideoOutputSpec;
  deterministic?: boolean;
  seed?: number;
  deadlineMs?: number;
}

/** Saída do último still bem-sucedido (`FLUXO §3.1/§6.7`). */
export interface StillResult {
  jobId: string;
  sceneRevision: number;
  settingsHash: string;
  seed: number;
  frameIndex: number;
  outputs: OutputFile[];
  thumbnail?: OutputFile;
  stats: JobStats;
  finishedAt: number;
}

/** Rascunho de captura (`FLUXO §3.1/§6.2`): a sessão não lê `Project.render` sozinha. */
export interface RenderCaptureDraft {
  width: number;
  height: number;
  formats: StillFormat[];
  /** 0 = auto (legado) ou inteiro de 1 a 65 536 (W35a). */
  samples: number;
  /** "Até eu parar": sem alvo; acumula até o usuário clicar em parar (W35a). */
  untilStopped?: boolean;
  alpha: boolean;
  /** Desktop; omitido no web (`SCHEMAS §2.3`). */
  dir?: string;
  basename?: string;
}

/** Pins do pedido de still (cena/câmera/settings/output). */
export interface StillPins {
  sceneRevision: number;
  cameraRev: number;
  settingsRev: number;
  settingsHash: string;
  camera: RenderCamera;
  settings: RenderSettings;
  output: OutputSpec;
  deterministic?: boolean;
  seed?: number;
  deadlineMs?: number;
}

/** Snapshot imutável entregue aos assinantes do store (barato de comparar; sem a cena inteira). */
export interface RenderSessionSnapshot {
  state: RenderSessionState;
  pauseReason: RenderPauseReason | null;
  navMode: RenderNavMode;
  projectId: string | null;
  sceneRevision: number | null;
  pendingDeltas: boolean;
  camera: RenderCamera;
  cameraRev: number;
  settingsRev: number;
  settingsHash: string | null;
  job: RenderJob | null;
  result: StillResult | null;
  error: RenderFailure | null;
  captureDraft: RenderCaptureDraft;
  etapa: RenderPrepareStep | null;
  backend: RenderBackendInfo;
  frames: number;
  firstFrameAt: number | null;
}

/** Erro com código estável para a UI; o store converte em `RenderFailure`. */
export class ErroSessaoRender extends Error {
  constructor(
    readonly codigo: string,
    mensagem: string,
    readonly retryable = true,
    readonly detail?: Record<string, unknown>,
  ) {
    super(mensagem);
    this.name = 'ErroSessaoRender';
  }
}

/** Converte erro arbitrário em falha de sessão (nunca vaza objeto de erro cru). */
export function falhaDe(erro: unknown, scope: 'session' | 'job' = 'session', jobId?: string): RenderFailure {
  if (erro instanceof ErroSessaoRender) {
    return {
      scope,
      code: erro.codigo,
      message: erro.message,
      retryable: erro.retryable,
      ...(erro.detail ? { detail: erro.detail } : {}),
      ...(jobId ? { jobId } : {}),
    };
  }
  const message = erro instanceof Error ? erro.message : String(erro);
  return { scope, code: 'internal', message, retryable: true, ...(jobId ? { jobId } : {}) };
}

/** Falha de job padronizada (`PROTOCOLO §3.13`). */
export function falhaDeJob(jobId: string, code: JobErrorCode, message: string, retryable: boolean): RenderFailure {
  return { scope: 'job', code: String(code), message, retryable, jobId };
}

/** Converte `error` fatal do protocolo em falha de sessão; `null` para erro não fatal/estranho. */
export function falhaFatalDeMensagem(mensagem: Record<string, unknown>): RenderFailure | null {
  const erro = mensagem.error;
  if (erro === null || typeof erro !== 'object') return null;
  const dados = erro as Record<string, unknown>;
  if (dados.fatal !== true) return null;
  return {
    scope: 'session',
    code: typeof dados.code === 'string' ? dados.code : 'internal',
    message: typeof dados.message === 'string' ? dados.message : 'o backend encerrou a sessão',
    retryable: true,
  };
}
