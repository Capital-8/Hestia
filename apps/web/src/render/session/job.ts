/**
 * Pedido de still e progresso (F1.12; `FLUXO §6`, `PROTOCOLO §3.6/§3.10/§3.11`).
 *
 * Duas garantias que a UI consome:
 * - o request é montado com os **pins** (cena/câmera/settings/output) e passa pela allowlist do fio
 *   (`projectRenderMessage` + `validateMessageShape`); `T-V1-010` fecha aqui: nenhum campo de pixel,
 *   nenhum `data:image/*`, nenhum campo desconhecido;
 * - o progresso é **monotônico** e notificado no máximo a 10 Hz (`E4`/`T-V1-008`), mesmo que o backend
 *   repita fase ou mande `fraction` para trás.
 */

import {
  RENDER_DEFAULT_SEED,
  RENDER_MAX_OUTPUT_PIXELS,
  RENDER_MAX_OUTPUT_SIDE,
  RENDER_MAX_STILL_SAMPLES,
  RENDER_MIN_OUTPUT_SIDE,
  projectRenderMessage,
  renderSettingsHash,
  validateJobDone,
  validateMessageShape,
  validJobId,
  type JobProgressMsg,
  type RenderValidationIssue,
  type StillRequest,
  type VideoRequest,
} from '@hestia/plugin-api';
import { ErroSessaoRender, type RenderCaptureDraft, type StillPins, type VideoPins } from './types.ts';

/** Mesmo teto de `PROTOCOLO §3.6`: job sem terminal vira `timeout`. */
export const JOB_DEADLINE_PADRAO_MS = 300_000;
export const JOB_DEADLINE_MAX_MS = 900_000;
/** Janela do aviso de progresso (`FLUXO §6.4`: ≤10 Hz). 100 ms = 10 Hz exatos. */
export const PROGRESSO_INTERVALO_MS = 100;

/** Campos que nunca podem viajar no fio (`PROTOCOLO §4.1`, `T-V1-010`). */
const CAMPOS_PROIBIDOS = new Set(['png', 'jpeg', 'jpg', 'image', 'frame', 'pixels', 'bitmap', 'screenshot']);

/** Pesos das fases (`FLUXO §6.4`); desconhecida usa a posição da última conhecida. */
const FASES: ReadonlyArray<{ nome: string; inicio: number; fim: number }> = [
  { nome: 'queued', inicio: 0, fim: 0 },
  { nome: 'preparing', inicio: 0, fim: 0.08 },
  { nome: 'building_bvh', inicio: 0.08, fim: 0.2 },
  { nome: 'rendering', inicio: 0.2, fim: 0.86 },
  { nome: 'denoising', inicio: 0.86, fim: 0.92 },
  { nome: 'encoding', inicio: 0.92, fim: 0.97 },
  { nome: 'writing', inicio: 0.97, fim: 1 },
  { nome: 'done', inicio: 1, fim: 1 },
];

function faseDe(nome: string): { indice: number; inicio: number; fim: number; nome: string } | null {
  const indice = FASES.findIndex((fase) => fase.nome === nome);
  if (indice < 0) return null;
  const fase = FASES[indice]!;
  return { indice, inicio: fase.inicio, fim: fase.fim, nome: fase.nome };
}

/** Progresso visível da sessão (sem campos crus do fio). */
export interface ProgressoVisivel {
  phase: string;
  fraction: number;
  etaMs: number | null;
  samplesDone: number | null;
  doneUnits: number | null;
  totalUnits: number | null;
  /** W75: etapa da preparação (`pipelines | clouds | gi`); `null` durante as amostras. */
  stage: string | null;
  /** G-video: quadro atual e total de quadros. */
  frame: number | null;
  totalFrames: number | null;
}

