/**
 * W35a: amostras livres (enum antigo + inteiro 1..65 536 + `untilStopped`) e `render.job.stop`.
 * Valores literais do contrato, sem passar pelo código que os calcula.
 */

import { describe, expect, it } from 'vitest';
import { RENDER_MAX_STILL_SAMPLES } from './renderProtocol.ts';
import { validateMessageShape } from './renderProtocolMessages.ts';
import { validateOutputSpec } from './renderProtocolValidators.ts';

const output = (samples: number, untilStopped?: boolean) => ({
  dir: '/tmp/render',
  basename: 'captura',
  width: 1920,
  height: 1080,
  formats: ['png'],
  samples,
  ...(untilStopped === undefined ? {} : { untilStopped }),
  alpha: false,
  layers: [],
  layerFormat: 'exr',
  objectIdMap: false,
});

describe('W35a — amostras do output', () => {
  it('aceita o enum antigo e qualquer inteiro de 1 a 65 536', () => {
    for (const samples of [0, 1, 16, 32, 64, 128, 256, 1_000, 65_536]) {
      expect(validateOutputSpec(output(samples)), `samples ${samples}`).toEqual([]);
    }
    expect(RENDER_MAX_STILL_SAMPLES).toBe(65_536);
  });

  it('recusa 65 537 e amostras negativas/fração', () => {
    expect(validateOutputSpec(output(65_537))[0]?.field).toBe('output.samples');
    expect(validateOutputSpec(output(-1))[0]?.field).toBe('output.samples');
    expect(validateOutputSpec(output(1.5))[0]?.field).toBe('output.samples');
  });

  it('`untilStopped` é aditivo e booleano', () => {
    expect(validateOutputSpec(output(1, true))).toEqual([]);
    expect(validateOutputSpec(output(64, false))).toEqual([]);
    expect(validateOutputSpec({ ...output(64), untilStopped: 'sim' })[0]?.field).toBe('output.untilStopped');
  });
});

describe('W35a — render.job.stop', () => {
  it('aceita jobId válido e recusa inválido', () => {
    expect(validateMessageShape('render.job.stop', { t: 'render.job.stop', seq: 1, jobId: 'still-1' }, 'desktop')).toEqual([]);
    expect(validateMessageShape('render.job.stop', { t: 'render.job.stop', seq: 1, jobId: 'id com espaço' }, 'desktop')[0]?.field).toBe('jobId');
  });
});
