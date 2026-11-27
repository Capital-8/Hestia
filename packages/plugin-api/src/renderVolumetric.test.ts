/**
 * W59 — `atmosphere.volumetric` no fio do protocolo (`render.settings.set`/jobs).
 *
 * Espelha o Rust: bloco ausente não entra na forma limpa (hash antigo preservado), bloco presente
 * materializa os defaults do `serde` (ligado, 0,5) e o validador recusa tipo/faixa com
 * `invalid_settings`.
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

/** Hash do settings sem `volumetric` (vetor canônico T-V1-007). */
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

const withVolumetric = (volumetric: unknown): Record<string, unknown> => ({
  ...settings,
  atmosphere: { ...(settings.atmosphere as Record<string, unknown>), volumetric },
});

const cleanVolumetric = (value: unknown): unknown =>
  ((cleanRenderSettings(value).atmosphere as Record<string, unknown>) ?? {}).volumetric;

describe('W59 — settingsHash retrocompatível no fio', () => {
  it('sem `volumetric` a forma limpa não ganha o campo e o hash é o de ouro', () => {
    const clean = cleanRenderSettings(settings);
    expect((clean.atmosphere as Record<string, unknown>)).not.toHaveProperty('volumetric');
    expect(renderSettingsHash(clean)).toBe(LEGACY_HASH);
    expect(validateRenderSettings(settings)).toEqual([]);
  });

  it('bloco vazio materializa ligado e 0,5 e muda o hash', () => {
    const clean = cleanRenderSettings(withVolumetric({}));
    expect(cleanVolumetric(clean)).toEqual({ enabled: true, intensity: 0.5 });
    expect(JSON.stringify(cleanVolumetric(clean))).toContain('"enabled":true');
    expect(renderSettingsHash(clean)).not.toBe(LEGACY_HASH);
  });

  it('bloco parcial preserva o valor e completa o que falta', () => {
    expect(cleanVolumetric(cleanRenderSettings(withVolumetric({ intensity: 0 })))).toEqual({ enabled: true, intensity: 0 });
    expect(cleanVolumetric(cleanRenderSettings(withVolumetric({ enabled: false })))).toEqual({ enabled: false, intensity: 0.5 });
  });
});

describe('W59 — validador dos raios de sol', () => {
  it('aceita ausente e o bloco completo nos extremos', () => {
    expect(validateRenderSettings(settings)).toEqual([]);
    expect(validateRenderSettings(withVolumetric({ enabled: true, intensity: 0 }))).toEqual([]);
    expect(validateRenderSettings(withVolumetric({ enabled: false, intensity: 1 }))).toEqual([]);
  });

  it('recusa não objeto, `enabled` não booleano e intensidade fora de 0…1', () => {
    expect(validateRenderSettings(withVolumetric('ligado')).map((issue) => issue.field)).toContain('atmosphere.volumetric');
    expect(validateRenderSettings(withVolumetric({ enabled: 1, intensity: 0.5 })).map((issue) => issue.field)).toContain(
      'atmosphere.volumetric.enabled',
    );
    for (const intensity of [-0.1, 1.5, Number.NaN]) {
      const issues = validateRenderSettings(withVolumetric({ enabled: true, intensity }));
      expect(issues.map((issue) => [issue.code, issue.field])).toContainEqual([
        'invalid_settings',
        'atmosphere.volumetric.intensity',
      ]);
    }
  });
});
