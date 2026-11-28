/**
 * G-materiais — `textures` global no modelo do projeto e retrocompatibilidade do hash.
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENDER_TEXTURES,
  RENDER_TEXTURES_LIMITS,
  type Project,
  applyRender,
  canonicalJson,
  createEmptyProject,
  normalizeRenderBlock,
  renderIssues,
  renderOf,
  renderSettingsHash,
  renderSettingsOf,
  seedRender,
} from './index.ts';

const HOST = { date: '2026-03-21', timeZone: -3, latitude: -23.55, longitude: -46.63 } as const;
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

const projectWithTextures = (textures: Record<string, unknown>) => {
  const base = createEmptyProject();
  const seeded = seedRender(base, HOST);
  return { ...base, render: { ...seeded, textures } } as unknown as Project;
};

describe('G-materiais — defaults e retrocompatibilidade de settings.textures', () => {
  it('defaults literais: normalStrength = 1, antiTiling = false, limites 0..2', () => {
    expect(DEFAULT_RENDER_TEXTURES).toEqual({ normalStrength: 1, antiTiling: false });
    expect(RENDER_TEXTURES_LIMITS).toEqual({ normalStrengthMin: 0, normalStrengthMax: 2 });
  });

  it('projeto sem `textures` projeta sem o bloco e mantém o hash legado', () => {
    const settings = renderSettingsOf(createEmptyProject(), {}, HOST);
    expect(settings.textures).toBeUndefined();
    expect(canonicalJson(settings)).not.toContain('"textures":{');
    expect(renderSettingsHash(settings)).toBe(LEGACY_HASH);
  });

  it('projeto com `textures` parcial completa defaults e muda o hash em ordem canônica', () => {
    const settings = renderSettingsOf(projectWithTextures({ antiTiling: true }), {}, HOST);
    expect(settings.textures).toEqual({ normalStrength: 1, antiTiling: true });
    expect(canonicalJson(settings)).toContain('"textures":{"antiTiling":true,"normalStrength":1}');
    expect(renderSettingsHash(settings)).not.toBe(LEGACY_HASH);
  });

  it('`textures` inválido volta ao padrão e entra em `invalid` sem clamp', () => {
    const normalized = normalizeRenderBlock(
      { version: 1, textures: { normalStrength: 3, antiTiling: 'sim' } },
      createEmptyProject(),
      HOST,
    );
    expect(normalized.render.textures).toEqual(DEFAULT_RENDER_TEXTURES);
    expect(normalized.invalid).toEqual(['render.textures.normalStrength', 'render.textures.antiTiling']);
    const p = projectWithTextures({ normalStrength: -0.1 });
    expect(renderIssues(p, HOST).map((issue) => issue.code)).toContain('render-field-invalid');
  });

  it('projeção do fio descarta campos desconhecidos e applyRender mescla sem perder os demais', () => {
    const project = projectWithTextures({ normalStrength: 1.5, futuro: 9 });
    expect(renderSettingsOf(project as never, {}, HOST).textures).toEqual({ normalStrength: 1.5, antiTiling: false });
    expect(renderOf(project as never, HOST).textures).toMatchObject({ futuro: 9 });

    const clean = createEmptyProject();
    applyRender(clean, { textures: { normalStrength: 1.4, antiTiling: false } });
    applyRender(clean, { textures: { antiTiling: true } });
    expect(clean.render?.textures).toEqual({ normalStrength: 1.4, antiTiling: true });
  });
});
