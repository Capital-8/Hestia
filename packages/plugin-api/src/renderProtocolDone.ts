/**
 * Terminal `render.job.done` (`PROTOCOLO §3.11`, `SCHEMAS §2.2`).
 *
 * Separado de `renderProtocolValidators.ts` pelo limite de linhas do lint. Reproduz os tipos do
 * serde: `Option<String>`, `Option<u32>`/`Option<u64>`, `CapturePreset` fechado. `null` em
 * opcional é ausência (R6), como no Rust.
 */

import { RENDER_BLAKE3_RE, type RenderErrorCode } from './renderProtocol.ts';
import type { RenderValidationIssue } from './renderProtocolValidators.ts';

const issue = (code: RenderErrorCode, field: string | undefined, message: string): RenderValidationIssue => ({ code, field, message });
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isInt = (x: unknown, min = 0, max = Number.MAX_SAFE_INTEGER): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= min && x <= max;
const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const isU32 = (x: unknown): x is number => isInt(x, 0, 0xffff_ffff);
const present = (x: unknown): boolean => x !== undefined && x !== null;

const JOB_KINDS = ['still', 'panorama', 'video'] as const;
const BACKENDS = ['vulkan', 'metal', 'dx12', 'webgpu'] as const;
/** `CapturePreset` do Rust (enum fechado; valor inventado é erro de desserialização). */
const CAPTURE_PRESETS = ['draft', 'medium', 'high', 'ultra', 'capture'] as const;
const ZERO_HASH = `blake3:${'0'.repeat(64)}`;
const JOB_ID_RE = /^[A-Za-z0-9._:-]{1,64}$/;

/** Valida o terminal `done` (`PROTOCOLO §3.11`): sem pixels, outputs[] com hash/bytes. */
export function validateJobDone(value: unknown, expectedSettingsHash?: string): RenderValidationIssue[] {
  if (!isObj(value)) return [issue('bad_request', 'done', 'done precisa ser objeto')];
  const out: RenderValidationIssue[] = [];
  if (!(typeof value.jobId === 'string' && JOB_ID_RE.test(value.jobId))) out.push(issue('bad_request', 'jobId', 'jobId inválido'));
  if (!JOB_KINDS.includes(value.kind as never)) out.push(issue('bad_request', 'kind', 'kind fora de still/panorama/video'));
  if (!isU32(value.sceneRevision)) out.push(issue('bad_request', 'sceneRevision', 'sceneRevision deve ser u32'));
  if (typeof value.settingsHash !== 'string' || !RENDER_BLAKE3_RE.test(value.settingsHash)) {
    out.push(issue('bad_request', 'settingsHash', 'settingsHash inválido'));
  } else if (value.settingsHash === ZERO_HASH) {
    out.push(issue('bad_request', 'settingsHash', 'settingsHash zero nunca é o canônico'));
  } else if (expectedSettingsHash !== undefined && value.settingsHash !== expectedSettingsHash) {
    out.push(issue('bad_request', 'settingsHash', 'settingsHash difere do hash pinado do job'));
  }
  if (!isU32(value.seed)) out.push(issue('bad_request', 'seed', 'seed deve ser u32'));
  if (value.frameIndex !== undefined && !isU32(value.frameIndex)) out.push(issue('bad_request', 'frameIndex', 'frameIndex deve ser u32'));
  // R6: `exposureEv` é `Option<f64>`; `null` já foi removido antes (ausência), então `present()`
  // recusa só tipo errado/NaN.
  if (present(value.exposureEv) && !isNum(value.exposureEv)) out.push(issue('bad_request', 'exposureEv', 'exposureEv deve ser finito'));
  if (!Array.isArray(value.outputs) || value.outputs.length === 0) out.push(issue('bad_request', 'outputs', 'outputs vazio'));
  else {
    value.outputs.forEach((item, i) => {
      if (!isObj(item)) {
        out.push(issue('bad_request', `outputs[${i}]`, 'kind/format ausente'));
        return;
      }
      if (typeof item.kind !== 'string' || item.kind.length === 0 || typeof item.format !== 'string' || item.format.length === 0) {
        out.push(issue('bad_request', `outputs[${i}]`, 'kind/format ausente'));
      }
      // R2: `Option<String>`/`Option<u32>`/`Option<u64>` do serde — tipo errado é `bad_request`.
      for (const name of ['path', 'handle', 'mime', 'colorSpace', 'icc'] as const) {
        if (present(item[name]) && typeof item[name] !== 'string') out.push(issue('bad_request', `outputs[${i}].${name}`, `${name} deve ser string`));
      }
      if (present(item.fps) && !isU32(item.fps)) out.push(issue('bad_request', `outputs[${i}].fps`, 'fps deve ser u32'));
      for (const name of ['frames', 'durationMs'] as const) {
        if (present(item[name]) && !isInt(item[name], 0)) out.push(issue('bad_request', `outputs[${i}].${name}`, `${name} deve ser inteiro >= 0`));
      }
      // R6: `path`/`handle` são `Option<String>`; `null` é ausência, não "path presente vazio".
      if (!present(item.path) && !present(item.handle)) out.push(issue('bad_request', `outputs[${i}]`, 'path ou handle obrigatório'));
      else if (!isInt(item.width, 1) || !isInt(item.height, 1)) out.push(issue('bad_request', `outputs[${i}]`, 'width/height zero'));
      else if (!isInt(item.bytes, 0)) out.push(issue('bad_request', `outputs[${i}]`, 'bytes inválido'));
      else if (typeof item.hash !== 'string' || !RENDER_BLAKE3_RE.test(item.hash)) out.push(issue('bad_request', `outputs[${i}]`, 'hash inválido'));
    });
  }
  const stats = value.stats;
  if (!isObj(stats) || !isNum(stats.ms) || stats.ms < 0) out.push(issue('bad_request', 'stats.ms', 'stats.ms inválido'));
  else {
    if (!BACKENDS.includes(stats.backend as never)) out.push(issue('bad_request', 'stats.backend', 'backend fora do enum'));
    if (present(stats.preset) && !CAPTURE_PRESETS.includes(stats.preset as never)) out.push(issue('bad_request', 'stats.preset', 'preset fora do enum'));
    for (const name of ['wallMs', 'gpuMs', 'peakVramMb'] as const) {
      if (present(stats[name]) && (!isNum(stats[name]) || stats[name] < 0)) out.push(issue('bad_request', `stats.${name}`, `${name} negativo ou NaN`));
    }
    for (const name of ['samples', 'triangles', 'drawCalls'] as const) {
      if (present(stats[name]) && !isInt(stats[name], 0)) out.push(issue('bad_request', `stats.${name}`, `${name} deve ser inteiro >= 0`));
    }
  }
  return out;
}