function calcularProgresso(msg: JobProgressMsg, anterior: ProgressoVisivel | null): ProgressoVisivel | null {
  const fase = faseDe(String(msg.phase));
  if (!fase && !anterior) return null;

  let fraction: number;
  if (typeof msg.fraction === 'number' && Number.isFinite(msg.fraction)) {
    fraction = Math.min(1, Math.max(0, msg.fraction));
  } else if (fase && typeof msg.done === 'number' && typeof msg.total === 'number' && msg.total > 0) {
    fraction = fase.inicio + (fase.fim - fase.inicio) * Math.min(1, msg.done / msg.total);
  } else if (fase) {
    fraction = fase.nome === 'done' ? 1 : fase.inicio;
  } else {
    fraction = anterior?.fraction ?? 0;
  }

  const indice = fase?.indice ?? FASES.findIndex((f) => f.nome === anterior?.phase);
  if (anterior) {
    const indiceAnterior = FASES.findIndex((f) => f.nome === anterior.phase);
    if (indice >= 0 && indiceAnterior >= 0 && indice < indiceAnterior) return null;
    fraction = Math.max(fraction, anterior.fraction);
  }

  return {
    phase: String(msg.phase),
    fraction,
    etaMs: typeof msg.etaMs === 'number' ? msg.etaMs : (anterior?.etaMs ?? null),
    samplesDone: typeof msg.samplesDone === 'number' ? msg.samplesDone : (anterior?.samplesDone ?? null),
    doneUnits: typeof msg.done === 'number' ? msg.done : (anterior?.doneUnits ?? null),
    totalUnits: typeof msg.total === 'number' ? msg.total : (anterior?.totalUnits ?? null),
    // W75: a etapa vem só enquanto o backend prepara; o 1º evento de amostra a limpa.
    stage: typeof msg.stage === 'string' && msg.stage.length > 0 ? msg.stage : null,
    frame: typeof msg.frame === 'number' ? msg.frame : (anterior?.frame ?? null),
    totalFrames: typeof msg.totalFrames === 'number' ? msg.totalFrames : (anterior?.totalFrames ?? null),
  };
}

/** Acumula progresso monotônico e decide se este aviso deve redesenhar a UI. */
export class RastreadorProgresso {
  private visivel: ProgressoVisivel | null = null;
  private ultimoAvisoEm = Number.NEGATIVE_INFINITY;

  constructor(private readonly intervaloMs = PROGRESSO_INTERVALO_MS) {}

  /** Atualiza; devolve `true` quando a UI pode ser notificada (≤10 Hz, sempre monotônico). */
  atualizar(msg: JobProgressMsg, agora: number): boolean {
    const proximo = calcularProgresso(msg, this.visivel);
    if (!proximo) return false;
    if (!this.visivel) {
      this.visivel = proximo;
      this.ultimoAvisoEm = agora;
      return true;
    }
    // W75: trocar de etapa (pipelines → nuvens → luz indireta) é mudança visível mesmo com a
    // mesma fração; as demais repetições/regressões continuam sem redesenhar.
    const mudouEtapa = proximo.stage !== this.visivel.stage;
    // Mesma fase com fração que não avançou é repetição/regressão: não redesenha.
    if (!mudouEtapa && proximo.phase === this.visivel.phase && proximo.fraction <= this.visivel.fraction) return false;
    if (proximo.fraction < this.visivel.fraction) return false;
    this.visivel = proximo;
    if (proximo.phase !== 'done' && !mudouEtapa && agora - this.ultimoAvisoEm < this.intervaloMs) return false;
    this.ultimoAvisoEm = agora;
    return true;
  }

  valor(): ProgressoVisivel | null {
    return this.visivel ? { ...this.visivel } : null;
  }
}

/** Nome padrão único por captura (`render-AAAAMMDD-HHMMSS`): o sidecar nunca sobrescreve (M6), então um nome fixo falharia na 2ª captura. */
export function basenamePadrao(agora: Date = new Date()): string {
  const d = (n: number, w = 2): string => String(n).padStart(w, '0');
  return `render-${d(agora.getFullYear(), 4)}${d(agora.getMonth() + 1)}${d(agora.getDate())}-${d(agora.getHours())}${d(agora.getMinutes())}${d(agora.getSeconds())}`;
}

