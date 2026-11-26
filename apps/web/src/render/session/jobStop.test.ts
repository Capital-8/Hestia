/**
 * W35a — "Parar e salvar" manda `render.job.stop` (não `render.cancel`); progresso por amostra
 * chega à UI com `samplesDone`/`total`.
 */

import { describe, expect, it } from 'vitest';
import { renderSettingsHash } from '@hestia/plugin-api';
import { ControladorStill } from './jobController.ts';
import { montarOutputSpec } from './job.ts';
import { CAMERA_TESTE, SETTINGS_TESTE } from './testkit.ts';

function controlador() {
  const enviadas: Record<string, unknown>[] = [];
  const ctrl = new ControladorStill({
    relogio: { setTimeout: () => 1, clearTimeout: () => undefined, agora: () => 1_000 },
    perfil: 'desktop',
    criarJobId: () => 'still-w35a',
    enviar: (mensagem) => enviadas.push(mensagem),
    notificar: () => undefined,
    aoFalhar: () => undefined,
    aoConcluir: () => undefined,
    aoCancelar: () => undefined,
  });
  const iniciar = () =>
    ctrl.iniciar({
      sceneRevision: 1,
      cameraRev: 1,
      settingsRev: 1,
      settingsHash: renderSettingsHash(SETTINGS_TESTE),
      camera: CAMERA_TESTE,
      settings: SETTINGS_TESTE,
      output: montarOutputSpec({ width: 1920, height: 1080, formats: ['png'], samples: 64, alpha: false, dir: '/tmp/render' }),
    });
  return { ctrl, enviadas, iniciar };
}

describe('W35a — parar e salvar', () => {
  it('manda render.job.stop uma vez e mantém o job vivo', () => {
    const { ctrl, enviadas, iniciar } = controlador();
    expect(iniciar()).toBe('still-w35a');
    ctrl.pararESalvar();
    ctrl.pararESalvar();
    expect(enviadas.filter((m) => m.t === 'render.job.stop')).toEqual([{ t: 'render.job.stop', jobId: 'still-w35a' }]);
    expect(enviadas.some((m) => m.t === 'render.cancel')).toBe(false);
    expect(ctrl.jobAtual()?.stopRequested).toBe(true);
    expect(ctrl.jobAtual()?.terminal).toBeNull();
  });

  it('cancelar continua mandando render.cancel', () => {
    const { ctrl, enviadas, iniciar } = controlador();
    iniciar();
    ctrl.cancelar();
    expect(enviadas.at(-1)).toEqual({ t: 'render.cancel', jobId: 'still-w35a' });
  });

  it('progresso com done/total atualiza amostras e total', () => {
    const { ctrl, iniciar } = controlador();
    iniciar();
    ctrl.aoMensagem({ t: 'render.job.progress', jobId: 'still-w35a', phase: 'rendering', fraction: 0.4, samplesDone: 8, done: 8, total: 20, etaMs: 12_000 });
    expect(ctrl.jobAtual()).toMatchObject({ samplesDone: 8, doneUnits: 8, totalUnits: 20, etaMs: 12_000 });
  });

  it('output com untilStopped atravessa o request', () => {
    const spec = montarOutputSpec({ width: 1920, height: 1080, formats: ['png'], samples: 64, untilStopped: true, alpha: false, dir: '/tmp/render' });
    expect(spec.untilStopped).toBe(true);
    expect(spec.samples).toBe(64);
  });
});
