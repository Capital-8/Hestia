/**
 * G-materiais — `textures` global e `textureMapping.variation` no fio do protocolo.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderSettingsHash } from './renderHash.ts';
import { cleanRenderSettings } from './renderProtocolShape.ts';
import { validateRenderSettings } from './renderProtocolValidators.ts';
import { validateSceneMaterial133, type SceneMaterial } from './index.ts';

const raw = JSON.parse(
  readFileSync(new URL('../../../tests/render/contract/fixtures/settings.default.json', import.meta.url), 'utf8'),
) as Record<string, unknown> & { $schema?: string };
const { $schema: _schema, ...settings } = raw;

const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';
const withTextures = (textures: unknown): Record<string, unknown> => ({ ...settings, textures });

describe('G-materiais — settingsHash retrocompatível e validação de textures no fio', () => {
  it('sem `textures` a forma limpa não ganha o campo e preserva o hash legado', () => {
    const clean = cleanRenderSettings(settings);
    expect(clean).not.toHaveProperty('textures');
    expect(renderSettingsHash(clean)).toBe(LEGACY_HASH);
    expect(validateRenderSettings(settings)).toEqual([]);
  });

  it('com `textures` parcial materializa os defaults do Rust e valida faixas 0..2', () => {
    const clean = cleanRenderSettings(withTextures({ antiTiling: true }));
    expect(clean.textures).toEqual({ normalStrength: 1, antiTiling: true });
    expect(renderSettingsHash(clean)).not.toBe(LEGACY_HASH);
    expect(validateRenderSettings(withTextures({ normalStrength: 0, antiTiling: false }))).toEqual([]);
    expect(validateRenderSettings(withTextures({ normalStrength: 2, antiTiling: true }))).toEqual([]);
  });

  it('recusa fora da faixa e tipo inválido com `invalid_settings`', () => {
    expect(validateRenderSettings(withTextures('ligado')).map((i) => i.field)).toEqual(['textures']);
    const issues = validateRenderSettings(withTextures({ normalStrength: 2.5, antiTiling: 1 }));
    expect(issues.map((i) => [i.code, i.field])).toEqual([
      ['invalid_settings', 'textures.normalStrength'],
      ['invalid_settings', 'textures.antiTiling'],
    ]);
  });

  it('valida `textureMapping.variation` opcional por material', () => {
    const base: SceneMaterial = {
      id: 'm1',
      name: 'Madeira',
      color: '#ffffff',
      gloss: 0.4,
      opacity: 1,
      textureMapping: { scaleMeters: 1.2, rotationDeg: 0, offsetMeters: [0, 0], repeat: true, variation: true },
    };
    expect(validateSceneMaterial133(base)).toEqual([]);
    const invalid = { ...base, textureMapping: { ...base.textureMapping, variation: 'sim' } } as unknown as SceneMaterial;
    expect(validateSceneMaterial133(invalid).map((i) => i.field)).toEqual(['materials.textureMapping.variation']);
  });
});
