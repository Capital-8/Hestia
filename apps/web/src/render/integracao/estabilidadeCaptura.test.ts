import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { gravarMetadadosDoResultado } from './capturaSessao.ts';
import { registrarFimCaptura, ultimoFimCaptura } from './metricasRender.ts';
import type { RenderSessionSnapshot } from '../session/types.ts';
import { cameraInicial } from '../camera/orbit.ts';

function snapshotConcluido(jobId = 'job-est-1'): RenderSessionSnapshot {
  const cam = cameraInicial(null);
  return {
    state: 'done',
    pauseReason: null,
    navMode: 'orbit',
    projectId: 'p1',
    sceneRevision: 3,
    pendingDeltas: false,
    camera: cam,
    cameraRev: 1,
    settingsRev: 1,
    settingsHash: 'blake3:' + '0'.repeat(64),
    captureDraft: { width: 1920, height: 1080, formats: ['png'], samples: 16, alpha: false, dir: '/tmp/renders' },
    job: {
      jobId,
      kind: 'still',
      sceneRevision: 3,
      cameraRev: 1,
      settingsRev: 1,
      settingsHash: 'blake3:' + '0'.repeat(64),
      camera: cam,
      output: {
        width: 1920,
        height: 1080,
        formats: ['png'],
        samples: 16,
        alpha: false,
        basename: 'render_01',
        dir: '/tmp/renders',
        layers: [],
        layerFormat: 'exr',
        objectIdMap: false,
      },
      phase: 'done',
      fraction: 1,
      etaMs: 0,
      samplesDone: 16,
      doneUnits: 16,
      totalUnits: 16,
      stage: null,
      frame: null,
      totalFrames: null,
      paused: false,
      accepted: true,
      cancelRequested: false,
      stopRequested: false,
      terminal: 'done',
      startedAt: Date.now() - 1200,
      deadlineMs: 60_000,
      estimatedMs: null,
    },
    result: {
      jobId,
      sceneRevision: 3,
      settingsHash: 'blake3:' + '0'.repeat(64),
      seed: 1,
      frameIndex: 0,
      outputs: [
        {
          kind: 'color',
          format: 'png',
          path: '/tmp/renders/render_01.png',
          mime: 'image/png',
          width: 1920,
          height: 1080,
          bytes: 512_000,
          hash: 'blake3:' + 'a'.repeat(64),
        },
        {
          kind: 'thumbnail',
          format: 'png',
          path: '/tmp/renders/.thumbs/render_01.png',
          mime: 'image/png',
          width: 256,
          height: 144,
          bytes: 14_200,
          hash: 'blake3:' + 'b'.repeat(64),
        },
      ],
      thumbnail: {
        kind: 'thumbnail',
        format: 'png',
        path: '/tmp/renders/.thumbs/render_01.png',
        mime: 'image/png',
        width: 256,
        height: 144,
        bytes: 14_200,
        hash: 'blake3:' + 'b'.repeat(64),
      },
      stats: {
        ms: 1180,
        wallMs: 1180,
        oidnMs: 240,
        encodeMs: 65,
        writeMs: 12,
        thumbnailMs: 8,
        backend: 'vulkan',
      },
      finishedAt: Date.now(),
    },
    error: null,
    etapa: null,
    backend: { estado: 'pronta', protocolo: '1.2', contrato: 'render-scene/1.2', previa: 'shm' },
    frames: 30,
    firstFrameAt: Date.now() - 2000,
  };
}

describe('estabilidadeCaptura (fim da captura fora da UI)', () => {
  let gravados: Array<{ pasta: string; imagem: string }> = [];

  beforeEach(() => {
    gravados = [];
    (globalThis as { __TAURI_INTERNALS__?: { invoke: (cmd: string, args?: Record<string, unknown>) => Promise<unknown> } }).__TAURI_INTERNALS__ = {
      invoke: async (cmd: string, args?: Record<string, unknown>) => {
        if (cmd === 'render_gravar_metadados') {
          gravados.push({
            pasta: String(args?.pasta ?? ''),
            imagem: String(args?.imagem ?? ''),
          });
        }
        return null;
      },
    };
  });

  afterEach(() => {
    delete (globalThis as { __TAURI_INTERNALS__?: unknown }).__TAURI_INTERNALS__;
    vi.restoreAllMocks();
  });

  it('grava metadados apenas do arquivo principal e ignora a entrada thumbnail sem ler bytes cheios', async () => {
    const t0 = performance.now();
    await gravarMetadadosDoResultado(snapshotConcluido());
    const dt = performance.now() - t0;

    expect(gravados).toEqual([{ pasta: '/tmp/renders', imagem: 'render_01.png' }]);
    expect(dt).toBeLessThan(100);
  });

  it('registra e devolve cópia defensiva da telemetria de fim da captura abaixo de 100 ms na UI', () => {
    registrarFimCaptura({
      jobId: 'job-est-2',
      oidnMs: 195,
      encodeMs: 58,
      writeMs: 11,
      thumbnailMs: 6,
      webviewTransferMs: 3,
      galleryUpdateMs: 4,
      maxUiFrameMs: 2.5,
    });
    const lido = ultimoFimCaptura();
    expect(lido).toMatchObject({
      jobId: 'job-est-2',
      oidnMs: 195,
      encodeMs: 58,
      writeMs: 11,
      thumbnailMs: 6,
      webviewTransferMs: 3,
      galleryUpdateMs: 4,
    });
    expect(lido!.maxUiFrameMs).toBeLessThan(100);
  });
});
