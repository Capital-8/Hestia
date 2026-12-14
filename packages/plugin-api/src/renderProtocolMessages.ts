/**
 * Forma obrigatória de cada mensagem do perfil 1.2 (`PROTOCOLO §1.1`, `§2`, `§3`).
 *
 * O Rust desserializa cada `t` numa struct tipada e chama `validate`; este módulo reproduz a
 * mesma tabela de campos obrigatórios/tipos no TS. Forma ausente ou de tipo errado é
 * `bad_request`; `panorama`/`video` ainda não existem no oráculo Rust e são `unknown_type`.
 * `scene.snapshot`/`scene.delta` são validados aqui só no envelope (blobs/ops não vazios); o
 * conteúdo da cena é dono da F1.4 (`render-core::scene`), não desta tabela (R7).
 */

import { RENDER_BLAKE3_RE, type RenderErrorCode } from './renderProtocol.ts';
import { utf8ByteLength } from './renderProtocolShape.ts';
import {
  validateHelloRender,
  validateJobDone,
  validateRenderCamera,
  validateRenderSettings,
  validateRenderState,
  validateRenderStats,
  validateSceneDelta,
  validateStillRequest,
  validateViewportRect,
  validateWelcomeRender,
  validJobId,
  type RenderValidationIssue,
} from './renderProtocolValidators.ts';

type WireObject = Record<string, unknown>;

const isObj = (x: unknown): x is WireObject => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const isU32 = (x: unknown): x is number => isInt(x, 0, 0xffff_ffff);
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const issue = (code: RenderErrorCode, field: string, message: string): RenderValidationIssue => ({ code, field, message });
const bad = (field: string, message: string): RenderValidationIssue => issue('bad_request', field, message);

const ERROR_CODES = new Set([
  'bad_frame', 'unknown_type', 'unsupported_version', 'bad_manifest', 'not_handshaken', 'permission_denied',
  'bad_request', 'out_of_order', 'cancelled', 'ack_timeout', 'heartbeat_timeout', 'image_payload_forbidden',
  'internal', 'auth_failed', 'unsupported_contract', 'unsupported_feature', 'bad_blob', 'blob_timeout',
  'scene_too_large', 'delta_too_large', 'rate_limited', 'invalid_settings', 'unsupported', 'bad_output',
]);
const RESYNC_REASONS = ['base_revision_mismatch', 'blob_hash', 'blob_timeout', 'cache_lost', 'limit', 'resume_mismatch'] as const;
const MAX_CHUNKS = 536_870_912;

function parseVersion(value: unknown): { major: number; minor: number } | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d+)\.(\d+)$/.exec(value);
  if (!match) return null;
  return { major: Number(match[1]), minor: Number(match[2]) };
}

function atLeast12(version: { major: number; minor: number } | null): boolean {
  return version !== null && (version.major > 1 || (version.major === 1 && version.minor >= 2));
}

function requireU32(value: unknown, field: string, out: RenderValidationIssue[], optional = false): void {
  if (value === undefined && optional) return;
  if (!isU32(value)) out.push(bad(field, `${field} deve ser u32`));
}

function validateBlobs(value: unknown, out: RenderValidationIssue[]): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    out.push(bad('blobs', 'blobs deve ser array'));
    return;
  }
  const ids = new Set<number>();
  value.forEach((blob, i) => {
    if (!isObj(blob) || !isU32(blob.id) || blob.id === 0 || typeof blob.kind !== 'string' || blob.kind !== 'mesh'
      || !isInt(blob.byteLength, 1) || !isU32(blob.chunks) || blob.chunks === 0 || blob.chunks > MAX_CHUNKS
      || typeof blob.hash !== 'string' || !RENDER_BLAKE3_RE.test(blob.hash)) {
      out.push(bad(`blobs[${i}]`, 'manifesto de blob inválido'));
      return;
    }
    if (ids.has(blob.id)) out.push(bad(`blobs[${i}]`, `blob id ${blob.id} duplicado`));
    ids.add(blob.id);
  });
}

