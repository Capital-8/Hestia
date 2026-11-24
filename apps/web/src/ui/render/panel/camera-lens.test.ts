/**
 * W20e — DOF e motion blur na seção Câmera (só CPU, `react-dom/server`).
 *
 * Confere o patch exato (`{ lens: {...} }`), os limites literais, o reset da seção, a contagem de
 * campos alterados e as chaves de i18n nos sete idiomas.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_LENS,
  DEFAULT_RENDER_SHADOWS,
} from '@hestia/model';
import { CameraSection } from './CameraSection.tsx';
import { LENS_LIMITS, decimalProblem } from './limits.ts';
import { changedInProjectSection, lensPatch, sectionResetPatch } from './projectSettings.ts';
import { DE_RENDER, EN_RENDER, ES_RENDER, FR_RENDER, IT_RENDER, PL_RENDER, PT_RENDER } from '../../../editor/i18n/areas/render.ts';

const markupOf = (advanced: boolean, lens = DEFAULT_RENDER_LENS): string =>
  renderToStaticMarkup(
    createElement(CameraSection, {
      atmosphere: DEFAULT_RENDER_ATMOSPHERE,
      lens,
      advanced,
      onCommit: vi.fn(),
    }),
  );

const CAMERA_LENS_KEYS = [
  'render.camera.dof.label',
  'render.camera.dof.focus',
  'render.camera.dof.focus.hint',
  'render.camera.dof.aperture',
  'render.camera.dof.aperture.hint',
  'render.camera.motionBlur',
  'render.camera.motionBlur.hint',
  'render.undo.dof',
  'render.undo.resetDof',
  'render.undo.focusDistance',
  'render.undo.resetFocusDistance',
  'render.undo.aperture',
  'render.undo.resetAperture',
  'render.undo.motionBlur',
  'render.undo.resetMotionBlur',
] as const;

describe('W20e — patch e limites da lente', () => {
  it('lensPatch devolve só `{ lens }` (mesmo construtor puro do atmospherePatch)', () => {
    expect(lensPatch({ dofEnabled: true })).toEqual({ lens: { dofEnabled: true } });
    expect(lensPatch({ ...DEFAULT_RENDER_LENS, aperture: 2.8 })).toEqual({
      lens: { dofEnabled: false, focusDistance: 10, aperture: 2.8, motionBlur: 0 },
    });
  });

  it('limites literais: foco 0,1…1000 m, abertura 1…32 e motion blur 0…1', () => {
    expect(LENS_LIMITS).toEqual({
      focusDistanceMin: 0.1,
      focusDistanceMax: 1000,
      focusDistanceStep: 0.1,
      apertureMin: 1,
      apertureMax: 32,
      apertureStep: 0.1,
      motionBlurMin: 0,
      motionBlurMax: 1,
      motionBlurStep: 0.05,
    });
    expect(decimalProblem('0,1', 0.1, 1000, 'Distância de foco').value).toBe(0.1);
    expect(decimalProblem('1000', 0.1, 1000, 'Distância de foco').value).toBe(1000);
    expect(decimalProblem('0,05', 0.1, 1000, 'Distância de foco').value).toBeNull();
    expect(decimalProblem('1001', 0.1, 1000, 'Distância de foco').value).toBeNull();
    expect(decimalProblem('1', 1, 32, 'Abertura').value).toBe(1);
    expect(decimalProblem('32', 1, 32, 'Abertura').value).toBe(32);
    expect(decimalProblem('0,95', 1, 32, 'Abertura').value).toBeNull();
    expect(decimalProblem('32,5', 1, 32, 'Abertura').value).toBeNull();
    expect(decimalProblem('0', 0, 1, 'Motion blur').value).toBe(0);
    expect(decimalProblem('1', 0, 1, 'Motion blur').value).toBe(1);
    expect(decimalProblem('1,2', 0, 1, 'Motion blur').value).toBeNull();
  });
});

describe('W20e — reset e contagem da seção Câmera', () => {
  it('reset restaura a lente com os valores literais do default', () => {
    expect(DEFAULT_RENDER_LENS).toEqual({ dofEnabled: false, focusDistance: 10, aperture: 5.6, motionBlur: 0 });
    expect(sectionResetPatch('camera')).toMatchObject({ lens: { dofEnabled: false, focusDistance: 10, aperture: 5.6, motionBlur: 0 } });
  });

  it('conta cada campo da lente alterado (ausente = defaults)', () => {
    const slice = {
      shadows: { ...DEFAULT_RENDER_SHADOWS },
      ground: { ...DEFAULT_RENDER_GROUND },
      atmosphere: DEFAULT_RENDER_ATMOSPHERE,
      lens: { ...DEFAULT_RENDER_LENS, dofEnabled: true, aperture: 2.8 },
    };
    expect(changedInProjectSection(slice, 'camera')).toBe(2);
    expect(changedInProjectSection({ ...slice, lens: undefined }, 'camera')).toBe(0);
  });
});

describe('W20e — controles ativos na seção Câmera', () => {
  it('Avançado mostra DOF (liga/desliga, foco, abertura) e motion blur habilitados', () => {
    const markup = markupOf(true);
    for (const id of ['rp-dof-enabled', 'rp-dof-focus', 'rp-dof-aperture', 'rp-motion-blur']) {
      expect(markup).toContain(`data-field="${id}"`);
      expect(markup).not.toMatch(new RegExp(`id="${id}"[^>]*disabled`));
    }
    expect(markup).toContain('aria-label="Restaurar Profundidade de campo (DOF)"');
    expect(markup).toContain('aria-label="Restaurar Distância de foco"');
    expect(markup).toContain('aria-label="Restaurar Abertura"');
    expect(markup).toContain('aria-label="Restaurar Motion blur"');
    expect(markup).not.toContain('Profundidade de campo — F7.');
  });

  it('Básico continua sem os campos avançados', () => {
    const markup = markupOf(false);
    for (const id of ['rp-dof-enabled', 'rp-dof-focus', 'rp-dof-aperture', 'rp-motion-blur']) {
      expect(markup).not.toContain(id);
    }
  });
});

describe('W20e — i18n nos sete idiomas', () => {
  it('todas as chaves existem e têm texto em pt/en/es/de/fr/it/pl', () => {
    const dicts = [PT_RENDER, EN_RENDER, ES_RENDER, DE_RENDER, FR_RENDER, IT_RENDER, PL_RENDER];
    for (const dict of dicts) {
      for (const key of CAMERA_LENS_KEYS) expect(dict[key as keyof typeof PT_RENDER]).toBeTruthy();
    }
    expect(Object.keys(EN_RENDER)).toEqual(Object.keys(PT_RENDER));
  });
});