/** `output` do pedido (`SCHEMAS §2.3`): `layers: []` e `layerFormat: 'exr'` são a combinação válida. */
export function montarOutputSpec(draft: RenderCaptureDraft, perfil: 'desktop' | 'web' = 'desktop'): StillPins['output'] {
  const { width, height, formats, samples, alpha } = draft;
  if (!Number.isInteger(width) || !Number.isInteger(height)) {
    throw new ErroSessaoRender('invalid_settings', 'resolução de saída precisa ser inteira', false);
  }
  if (!Number.isInteger(samples) || samples < 0 || samples > RENDER_MAX_STILL_SAMPLES) {
    throw new ErroSessaoRender('invalid_settings', `amostras fora de 0..${RENDER_MAX_STILL_SAMPLES}`, false);
  }
  if (width < RENDER_MIN_OUTPUT_SIDE || height < RENDER_MIN_OUTPUT_SIDE || width > RENDER_MAX_OUTPUT_SIDE || height > RENDER_MAX_OUTPUT_SIDE) {
    throw new ErroSessaoRender('invalid_settings', `resolução fora de ${RENDER_MIN_OUTPUT_SIDE}..${RENDER_MAX_OUTPUT_SIDE} px (sem ajuste automático)`, false);
  }
  if (width * height > RENDER_MAX_OUTPUT_PIXELS) {
    throw new ErroSessaoRender('invalid_settings', 'resolução acima de 64 MP', false);
  }
  if (formats.length === 0) throw new ErroSessaoRender('invalid_settings', 'escolha ao menos um formato', false);
  if (perfil === 'desktop' && (!draft.dir || draft.dir.length === 0)) {
    throw new ErroSessaoRender('bad_output', 'pasta de saída obrigatória no desktop', false);
  }
  if (perfil === 'web' && (width > 4096 || height > 4096 || width * height > 32_000_000)) {
    throw new ErroSessaoRender('unsupported', 'resolução acima do limite web (4096 px/32 MP)', false);
  }
  return {
    ...(draft.dir ? { dir: draft.dir } : {}),
    basename: draft.basename && draft.basename.length > 0 ? draft.basename : basenamePadrao(),
    width,
    height,
    formats: [...formats],
    samples,
    ...(draft.untilStopped ? { untilStopped: true } : {}),
    alpha,
    layers: [],
    layerFormat: 'exr',
    objectIdMap: false,
  };
}

/** Caminho do primeiro campo de pixel/`data:image` encontrado (exportado para o fixture T-V1-010). */
export function contemPixel(valor: unknown, caminho = 'request'): string | null {
  if (typeof valor === 'string') {
    return /^\s*data:image\//i.test(valor) ? `${caminho} contém data:image/*` : null;
  }
  if (Array.isArray(valor)) {
    for (let i = 0; i < valor.length; i += 1) {
      const achado = contemPixel(valor[i], `${caminho}[${i}]`);
      if (achado) return achado;
    }
    return null;
  }
  if (valor === null || typeof valor !== 'object') return null;
  for (const [chave, filho] of Object.entries(valor as Record<string, unknown>)) {
    if (CAMPOS_PROIBIDOS.has(chave.toLowerCase())) return `${caminho}.${chave} carrega pixel`;
    const achado = contemPixel(filho, `${caminho}.${chave}`);
    if (achado) return achado;
  }
  return null;
}

function lancarIssues(issues: RenderValidationIssue[]): never {
  const primeiro = issues[0]!;
  const codigo = primeiro.code === 'bad_request' ? 'invalid_settings' : String(primeiro.code);
  throw new ErroSessaoRender(codigo, primeiro.message, false, { field: primeiro.field, issues: issues.slice(0, 8) });
}

/**
 * Monta e confere o `render.still.request` (pins + envelope). Passar pelo `projectRenderMessage`
 * garante que campo desconhecido morre aqui, não no backend.
 */
