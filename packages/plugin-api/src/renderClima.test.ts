/**
 * W28-N5 — `atmosphere.clouds.auto` no fio do protocolo (`render.settings.set`/jobs).
 *
 * Espelha o Rust: validador recusa não booleano com `invalid_settings`, a forma limpa não materializa
 * `false` (hash antigo preservado) e `true` entra no JSON canônico.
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

/** Hash do settings sem `auto` (vetor canônico T-V1-007). */
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

const withClouds = (clouds: Record<string, unknown>): Record<string, unknown> => ({
  ...settings,
  atmosphere: { ...(settings.atmosphere as Record<string, unknown>), clouds },
});

const baseClouds = (settings.atmosphere as Record<string, unknown>).clouds as Record<string, unknown>;

describe('W28-N5 — settingsHash retrocompatível no fio', () => {
  it('sem `auto` a forma limpa não ganha o campo e o hash é o de ouro', () => {
    const clean = cleanRenderSettings(settings);
    expect((clean.atmosphere as Record<string, unknown>).clouds).not.toHaveProperty('auto');
    expect(renderSettingsHash(clean)).toBe(LEGACY_HASH);
    expect(validateRenderSettings(settings)).toEqual([]);
  });

  it('`auto: false` é omitido da forma limpa (mesmo hash)', () => {
    const clean = cleanRenderSettings(withClouds({ ...baseClouds, auto: false }));
    expect((clean.atmosphere as Record<string, unknown>).clouds).not.toHaveProperty('auto');
    expect(renderSettingsHash(clean)).toBe(LEGACY_HASH);
  });

  it('`auto: true` entra no fio e muda o hash', () => {
    const clean = cleanRenderSettings(withClouds({ ...baseClouds, auto: true }));
    expect((clean.atmosphere as Record<string, unknown>).clouds).toMatchObject({ auto: true });
    expect(JSON.stringify((clean.atmosphere as Record<string, unknown>).clouds)).toContain('"auto":true');
    expect(renderSettingsHash(clean)).not.toBe(LEGACY_HASH);
  });
});

describe('W28-N5 — validador do clima automático', () => {
  it('aceita ausente, false e true', () => {
    expect(validateRenderSettings(settings)).toEqual([]);
    expect(validateRenderSettings(withClouds({ ...baseClouds, auto: false }))).toEqual([]);
    expect(validateRenderSettings(withClouds({ ...baseClouds, auto: true }))).toEqual([]);
  });

  it('recusa não booleano com o campo exato e `invalid_settings`', () => {
    for (const auto of ['ligado', 1, null]) {
      const issues = validateRenderSettings(withClouds({ ...baseClouds, auto }));
      expect(issues.map((issue) => [issue.code, issue.field])).toContainEqual([
        'invalid_settings',
        'atmosphere.clouds.auto',
      ]);
    }
  });
});
