/**
 * W16b — bloom e temperatura de cor no painel Câmera (só CPU).
 *
 * O renderer já consome `grade.bloom` e `grade.colorTemperature(+Strength)`; o teste prova o patch
 * exato (`{ atmosphere: { grade: { bloom } } }`), os limites literais de `limits.ts`, o padrão do
 * schema, o reset de seção e o markup da seção (`react-dom/server`, ambiente `node`, sem DOM).
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_RENDER_ATMOSPHERE,
  DEFAULT_RENDER_GRADE,
  DEFAULT_RENDER_GROUND,
  DEFAULT_RENDER_LENS,
  DEFAULT_RENDER_SHADOWS,
} from '@hestia/model';
import { CameraSection } from './CameraSection.tsx';
import { GRADE_LIMITS, decimalProblem } from './limits.ts';
import { atmospherePatch, changedInProjectSection, sectionResetPatch } from './projectSettings.ts';

const markupOf = (advanced: boolean): string =>
  renderToStaticMarkup(
    createElement(CameraSection, {
      atmosphere: DEFAULT_RENDER_ATMOSPHERE,
      lens: DEFAULT_RENDER_LENS,
      advanced,
      onCommit: vi.fn(),
    }),
  );

describe('W16b — commit de bloom e temperatura de cor', () => {
  it('bloom gera só `{ atmosphere: { grade: { bloom } } }`, com os limites aceitos', () => {
    expect(atmospherePatch({ grade: { bloom: 0.35 } })).toEqual({ atmosphere: { grade: { bloom: 0.35 } } });
    expect(atmospherePatch({ grade: { bloom: 0 } })).toEqual({ atmosphere: { grade: { bloom: 0 } } });
    expect(atmospherePatch({ grade: { bloom: 1 } })).toEqual({ atmosphere: { grade: { bloom: 1 } } });
  });

  it('temperatura de cor grava kelvin e força em chaves separadas', () => {
    expect(atmospherePatch({ grade: { colorTemperature: 8000 } })).toEqual({
      atmosphere: { grade: { colorTemperature: 8000 } },
    });
    expect(atmospherePatch({ grade: { colorTemperatureStrength: 0.5 } })).toEqual({
      atmosphere: { grade: { colorTemperatureStrength: 0.5 } },
    });
  });

  it('limites literais: bloom e força em [0,1], temperatura em [2000,12000] K', () => {
    expect(GRADE_LIMITS.bloomMin).toBe(0);
    expect(GRADE_LIMITS.bloomMax).toBe(1);
    expect(GRADE_LIMITS.temperatureMin).toBe(2000);
    expect(GRADE_LIMITS.temperatureMax).toBe(12000);
    expect(decimalProblem('0', 0, 1, 'Bloom').value).toBe(0);
    expect(decimalProblem('1', 0, 1, 'Bloom').value).toBe(1);
    expect(decimalProblem('0,35', 0, 1, 'Bloom').value).toBe(0.35);
    expect(decimalProblem('1,2', 0, 1, 'Bloom').value).toBeNull();
    expect(decimalProblem('-0,1', 0, 1, 'Bloom').value).toBeNull();
    expect(decimalProblem('2000', 2000, 12000, 'Temperatura de cor').value).toBe(2000);
    expect(decimalProblem('12000', 2000, 12000, 'Temperatura de cor').value).toBe(12000);
    expect(decimalProblem('1999', 2000, 12000, 'Temperatura de cor').value).toBeNull();
    expect(decimalProblem('12001', 2000, 12000, 'Temperatura de cor').value).toBeNull();
    expect(decimalProblem('1,01', 0, 1, 'Intensidade da temperatura').value).toBeNull();
  });

  it('restaurar padrão volta ao `DEFAULT_RENDER_GRADE` literal', () => {
    expect(DEFAULT_RENDER_GRADE.bloom).toBe(0.1);
    expect(DEFAULT_RENDER_GRADE.colorTemperature).toBe(6500);
    expect(DEFAULT_RENDER_GRADE.colorTemperatureStrength).toBe(0);
    expect(sectionResetPatch('camera')).toEqual({
      atmosphere: {
        exposure: { auto: true, mode: 'auto', ev: 0 },
        grade: { saturation: 1, vignette: 0, bloom: 0.1, colorTemperature: 6500, colorTemperatureStrength: 0 },
      },
      lens: { dofEnabled: false, focusDistance: 10, aperture: 5.6, motionBlur: 0 },
    });
  });

  it('o reset de seção conta bloom e temperatura como campos alterados', () => {
    const slice = {
      shadows: { ...DEFAULT_RENDER_SHADOWS },
      ground: { ...DEFAULT_RENDER_GROUND },
      atmosphere: {
        ...DEFAULT_RENDER_ATMOSPHERE,
        grade: { ...DEFAULT_RENDER_GRADE, bloom: 0.6, colorTemperatureStrength: 0.4 },
      },
    };
    expect(changedInProjectSection(slice, 'camera')).toBe(2);
    expect(changedInProjectSection({ ...slice, atmosphere: DEFAULT_RENDER_ATMOSPHERE }, 'camera')).toBe(0);
  });
});

describe('W52 — seletor de modo de exposição', () => {
  it('mostra auto, interior e manual e grava o par auto/mode', () => {
    const markup = markupOf(false);
    expect(markup).toContain('data-field="rp-exposure-mode"');
    for (const label of ['Automática', 'Interior', 'Manual']) expect(markup).toContain(`>${label}</option>`);
    expect(atmospherePatch({ exposure: { auto: true, mode: 'interior' } })).toEqual({
      atmosphere: { exposure: { auto: true, mode: 'interior' } },
    });
    expect(atmospherePatch({ exposure: { auto: false, mode: 'manual' } })).toEqual({
      atmosphere: { exposure: { auto: false, mode: 'manual' } },
    });
  });
});

describe('W16b — seção Câmera ativa bloom e temperatura', () => {
  it('Avançado mostra os três campos habilitados, com reset próprio', () => {
    const markup = markupOf(true);
    for (const id of ['rp-grade-bloom', 'rp-grade-temperature', 'rp-grade-temperature-strength']) {
      expect(markup).toContain(`data-field="${id}"`);
      expect(markup).not.toMatch(new RegExp(`id="${id}"[^>]*disabled`));
    }
    expect(markup).toContain('aria-label="Restaurar Bloom"');
    expect(markup).toContain('aria-label="Restaurar Temperatura de cor"');
    expect(markup).toContain('<span class="rp-scope">projeto</span>');
  });

  it('Básico não revela os campos de grade', () => {
    const markup = markupOf(false);
    expect(markup).not.toContain('rp-grade-bloom');
    expect(markup).not.toContain('rp-grade-temperature');
  });
});