export function montarPedidoStill(jobId: string, pins: StillPins, perfil: 'desktop' | 'web' = 'desktop'): StillRequest {
  if (!validJobId(jobId)) throw new ErroSessaoRender('bad_request', 'jobId inválido', false);
  const settingsHash = pins.settingsHash || renderSettingsHash(pins.settings);
  const deadlineMs = pins.deadlineMs ?? JOB_DEADLINE_PADRAO_MS;
  if (!Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > JOB_DEADLINE_MAX_MS) {
    throw new ErroSessaoRender('invalid_settings', 'deadlineMs fora de 1..900000', false);
  }
  const bruto: StillRequest = {
    t: 'render.still.request',
    jobId,
    sceneRevision: pins.sceneRevision,
    cameraRev: pins.cameraRev,
    camera: pins.camera,
    settingsRev: pins.settingsRev,
    settings: pins.settings,
    settingsHash,
    output: pins.output,
    deterministic: pins.deterministic ?? true,
    seed: pins.seed ?? RENDER_DEFAULT_SEED,
    deadlineMs,
  };
  const fio = projectRenderMessage(bruto);
  const pixel = contemPixel(fio);
  if (pixel) throw new ErroSessaoRender('image_payload_forbidden', `pedido de still recusado: ${pixel}`, false);
  const issues = validateMessageShape('render.still.request', fio, perfil, settingsHash);
  if (issues.length > 0) lancarIssues(issues);
  return fio as unknown as StillRequest;
}

/** Valida o terminal `done` antes de aceitar `outputs[]` (`T-V1-010`: só path/handle + hash + bytes). */
export function conferirDone(msg: Record<string, unknown>, settingsHash: string): RenderValidationIssue[] {
  return validateJobDone(msg, settingsHash);
}

/** Job id estável e legível, dentro de `[A-Za-z0-9._:-]{1,64}` (`PROTOCOLO §1.2`). */
export function novoJobId(agora: number, sequencia: number): string {
  const base = `still-${agora.toString(36)}-${sequencia.toString(36)}`;
  return base.length <= 64 ? base : base.slice(0, 64);
}

/** Limite de prazo de vídeo offline (até 2 h, espelhando `MAX_VIDEO_DEADLINE_MS` do Rust). */
export const VIDEO_DEADLINE_PADRAO_MS = 1_800_000;
export const VIDEO_DEADLINE_MAX_MS = 7_200_000;

/** Monta e confere `render.video.request` (pins + allowlist + zero pixel). */
export function montarPedidoVideo(jobId: string, pins: VideoPins, perfil: 'desktop' | 'web' = 'desktop'): VideoRequest {
  if (!validJobId(jobId)) throw new ErroSessaoRender('bad_request', 'jobId inválido', false);
  const settingsHash = pins.settingsHash || renderSettingsHash(pins.settings);
  const deadlineMs = pins.deadlineMs ?? VIDEO_DEADLINE_PADRAO_MS;
  if (!Number.isInteger(deadlineMs) || deadlineMs < 1 || deadlineMs > VIDEO_DEADLINE_MAX_MS) {
    throw new ErroSessaoRender('invalid_settings', 'deadlineMs do vídeo fora de 1..7200000', false);
  }
  const bruto: VideoRequest = {
    t: 'render.video.request',
    jobId,
    sceneRevision: pins.sceneRevision,
    cameraRev: pins.cameraRev,
    camera: pins.camera,
    settingsRev: pins.settingsRev,
    settings: pins.settings,
    settingsHash,
    path: pins.path,
    output: pins.output,
    deterministic: pins.deterministic ?? true,
    seed: pins.seed ?? RENDER_DEFAULT_SEED,
    deadlineMs,
  };
  const fio = projectRenderMessage(bruto);
  const pixel = contemPixel(fio);
  if (pixel) throw new ErroSessaoRender('image_payload_forbidden', `pedido de vídeo recusado: ${pixel}`, false);
  const issues = validateMessageShape('render.video.request', fio, perfil, settingsHash);
  if (issues.length > 0) lancarIssues(issues);
  return fio as unknown as VideoRequest;
}
