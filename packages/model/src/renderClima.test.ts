/**
 * W28-N5 — clima automático das nuvens (`atmosphere.clouds.auto`).
 *
 * Prova o contrato aditivo no modelo: ausente/false preserva o `settingsHash` de ouro, `true` entra
 * no fio (e só o `true`), leitura tolerante normaliza o booleano e a escrita mescla sem perder os
 * demais campos das nuvens.
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENDER_CLOUDS,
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

/** Hash do settings projetado sem `auto` (vetor canônico T-V1-007, não muda com o campo aditivo). */
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

const projectWithClouds = (clouds: Record<string, unknown>) => {
  const base = createEmptyProject();
  const seeded = seedRender(base, HOST);
  return { ...base, render: { ...seeded, atmosphere: { ...seeded.atmosphere, clouds } } } as unknown as Project;
};

describe('W28-N5 — defaults do clima automático', () => {
  it('padrão é desligado e as faixas manuais seguem as mesmas', () => {
    expect(DEFAULT_RENDER_CLOUDS).toEqual({
      auto: false,
      density: 0.4,
      variety: 0.5,
      cirrus: 0.3,
      contrails: 0,
      baseHeight: 1200,
      thickness: 800,
      offsetX: 0,
      offsetZ: 0,
    });
  });
});

describe('W28-N5 — retrocompatibilidade do settingsHash', () => {
  it('projeto sem `auto` projeta sem o campo e mantém o hash de ouro', () => {
    const settings = renderSettingsOf(createEmptyProject(), {}, HOST);
    expect(settings.atmosphere.clouds.auto).toBeUndefined();
    expect(canonicalJson(settings)).not.toContain('"clouds":{"auto"');
    expect(renderSettingsHash(settings)).toBe(LEGACY_HASH);
  });

  it('`auto: false` também fica fora do fio e do hash', () => {
    const settings = renderSettingsOf(projectWithClouds({ ...DEFAULT_RENDER_CLOUDS, auto: false }), {}, HOST);
    expect(settings.atmosphere.clouds.auto).toBeUndefined();
    expect(renderSettingsHash(settings)).toBe(LEGACY_HASH);
  });

  it('`auto: true` entra no fio em ordem canônica e muda o hash de forma determinística', () => {
    const settings = renderSettingsOf(projectWithClouds({ ...DEFAULT_RENDER_CLOUDS, auto: true }), {}, HOST);
    expect(settings.atmosphere.clouds.auto).toBe(true);
    expect(canonicalJson(settings)).toContain('"clouds":{"auto":true,"baseHeight":1200');
    const hash = renderSettingsHash(settings);
    expect(hash).not.toBe(LEGACY_HASH);
    expect(renderSettingsHash(settings)).toBe(hash);
  });
});

describe('W28-N5 — leitura tolerante e escrita', () => {
  it('`auto` ausente vira false na leitura do arquivo', () => {
    const render = normalizeRenderBlock({ version: 1 }, createEmptyProject(), HOST).render;
    expect(render.atmosphere.clouds.auto).toBe(false);
  });

  it('`auto` não booleano vira false com aviso, sem clamp', () => {
    const normalized = normalizeRenderBlock(
      { version: 1, atmosphere: { clouds: { auto: 'ligado' } } },
      createEmptyProject(),
      HOST,
    );
    expect(normalized.render.atmosphere.clouds.auto).toBe(false);
    expect(normalized.invalid).toContain('render.atmosphere.clouds.auto');
    const project = projectWithClouds({ auto: 'ligado' });
    expect(renderIssues(project, HOST).map((issue) => issue.code)).toContain('render-field-invalid');
  });

  it('a escrita grava e mescla o `auto` sem perder os demais campos', () => {
    const project = createEmptyProject();
    applyRender(project, { atmosphere: { clouds: { auto: true, density: 0.7 } } });
    expect(project.render?.atmosphere.clouds).toMatchObject({ auto: true, density: 0.7, variety: 0.5 });
    expect(renderSettingsOf(project, {}, HOST).atmosphere.clouds.auto).toBe(true);
    applyRender(project, { atmosphere: { clouds: { auto: false } } });
    expect(renderOf(project, HOST).atmosphere.clouds.auto).toBe(false);
    expect(renderSettingsOf(project, {}, HOST).atmosphere.clouds.auto).toBeUndefined();
  });
});
