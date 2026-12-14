/**
 * Validação e decodificação endurecida do perfil 1.2 (`PROTOCOLO §1/§3/§7`).
 *
 * Separado de `renderProtocol.ts` apenas pelo limite de linhas do lint; a porta pública é
 * `index.ts` (que exporta os módulos). A ordem do `decodeRenderFrame` segue o Rust:
 * tamanho em **bytes** → JSON → profundidade → tipo → limite de controle (reaplicado com o tipo
 * desserializado, R1) → pixels → forma.
 */

import {
  FATAL_RENDER_ERRORS,
  RENDER_MAX_CONTROL_FRAME,
  RENDER_MAX_SCENE_FRAME,
  RENDER_REQUIRED_CAPABILITY,
  type HelloRender,
  type JobAcceptedMsg,
  type JobDoneMsg,
  type JobErrorMsg,
  type JobProgressMsg,
  type PanoramaRequest,
  type RenderCameraUpdateMsg,
  type RenderCancelMsg,
  type RenderErrorCode,
  type RenderJobStopMsg,
  type RenderJobPauseMsg,
  type RenderJobResumeMsg,
  type RenderPreviewPauseMsg,
  type RenderPreviewResumeMsg,
  type RenderHelloMsg,
  type RenderMaterialPreviewMsg,
  type RenderMaterialPreviewResultMsg,
  type RenderHighlightSetMsg,
  type RenderPerfSetMsg,
  type RenderPickMsg,
  type RenderPickResultMsg,
  type RenderSettingsSetMsg,
  type RenderStateMsg,
  type RenderStatsMsg,
  type RenderWelcomeMsg,
  type SceneDeltaMsg,
  type SceneMaterialsUpdateMsg,
  type StillRequest,
  type VideoRequest,
  type ViewportRectMsg,
} from './renderProtocol.ts';
import { isKnownRenderMessageType, validateMessageShape } from './renderProtocolMessages.ts';
import { projectRenderMessage, scanTopLevelType, utf8ByteLength } from './renderProtocolShape.ts';
import { validateRenderSettings, type RenderValidationIssue } from './renderProtocolValidators.ts';

export type RenderDecodeResult =
  | { ok: true; message: RenderMessage }
  | { ok: false; code: RenderErrorCode; message: string; fatal: boolean; seq?: number; id?: string };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;

// ─────────────────────────────────────────────────────────────────────────────
// Decodificação endurecida (`PROTOCOLO §1/§9.1`) e re-serialização
// ─────────────────────────────────────────────────────────────────────────────

export type RenderMessage =
  | RenderHelloMsg | RenderWelcomeMsg | RenderCameraUpdateMsg | RenderSettingsSetMsg | RenderPerfSetMsg | RenderHighlightSetMsg
  | SceneMaterialsUpdateMsg | RenderPickMsg | RenderPickResultMsg
  | RenderMaterialPreviewMsg | RenderMaterialPreviewResultMsg
  | StillRequest | PanoramaRequest | VideoRequest | RenderCancelMsg | RenderJobStopMsg
  | RenderJobPauseMsg | RenderJobResumeMsg | RenderPreviewPauseMsg | RenderPreviewResumeMsg
  | ViewportRectMsg | SceneDeltaMsg | RenderStateMsg | RenderStatsMsg
  | JobAcceptedMsg | JobProgressMsg | JobDoneMsg | JobErrorMsg;

/** Tipos aceitos: o mesmo conjunto de `MessageKind` no Rust (panorama é F5). */
export const RENDER_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  'hello', 'welcome', 'scene.snapshot', 'scene.delta', 'scene.resync', 'scene.materials.update', 'camera.update',
  'render.settings.set', 'render.perf.set', 'render.highlight.set', 'render.still.request', 'render.video.request',
  'render.cancel', 'render.job.stop', 'render.job.pause', 'render.job.resume',
  'render.preview.pause', 'render.preview.resume',
  'render.pick', 'render.pick.result', 'render.materialPreview', 'render.materialPreview.result',
  'viewport.rect', 'render.state', 'render.stats',
  'render.job.accepted', 'render.job.progress', 'render.job.done', 'render.job.error',
  'ack', 'ping', 'pong', 'bye', 'error',
]);

const IMAGE_KEYS = /^(png|jpe?g|webp|image|frame|pixels|bitmap|screenshot)$/i;

