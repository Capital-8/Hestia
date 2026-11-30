/**
 * Snapshot imutável da `RenderSession` (F1.12). Separado do store para manter o arquivo pequeno e
 * porque a UI só precisa deste formato (`FLUXO §3.1`).
 */

import type { RenderCamera } from '@hestia/plugin-api';
import type {
  RenderBackendInfo,
  RenderCaptureDraft,
  RenderFailure,
  RenderJob,
  RenderNavMode,
  RenderPauseReason,
  RenderPrepareStep,
  RenderSessionSnapshot,
  RenderSessionState,
  StillResult,
} from './types.ts';

export interface DadosSnapshot {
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

/** Cópia defensiva: job/resultado/câmera não podem ser mutados por quem lê a UI. */
export function criarSnapshot(dados: DadosSnapshot): RenderSessionSnapshot {
  const { camera, job, result, error, captureDraft, backend, ...resto } = dados;
  return {
    ...resto,
    camera: { ...camera, position: { ...camera.position }, target: { ...camera.target }, up: { ...camera.up } },
    job: job ? { ...job, camera: { ...job.camera, position: { ...job.camera.position }, target: { ...job.camera.target }, up: { ...job.camera.up } }, output: { ...job.output } } : null,
    result: result
      ? {
          ...result,
          outputs: [...result.outputs],
          ...(result.thumbnail ? { thumbnail: { ...result.thumbnail } } : {}),
        }
      : null,
    error: error ? { ...error } : null,
    captureDraft: { ...captureDraft, formats: [...captureDraft.formats] },
    backend: { ...backend },
  };
}