function validateHello(value: WireObject, profile: 'desktop' | 'web', out: RenderValidationIssue[]): void {
  const range = value.protocol;
  if (!isObj(range) || typeof range.min !== 'string' || typeof range.max !== 'string') {
    out.push(bad('hello.protocol', 'hello.protocol exige min/max strings'));
  } else {
    const min = parseVersion(range.min);
    const max = parseVersion(range.max);
    if (min === null || max === null) out.push(bad('hello.protocol', 'hello.protocol não é major.minor'));
    else if (min.major > max.major || (min.major === max.major && min.minor > max.minor)) out.push(bad('hello.protocol', 'protocol.min acima de protocol.max'));
    if (value.render !== undefined && !atLeast12(max)) out.push(bad('hello.render', 'render exige protocolo >= 1.2'));
  }
  if (!isObj(value.manifest)) out.push(bad('hello.manifest', 'hello.manifest deve ser objeto'));
  if (value.auth !== undefined) {
    if (!isObj(value.auth) || typeof value.auth.nonce !== 'string' || value.auth.nonce.length === 0 || utf8ByteLength(value.auth.nonce) > 128) {
      out.push(bad('hello.auth.nonce', 'nonce vazio ou acima de 128 bytes'));
    }
  }
  if (value.resume !== undefined) {
    if (!isObj(value.resume) || typeof value.resume.sessionId !== 'string' || !isInt(value.resume.lastRevision, 0)) {
      out.push(bad('hello.resume', 'resume exige sessionId e lastRevision u64'));
    }
  }
  if (value.render !== undefined) out.push(...validateHelloRender(value.render, profile));
}

function validateWelcome(value: WireObject, out: RenderValidationIssue[]): void {
  const version = parseVersion(value.protocol);
  if (version === null) out.push(bad('welcome.protocol', 'welcome.protocol não é major.minor'));
  if (typeof value.api !== 'string' || value.api.length === 0 || typeof value.sessionId !== 'string' || value.sessionId.length === 0) {
    out.push(bad('welcome.api/sessionId', 'api/sessionId vazios'));
  }
  for (const name of ['granted', 'denied'] as const) {
    if (value[name] !== undefined && (!Array.isArray(value[name]) || (value[name] as unknown[]).some((x) => typeof x !== 'string'))) {
      out.push(bad(`welcome.${name}`, `${name} deve ser array de strings`));
    }
  }
  if (!isU32(value.heartbeatMs) || value.heartbeatMs === 0 || value.heartbeatMs > 120_000) {
    out.push(bad('welcome.heartbeatMs', 'heartbeatMs fora de 1..=120000'));
  }
  if (value.cameraMode !== 'follow-hestia' && value.cameraMode !== 'plugin-drives') out.push(bad('welcome.cameraMode', 'cameraMode fora do enum'));
  if (typeof value.resumed !== 'boolean') out.push(bad('welcome.resumed', 'resumed deve ser booleano'));
  if (value.render !== undefined) {
    if (!atLeast12(version)) out.push(bad('welcome.render', 'welcome.render exige protocolo >= 1.2'));
    out.push(...validateWelcomeRender(value.render));
  }
}