/**
 * Procura payload de imagem (chave proibida ou `data:image/*`) e devolve o caminho achado.
 *
 * Não abandona arrays iniciados por número: só o escalar numérico é pulado (geometria), e os
 * demais elementos são varridos em qualquer profundidade (B1). `allowProgressFrame` deixa passar
 * `frame` **numérico** no `render.job.progress` (A1); `data:image/*` e string continuam proibidos.
 */
export function findRenderImagePayload(value: unknown, path = '$', depth = 0, allowProgressFrame = false): string | null {
  // Mesmo teto de `PROTOCOLO §1.7` (32) do Rust: profundidade não pode esconder payload.
  if (depth > 32) return null;
  if (typeof value === 'string') return /^data:image\//i.test(value) ? path : null;
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) {
      if (typeof value[i] === 'number') continue;
      const found = findRenderImagePayload(value[i], `${path}[${i}]`, depth + 1, allowProgressFrame);
      if (found) return found;
    }
    return null;
  }
  if (isObj(value)) {
    for (const [key, child] of Object.entries(value)) {
      const isProgressFrame = allowProgressFrame && /^frame$/i.test(key) && typeof child === 'number';
      if (IMAGE_KEYS.test(key) && !isProgressFrame) return `${path}.${key}`;
      const found = findRenderImagePayload(child, `${path}.${key}`, depth + 1, allowProgressFrame);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Campos `Option<T>` do Rust em que `null` é o mesmo que ausência (R6). O serde desserializa
 * `null` como `None`; o TS recusava `null` como tipo errado. Removemos a chave antes de validar
 * para que o valor devolvido também não carregue `null` (o Rust reencoda omitindo).
 *
 * A tabela cobre **todos** os `Option<T>` alcançáveis no envelope: topo, `hello.render.*`,
 * `still` (inclusive `output.dir`), `accepted`, `progress`, `done` (`stats`/`outputs[]`),
 * `job.error`, `bye`, `error.detail` e as cenas (`blobs`). `camera.update.cameraRev` **não**
 * entra: no Rust é `u32` obrigatório, não `Option<u32>`. Campo com `#[serde(default)]` mas sem
 * `Option` (`seed`, `frameIndex`, `deterministic`, `deadlineMs`, `stats.ms`) também não entra:
 * `null` continua erro nos dois lados.
 */
const NULLABLE_OPTIONALS: Record<string, readonly string[]> = {
  hello: ['auth', 'resume', 'render', 'render.texture', 'render.web', 'render.shm', 'render.gpu', 'render.machine'],
  welcome: ['render'],
  'scene.snapshot': ['blobs'],
  'scene.delta': ['blobs', 'delta'],
  'render.stats': ['level', 'economy'],
  'render.settings.set': ['settings.quality.machineLevel'],
  'render.perf.set': ['level', 'minScalePct'],
  'render.still.request': ['cameraRev', 'settingsRev', 'settingsHash', 'output.dir'],
  'render.job.accepted': ['estimatedMs'],
  'render.job.progress': [
    // `frame` fica de fora: o scan de pixels do Rust recusa a chave `frame` que não seja
    // numérica (`render.job.progress` só aceita `frame` numérico), então `frame:null` não é
    // ausência — é `image_payload_forbidden` nos dois lados.
    'unit', 'done', 'total', 'fraction', 'etaMs', 'samplesDone', 'stage', 'totalFrames', 'face', 'strip',
  ],
  'render.job.done': [
    'exposureEv',
    'stats.wallMs', 'stats.gpuMs', 'stats.peakVramMb', 'stats.samples', 'stats.triangles', 'stats.drawCalls', 'stats.preset',
    'outputs[].path', 'outputs[].handle', 'outputs[].mime', 'outputs[].colorSpace', 'outputs[].icc',
    'outputs[].fps', 'outputs[].frames', 'outputs[].durationMs',
  ],
  'render.job.error': ['jobId', 'phase', 'detail'],
  bye: ['reason'],
  error: ['error.detail'],
};

/** `a.b[].c`: desce por objetos e por elementos de array; remove a folha só quando é `null`. */
function dropNullablePath(root: Record<string, unknown>, path: string): void {
  const parts = path.split('.');
  let nodes: Record<string, unknown>[] = [root];
  for (const part of parts.slice(0, -1)) {
    const isArray = part.endsWith('[]');
    const key = isArray ? part.slice(0, -2) : part;
    const next: Record<string, unknown>[] = [];
    for (const node of nodes) {
      const child = node[key];
      if (isArray) {
        if (Array.isArray(child)) for (const item of child) if (isObj(item)) next.push(item);
      } else if (isObj(child)) next.push(child);
    }
    nodes = next;
  }
  const leaf = parts[parts.length - 1]!;
  for (const node of nodes) if (node[leaf] === null) delete node[leaf];
}

function dropNullOptionals(type: string, value: Record<string, unknown>): void {
  // O envelope é `#[serde(flatten)]` em todas as mensagens: `seq`/`id`/`re` também são `Option`.
  for (const key of ['seq', 'id', 're'] as const) if (value[key] === null) delete value[key];
  for (const path of NULLABLE_OPTIONALS[type] ?? []) dropNullablePath(value, path);
}

const jsonDepth = (value: unknown, depth = 1): number => {
  if (!isObj(value) && !Array.isArray(value)) return depth;
  let max = depth;
  for (const child of Object.values(value as Record<string, unknown>)) max = Math.max(max, jsonDepth(child, depth + 1));
  return max;
};

const fail = (code: RenderErrorCode, message: string, seq?: number, id?: string): RenderDecodeResult =>
  ({ ok: false, code, message, fatal: FATAL_RENDER_ERRORS.has(code), ...(seq !== undefined ? { seq } : {}), ...(id !== undefined ? { id } : {}) });
const firstIssue = (issues: RenderValidationIssue[]): RenderValidationIssue | undefined => issues[0];

/** Decodifica um quadro textual do perfil 1.2 na mesma ordem do Rust. Nunca lança. */
export function decodeRenderFrame(frame: unknown, profile: 'desktop' | 'web' = 'desktop', expectedSettingsHash?: string): RenderDecodeResult {
  if (typeof frame !== 'string') return fail('bad_frame', 'quadro não textual');
  const bytes = utf8ByteLength(frame);
  if (bytes > RENDER_MAX_SCENE_FRAME) return fail('bad_frame', `quadro acima de ${RENDER_MAX_SCENE_FRAME} bytes`);
  if (bytes > RENDER_MAX_CONTROL_FRAME) {
    // Acima do limite de controle só `scene.snapshot`/`scene.delta` reais passam; o `t` é lido
    // estruturalmente do topo, não por regex (B1).
    const scanned = scanTopLevelType(frame);
    if (scanned !== 'scene.snapshot' && scanned !== 'scene.delta') {
      return fail('bad_frame', `quadro de controle acima de ${RENDER_MAX_CONTROL_FRAME} bytes`);
    }
  }
  let value: unknown;
  try {
    value = JSON.parse(frame);
  } catch {
    return fail('bad_frame', 'JSON inválido');
  }
  if (!isObj(value)) return fail('bad_frame', 'o quadro não é objeto JSON');
  if (jsonDepth(value) > 32) return fail('bad_frame', 'profundidade JSON acima de 32');
  const type = value.t;
  if (typeof type !== 'string') return fail('bad_frame', 'envelope sem "t"');
  if (!isKnownRenderMessageType(type) || !RENDER_MESSAGE_TYPES.has(type)) return fail('unknown_type', `tipo desconhecido: ${type.slice(0, 40)}`);
  const seq = isInt(value.seq, 0, 0xffff_ffff) ? value.seq : undefined;
  const id = typeof value.id === 'string' ? value.id : undefined;
  // R1: o scanner pré-parse lê o **primeiro** `t`, mas `JSON.parse` e o serde ficam com o
  // **último**. O Rust reaplica `check_control_frame` com o tipo desserializado; repetimos aqui
  // para que `{"t":"scene.snapshot",…1,2 MB…,"t":"ping"}` não ganhe o orçamento de cena.
  if (bytes > RENDER_MAX_CONTROL_FRAME && type !== 'scene.snapshot' && type !== 'scene.delta') {
    return fail('bad_frame', `quadro de controle acima de ${RENDER_MAX_CONTROL_FRAME} bytes`, seq, id);
  }
  dropNullOptionals(type, value);
  const pixels = findRenderImagePayload(value, '$', 0, type === 'render.job.progress');
  if (pixels) return fail('image_payload_forbidden', `imagem não é canal de sincronização (${pixels})`, seq, id);
  if (type === 'render.still.request' && 'outputs' in value) return fail('bad_request', 'pedido não pode carregar outputs[]', seq, id);
  if (type === 'render.job.done' && 'output' in value) return fail('bad_request', 'done não pode carregar output', seq, id);

  // Settings são validados como objeto próprio antes da forma (mesma ordem do Rust): um valor
  // fora de faixa é `invalid_settings`, não um `bad_request` genérico.
  if (type === 'render.settings.set' || type === 'render.still.request') {
    if (value.settings === undefined) return fail('bad_request', `${type} exige settings`, seq, id);
    const bad = firstIssue(validateRenderSettings(value.settings));
    if (bad) return fail(bad.code, bad.message, seq, id);
  }

  const bad = firstIssue(validateMessageShape(type, value, profile, expectedSettingsHash));
  if (bad) return fail(bad.code, bad.message, seq, id);
  if (seq === 0) return fail('bad_request', 'seq deve ser >= 1', seq, id);
  const transient =
    type === 'render.job.progress' || type === 'render.state' || type === 'render.stats'
    || type === 'ack' || type === 'ping' || type === 'pong' || type === 'bye' || type === 'error';
  if (!transient && seq === undefined) return fail('bad_request', `${type} exige seq`, seq, id);
  if (id !== undefined && (Array.from(id).length === 0 || Array.from(id).length > 64)) {
    return fail('bad_request', 'id deve ter 1..64 caracteres', seq, id);
  }
  // R5: o objeto devolvido é o mesmo que `encodeRenderFrame` produz (defaults do serde
  // materializados, campos desconhecidos descartados), não o JSON bruto do quadro.
  return { ok: true, message: projectRenderMessage(value) as unknown as RenderMessage };
}

/** Re-serializa a partir dos campos tipados (não é passthrough): desconhecidos e `$schema` somem. */
export function encodeRenderFrame(message: RenderMessage): string {
  return JSON.stringify(projectRenderMessage(message));
}

const issue = (code: RenderErrorCode, field: string | undefined, message: string): RenderValidationIssue => ({ code, field, message });

/** Capacidade ausente na concessão do `welcome` → `permission_denied` (`PROTOCOLO §2.3/§3.2`). */
export function checkRenderCapability(type: string, granted: readonly string[]): RenderValidationIssue[] {
  const required = RENDER_REQUIRED_CAPABILITY[type] ?? [];
  const missing = required.find((capability) => !granted.includes(capability));
  return missing !== undefined ? [issue('permission_denied', undefined, `${type} exige a capacidade ${missing}`)] : [];
}

/** Campo de feature exigido pelo pedido: recusa com `unsupported_feature`, nunca fallback silencioso. */
export function validateStillAgainstHello(request: unknown, hello: HelloRender): RenderValidationIssue[] {
  if (!isObj(request)) return [issue('bad_request', 'still', 'request precisa ser objeto')];
  const out: RenderValidationIssue[] = [];
  const output = request.output;
  if (isObj(output)) {
    if (Array.isArray(output.layers) && output.layers.length > 0 && !hello.features.includes('layers')) {
      out.push(issue('unsupported_feature', 'output.layers', 'camadas exigem a feature layers anunciada'));
    }
    if (output.objectIdMap === true && !hello.features.includes('objectIdMap')) {
      out.push(issue('unsupported_feature', 'output.objectIdMap', 'objectIdMap exige a feature objectIdMap anunciada'));
    }
    if (hello.web !== undefined && isInt(output.width) && isInt(output.height)) {
      const pixels = output.width * output.height;
      if (output.width > hello.web.maxStillDim || output.height > hello.web.maxStillDim || pixels > hello.web.maxStillMp * 1_000_000) {
        out.push(issue('unsupported', 'output', 'resolução acima de hello.render.web.maxStillDim/maxStillMp'));
      }
    }
  }
  if (isObj(request.settings) && isObj(request.settings.quality) && request.settings.quality.denoise === true && !hello.features.includes('quality.denoise')) {
    out.push(issue('unsupported_feature', 'quality.denoise', 'denoise exige a feature quality.denoise anunciada'));
  }
  return out;
}
