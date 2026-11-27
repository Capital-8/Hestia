/**
 * W59 — raios de sol volumétricos (`atmosphere.volumetric`) no modelo do projeto.
 *
 * Prova o contrato aditivo: projeto/settings sem o bloco continuam com o `settingsHash` de ouro e o
 * comportamento da W58 (ligado, intensidade 0,5); com o bloco, ele é normalizado sem clamp, entra
 * completo no fio e muda o hash de forma determinística.
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENDER_VOLUMETRIC,
  RENDER_VOLUMETRIC_LIMITS,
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

/** Hash do settings projetado sem `volumetric` (vetor canônico T-V1-007, não muda com o campo aditivo). */
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

const projectWithVolumetric = (volumetric: Record<string, unknown>): Project => {
  const base = createEmptyProject();
  const seeded = seedRender(base, HOST);
  return {
    ...base,
    render: { ...seeded, atmosphere: { ...seeded.atmosphere, volumetric } },
  } as unknown as Project;
};

describe('W59 — defaults e faixas dos raios de sol', () => {
  it('defaults literais: ligado e intensidade 0,5 (densidade padrão da W58)', () => {
    expect(DEFAULT_RENDER_VOLUMETRIC).toEqual({ enabled: true, intensity: 0.5 });
    expect(RENDER_VOLUMETRIC_LIMITS).toEqual({ intensityMin: 0, intensityMax: 1 });
  });
});

describe('W59 — retrocompatibilidade do settingsHash', () => {
  it('projeto sem `volumetric` projeta sem o bloco e mantém o hash de ouro', () => {
    const settings = renderSettingsOf(createEmptyProject(), {}, HOST);
    expect(settings.atmosphere.volumetric).toBeUndefined();
    expect(canonicalJson(settings)).not.toContain('"volumetric"');
    expect(renderSettingsHash(settings)).toBe(LEGACY_HASH);
  });

  it('projeto com `volumetric` projeta o bloco completo, em ordem canônica, e muda o hash', () => {
    const settings = renderSettingsOf(projectWithVolumetric({ enabled: true, intensity: 0.25 }), {}, HOST);
    expect(settings.atmosphere.volumetric).toEqual({ enabled: true, intensity: 0.25 });
    expect(canonicalJson(settings)).toContain('"volumetric":{"enabled":true,"intensity":0.25}');
    const hash = renderSettingsHash(settings);
    expect(hash).not.toBe(LEGACY_HASH);
    expect(renderSettingsHash(settings)).toBe(hash);
  });

  it('bloco parcial no arquivo herda os defaults do schema (leitura tolerante)', () => {
    const render = normalizeRenderBlock({ version: 1, atmosphere: { volumetric: { intensity: 0.75 } } }, createEmptyProject(), HOST).render;
    expect(render.atmosphere.volumetric).toEqual({ enabled: true, intensity: 0.75 });
    const project = projectWithVolumetric({ enabled: false });
    expect(renderSettingsOf(project, {}, HOST).atmosphere.volumetric).toEqual({ enabled: false, intensity: 0.5 });
  });

  it('`intensity = 0` é válido (desliga o passe) e entra no fio', () => {
    const settings = renderSettingsOf(projectWithVolumetric({ enabled: true, intensity: 0 }), {}, HOST);
    expect(settings.atmosphere.volumetric).toEqual({ enabled: true, intensity: 0 });
    expect(canonicalJson(settings)).toContain('"volumetric":{"enabled":true,"intensity":0}');
    expect(renderSettingsHash(settings)).not.toBe(LEGACY_HASH);
  });

  it('volumétrico inválido vira default e entra em `invalid`, sem clamp', () => {
    const normalized = normalizeRenderBlock(
      { version: 1, atmosphere: { volumetric: { enabled: 'sim', intensity: 1.5 } } },
      createEmptyProject(),
      HOST,
    );
    expect(normalized.render.atmosphere.volumetric).toEqual({ enabled: true, intensity: 0.5 });
    expect(normalized.invalid).toEqual([
      'render.atmosphere.volumetric.enabled',
      'render.atmosphere.volumetric.intensity',
    ]);
    const project = projectWithVolumetric({ intensity: 1.5 });
    expect(renderIssues(project, HOST).map((issue) => issue.code)).toContain('render-field-invalid');
  });

  it('a projeção do fio leva só os campos conhecidos do bloco', () => {
    const project = projectWithVolumetric({ enabled: true, futuro: 7 });
    expect(renderSettingsOf(project, {}, HOST).atmosphere.volumetric).toEqual({ enabled: true, intensity: 0.5 });
    // O cru preserva o desconhecido (regra do arquivo), o fio não.
    expect(renderOf(project, HOST).atmosphere.volumetric).toMatchObject({ futuro: 7 });
  });

  it('a escrita (`applyRender`) grava e mescla o bloco sem perder os demais campos', () => {
    const project = createEmptyProject();
    applyRender(project, { atmosphere: { volumetric: { ...DEFAULT_RENDER_VOLUMETRIC, enabled: false } } });
    expect(project.render?.atmosphere.volumetric).toEqual({ enabled: false, intensity: 0.5 });
    applyRender(project, { atmosphere: { volumetric: { intensity: 0.25 } } });
    expect(project.render?.atmosphere.volumetric).toEqual({ enabled: false, intensity: 0.25 });
  });
});