/** Tabela de forma por `t`; devolve `[]` quando a mensagem pode ser aceita. */
export function validateMessageShape(
  type: string,
  value: WireObject,
  profile: 'desktop' | 'web' = 'desktop',
  expectedSettingsHash?: string,
): RenderValidationIssue[] {
  const out: RenderValidationIssue[] = [];
  if (value.seq !== undefined && !isU32(value.seq)) out.push(bad('seq', 'seq deve ser u32'));
  if (value.id !== undefined && typeof value.id !== 'string') out.push(bad('id', 'id deve ser string'));
  if (value.re !== undefined && typeof value.re !== 'string') out.push(bad('re', 're deve ser string'));

  switch (type) {
    case 'hello':
      validateHello(value, profile, out);
      break;
    case 'welcome':
      validateWelcome(value, out);
      break;
    case 'scene.snapshot':
      if (!isObj(value.snapshot)) out.push(bad('scene.snapshot', 'snapshot deve ser objeto'));
      validateBlobs(value.blobs, out);
      break;
    case 'scene.delta':
      out.push(...validateSceneDelta(value));
      validateBlobs(value.blobs, out);
      break;
    case 'scene.resync':
      if (!RESYNC_REASONS.includes(value.reason as never)) out.push(bad('scene.resync.reason', 'reason fora do enum'));
      break;
    case 'scene.materials.update':
      if (!Array.isArray(value.materials) || value.materials.length === 0) {
        out.push(bad('scene.materials.update.materials', 'scene.materials.update exige materials[] não vazio'));
      }
      if (value.textures !== undefined && !Array.isArray(value.textures)) {
        out.push(bad('scene.materials.update.textures', 'textures deve ser array'));
      }
      break;
    case 'camera.update':
      out.push(...validateRenderCamera(value.camera));
      requireU32(value.cameraRev, 'cameraRev', out);
      if (value.origin !== 'hestia' && value.origin !== 'plugin') out.push(bad('origin', 'origin fora de hestia/plugin'));
      break;
    case 'viewport.rect':
      out.push(...validateViewportRect(value));
      break;
    case 'render.state':
      out.push(...validateRenderState(value));
      break;
    case 'render.stats':
      out.push(...validateRenderStats(value));
      break;
    case 'render.settings.set':
      requireU32(value.settingsRev, 'settingsRev', out);
      if (value.settings === undefined) out.push(bad('settings', 'render.settings.set exige settings'));
      else out.push(...validateRenderSettings(value.settings));
      break;
    case 'render.highlight.set':
      if (
        !Array.isArray(value.materialIds) ||
        value.materialIds.length > 256 ||
        value.materialIds.some((id) => typeof id !== 'string' || id.length === 0 || id.length > 256)
      ) {
        out.push(bad('materialIds', 'render.highlight.set.materialIds inválido'));
      }
      if (value.mode !== undefined && value.mode !== 'pulse' && value.mode !== 'outline') {
        out.push(bad('mode', 'render.highlight.set.mode inválido'));
      }
      break;
    case 'render.perf.set':
      if (
        value.level !== undefined &&
        (typeof value.level !== 'string' || !['auto', 'basico', 'medio', 'alto', 'referencia'].includes(value.level))
      ) {
        out.push(bad('level', 'render.perf.set.level inválido'));
      }
      if (value.minScalePct !== undefined && (!isInt(value.minScalePct, 50, 100))) {
        out.push(bad('minScalePct', 'render.perf.set.minScalePct fora de 50..=100'));
      }
      break;
    case 'render.still.request':
      out.push(...validateStillRequest(value, profile, expectedSettingsHash));
      break;
    case 'render.video.request':
      if (!validJobId(value.jobId)) out.push(bad('jobId', 'render.video.request exige jobId válido'));
      requireU32(value.sceneRevision, 'sceneRevision', out);
      if (value.camera !== undefined) out.push(...validateRenderCamera(value.camera));
      if (value.settings !== undefined) out.push(...validateRenderSettings(value.settings));
      if (!isObj(value.path) || !Array.isArray(value.path.keyframes) || value.path.keyframes.length < 2) {
        out.push(bad('path.keyframes', 'vídeo exige ao menos 2 keyframes'));
      }
      if (!isObj(value.output) || typeof value.output.basename !== 'string' || value.output.basename.length === 0) {
        out.push(bad('output.basename', 'video output.basename obrigatório'));
      }
      break;
    case 'render.cancel':
      if (!validJobId(value.jobId)) out.push(bad('jobId', 'render.cancel exige jobId válido'));
      break;
    case 'render.job.stop':
      if (!validJobId(value.jobId)) out.push(bad('jobId', 'render.job.stop exige jobId válido'));
      break;
    case 'render.job.pause':
      if (!validJobId(value.jobId)) out.push(bad('jobId', 'render.job.pause exige jobId válido'));
      break;
    case 'render.job.resume':
      if (!validJobId(value.jobId)) out.push(bad('jobId', 'render.job.resume exige jobId válido'));
      break;
    case 'render.preview.pause':
    case 'render.preview.resume':
      break;
    case 'render.pick':
      if (!isNum(value.x) || value.x < 0 || value.x > 1) out.push(bad('x', 'render.pick.x fora de 0..=1'));
      if (!isNum(value.y) || value.y < 0 || value.y > 1) out.push(bad('y', 'render.pick.y fora de 0..=1'));
      break;
    case 'render.pick.result':
      if (typeof value.hit !== 'boolean') out.push(bad('hit', 'render.pick.result exige hit booleano'));
      break;
    case 'render.materialPreview':
      if (typeof value.hash !== 'string' || value.hash.length < 4 || value.hash.length > 64) {
        out.push(bad('hash', 'render.materialPreview exige hash válido'));
      }
      if (value.size !== 96 && value.size !== 256) {
        out.push(bad('size', 'render.materialPreview.size deve ser 96 ou 256'));
      }
      if (!isObj(value.material)) {
        out.push(bad('material', 'render.materialPreview exige objeto material'));
      }
      break;
    case 'render.materialPreview.result':
      if (typeof value.hash !== 'string' || value.hash.length === 0) out.push(bad('hash', 'hash obrigatório'));
      if (!isU32(value.size)) out.push(bad('size', 'size deve ser u32'));
      if (typeof value.mime !== 'string' || value.mime.length === 0) out.push(bad('mime', 'mime obrigatório'));
      break;
    case 'render.job.accepted':
      if (!validJobId(value.jobId)) out.push(bad('jobId', 'job.accepted exige jobId válido'));
      if (!['still', 'panorama', 'video'].includes(value.kind as string)) out.push(bad('kind', 'kind fora de still/panorama/video'));
      requireU32(value.sceneRevision, 'sceneRevision', out);
      if (value.estimatedMs !== undefined && !isInt(value.estimatedMs, 0)) out.push(bad('estimatedMs', 'estimatedMs deve ser u64'));
      break;
    case 'render.job.progress':
      if (!validJobId(value.jobId)) out.push(bad('jobId', 'job.progress exige jobId válido'));
      if (typeof value.phase !== 'string') out.push(bad('phase', 'job.progress exige phase'));
      if (value.unit !== undefined && typeof value.unit !== 'string') out.push(bad('unit', 'unit deve ser string'));
      // W75: etapa da preparação; aditiva e extensível (backend antigo omite).
      if (value.stage !== undefined && typeof value.stage !== 'string') out.push(bad('stage', 'stage deve ser string'));
      for (const field of ['done', 'total', 'etaMs', 'samplesDone', 'frame', 'totalFrames', 'face', 'strip'] as const) {
        if (value[field] !== undefined && !isInt(value[field], 0)) out.push(bad(field, `${field} deve ser u64`));
      }
      if (value.fraction !== undefined && (!isNum(value.fraction) || value.fraction < 0 || value.fraction > 1)) {
        out.push(bad('fraction', 'fraction fora de 0..=1'));
      }
      if (isInt(value.done, 0) && isInt(value.total, 0) && value.done > value.total) out.push(bad('done', 'done acima de total'));
      break;
    case 'render.job.done':
      out.push(...validateJobDone(value, expectedSettingsHash));
      break;
    case 'render.job.error': {
      if (value.jobId !== undefined && !validJobId(value.jobId)) out.push(bad('jobId', 'jobId inválido'));
      if (value.phase !== undefined && typeof value.phase !== 'string') out.push(bad('phase', 'phase deve ser string'));
      if (typeof value.code !== 'string') out.push(bad('code', 'job.error exige code'));
      if (typeof value.message !== 'string' || utf8ByteLength(value.message) === 0 || utf8ByteLength(value.message) > 4096) {
        out.push(bad('message', 'message vazia ou acima de 4096 bytes'));
      }
      if (typeof value.retryable !== 'boolean') out.push(bad('retryable', 'job.error exige retryable booleano'));
      break;
    }
    case 'ack':
      if (!isU32(value.ack) || value.ack === 0) out.push(bad('ack', 'ack exige inteiro >= 1'));
      break;
    case 'ping':
    case 'pong':
      requireU32(value.n, 'n', out);
      break;
    case 'bye':
      if (value.reason !== undefined && (typeof value.reason !== 'string' || utf8ByteLength(value.reason) > 512)) {
        out.push(bad('bye.reason', 'reason acima de 512 bytes'));
      }
      break;
    case 'error': {
      if (!isObj(value.error)) {
        out.push(bad('error', 'mensagem error exige objeto error'));
        break;
      }
      const err = value.error;
      if (typeof err.code !== 'string' || !ERROR_CODES.has(err.code)) out.push(bad('error.code', 'error.code desconhecido'));
      if (typeof err.message !== 'string' || utf8ByteLength(err.message) === 0 || utf8ByteLength(err.message) > 4096) {
        out.push(bad('error.message', 'error.message vazia ou acima de 4096 bytes'));
      }
      if (typeof err.fatal !== 'boolean') out.push(bad('error.fatal', 'error.fatal deve ser booleano'));
      break;
    }
    default:
      break;
  }
  return out;
}

/** `true` para os tipos que o Rust `MessageKind` conhece (panorama é F5). */
export function isKnownRenderMessageType(type: string): boolean {
  return type !== 'render.panorama.request';
}
