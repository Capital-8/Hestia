/**
 * W20e — `lens` no fio do protocolo (`render.settings.set`/jobs).
 *
 * Prova os três pontos que o Rust espelha: validador sem clamp com `invalid_settings`, forma
 * limpa materializando os defaults dentro de `lens`, e `settingsHash` antigo preservado quando o
 * campo está ausente.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderSettingsHash } from './renderHash.ts';
import { cleanRenderSettings } from './renderProtocolShape.ts';
import { validateRenderSettings } from './renderProtocolValidators.ts';

const raw = JSON.parse(
  readFileSync(new URL('../../../tests/render/contract/fixtures/settings.default.json', import.meta.url), 'utf8'),
) as Record<string, unknown> & { $schema?: string };
const { $schema: _schema, ...settings } = raw;

/** Hash do settings sem `lens` (vetor canônico T-V1-007). */
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

const withLens = (lens: unknown): Record<string, unknown> => ({ ...settings, lens });

describe('W20e — settingsHash retrocompatível no fio', () => {
  it('sem `lens` a forma limpa não ganha o bloco e o hash é o de ouro', () => {
    const clean = cleanRenderSettings(settings);
    expect(clean).not.toHaveProperty('lens');
    expect(renderSettingsHash(clean)).toBe(LEGACY_HASH);
    expect(validateRenderSettings(settings)).toEqual([]);
  });

  it('com `lens` parcial a forma limpa materializa os defaults do Rust e o hash muda', () => {
    const clean = cleanRenderSettings(withLens({ dofEnabled: true }));
    expect(clean.lens).toEqual({ dofEnabled: true, focusDistance: 10, aperture: 5.6, motionBlur: 0 });
    expect(JSON.stringify(clean)).toContain('"lens":{"dofEnabled":true,"focusDistance":10,"aperture":5.6,"motionBlur":0}');
    const hash = renderSettingsHash(clean);
    expect(hash).not.toBe(LEGACY_HASH);
    expect(renderSettingsHash(clean)).toBe(hash);
    expect(validateRenderSettings(withLens({ dofEnabled: true }))).toEqual([]);
  });
});

describe('W20e — validador da lente (sem clamp)', () => {
  it('aceita os extremos literais da faixa', () => {
    for (const lens of [
      { dofEnabled: false, focusDistance: 0, aperture: 1, motionBlur: 0 },
      { dofEnabled: true, focusDistance: 0.1, aperture: 32, motionBlur: 1 },
      { dofEnabled: true, focusDistance: 1000, aperture: 5.6, motionBlur: 0.35 },
    ]) {
      expect(validateRenderSettings(withLens(lens))).toEqual([]);
    }
  });

  it('recusa fora da faixa com `invalid_settings` e o campo exato', () => {
    const issues = validateRenderSettings(withLens({ dofEnabled: true, focusDistance: 0.05, aperture: 32.5, motionBlur: 1.5 }));
    expect(issues.map((issue) => [issue.code, issue.field])).toEqual([
      ['invalid_settings', 'lens.focusDistance'],
      ['invalid_settings', 'lens.aperture'],
      ['invalid_settings', 'lens.motionBlur'],
    ]);
  });

  it('recusa `lens` que não é objeto e `dofEnabled` não booleano', () => {
    expect(validateRenderSettings(withLens('ligado')).map((issue) => issue.field)).toEqual(['lens']);
    const lens = { dofEnabled: 1, focusDistance: 10, aperture: 5.6, motionBlur: 0 };
    expect(validateRenderSettings(withLens(lens)).map((issue) => issue.field)).toEqual(['lens.dofEnabled']);
  });
});
