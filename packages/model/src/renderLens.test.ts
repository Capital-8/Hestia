/**
 * W20e — lente de pós (`lens`: DOF + motion blur) no modelo do projeto.
 *
 * Prova o contrato aditivo: projeto/settings sem `lens` continuam com o `settingsHash` de ouro;
 * com `lens`, o bloco é normalizado (defaults do schema, sem clamp), entra completo no fio e muda o
 * hash de forma determinística.
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENDER_LENS,
  type Project,
  RENDER_LENS_LIMITS,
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

/** Hash do settings projetado sem `lens` (vetor canônico T-V1-007, não muda com o campo aditivo). */
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

const projectWithLens = (lens: Record<string, unknown>) => {
  const base = createEmptyProject();
  const seeded = seedRender(base, HOST);
  return { ...base, render: { ...seeded, lens } } as unknown as Project;
};

describe('W20e — defaults e faixas da lente', () => {
  it('defaults literais: DOF desligado, foco 10 m, f/5,6 e motion blur 0', () => {
    expect(DEFAULT_RENDER_LENS).toEqual({ dofEnabled: false, focusDistance: 10, aperture: 5.6, motionBlur: 0 });
    expect(RENDER_LENS_LIMITS).toEqual({
      focusDistanceMin: 0.1,
      focusDistanceMax: 1000,
      apertureMin: 1,
      apertureMax: 32,
      motionBlurMin: 0,
      motionBlurMax: 1,
    });
  });
});

describe('W20e — retrocompatibilidade do settingsHash', () => {
  it('projeto sem `lens` projeta sem o bloco e mantém o hash de ouro', () => {
    const settings = renderSettingsOf(createEmptyProject(), {}, HOST);
    expect(settings.lens).toBeUndefined();
    expect(canonicalJson(settings)).not.toContain('"lens"');
    expect(renderSettingsHash(settings)).toBe(LEGACY_HASH);
  });

  it('projeto com `lens` projeta o bloco completo, em ordem canônica, e muda o hash', () => {
    const settings = renderSettingsOf(projectWithLens({ dofEnabled: true, focusDistance: 4.25, aperture: 2.8, motionBlur: 0.35 }), {}, HOST);
    expect(settings.lens).toEqual({ dofEnabled: true, focusDistance: 4.25, aperture: 2.8, motionBlur: 0.35 });
    expect(canonicalJson(settings)).toContain('"lens":{"aperture":2.8,"dofEnabled":true,"focusDistance":4.25,"motionBlur":0.35}');
    const hash = renderSettingsHash(settings);
    expect(hash).not.toBe(LEGACY_HASH);
    expect(renderSettingsHash(settings)).toBe(hash);
  });

  it('lens parcial no arquivo herda os defaults do schema (leitura tolerante)', () => {
    const render = normalizeRenderBlock({ version: 1, lens: { dofEnabled: true } }, createEmptyProject(), HOST).render;
    expect(render.lens).toEqual({ dofEnabled: true, focusDistance: 10, aperture: 5.6, motionBlur: 0 });
    const project = { ...createEmptyProject(), render: { ...seedRender(createEmptyProject(), HOST), lens: {} } };
    expect(renderSettingsOf(project as never, {}, HOST).lens).toEqual(DEFAULT_RENDER_LENS);
  });

  it('lens inválido vira default e entra em `invalid`, sem clamp', () => {
    const normalized = normalizeRenderBlock(
      { version: 1, lens: { dofEnabled: 'sim', focusDistance: 0.05, aperture: 40, motionBlur: 1.5 } },
      createEmptyProject(),
      HOST,
    );
    expect(normalized.render.lens).toEqual(DEFAULT_RENDER_LENS);
    expect(normalized.invalid).toEqual([
      'render.lens.dofEnabled',
      'render.lens.focusDistance',
      'render.lens.aperture',
      'render.lens.motionBlur',
    ]);
    const project = { ...createEmptyProject(), render: { ...seedRender(createEmptyProject(), HOST), lens: { aperture: 40 } } } as never;
    expect(renderIssues(project, HOST).map((issue) => issue.code)).toContain('render-field-invalid');
  });

  it('`0` m de foco (automático) é aceito, e `0,1…1000` também', () => {
    for (const focusDistance of [0, 0.1, 1000]) {
      const render = normalizeRenderBlock({ version: 1, lens: { focusDistance } }, createEmptyProject(), HOST).render;
      expect(render.lens?.focusDistance).toBe(focusDistance);
    }
  });

  it('a projeção do fio leva só os campos conhecidos de `lens`', () => {
    const project = projectWithLens({ dofEnabled: true, futuro: 7 });
    const lens = renderSettingsOf(project as never, {}, HOST).lens;
    expect(lens).toEqual({ dofEnabled: true, focusDistance: 10, aperture: 5.6, motionBlur: 0 });
    // O cru preserva o desconhecido (regra do arquivo), o fio não.
    expect(renderOf(project as never, HOST).lens).toMatchObject({ futuro: 7 });
  });

  it('a escrita (`applyRender`) grava e mescla o `lens` sem perder os demais campos', () => {
    const project = createEmptyProject();
    applyRender(project, { lens: { ...DEFAULT_RENDER_LENS, dofEnabled: true } });
    expect(project.render?.lens).toEqual({ dofEnabled: true, focusDistance: 10, aperture: 5.6, motionBlur: 0 });
    applyRender(project, { lens: { aperture: 2.8 } });
    expect(project.render?.lens).toEqual({ dofEnabled: true, focusDistance: 10, aperture: 2.8, motionBlur: 0 });
    expect(renderSettingsOf(project, {}, HOST).lens).toEqual({ dofEnabled: true, focusDistance: 10, aperture: 2.8, motionBlur: 0 });
  });
});
