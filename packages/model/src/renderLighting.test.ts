/**
 * W68 — iluminação geral da cena (`render.lighting`) no modelo do projeto.
 *
 * Prova o contrato aditivo: projeto/settings sem o bloco mantêm o `settingsHash` de ouro e o render
 * anterior; com o bloco, ele é normalizado sem clamp, entra completo no fio e muda o hash de forma
 * determinística. As faixas e os padrões são literais da ficha W68.
 */

import { describe, expect, it } from 'vitest';
import {
  DEFAULT_RENDER_LIGHTING,
  RENDER_LIGHTING_LIMITS,
  applyRender,
  canonicalJson,
  createEmptyProject,
  normalizeRenderBlock,
  renderIssues,
  renderOf,
  renderSettingsHash,
  renderSettingsOf,
  seedRender,
  type Project,
} from './index.ts';

const HOST = { date: '2026-03-21', timeZone: -3, latitude: -23.55, longitude: -46.63 } as const;

/** Hash do settings projetado sem `lighting` (vetor canônico T-V1-007, não muda com o campo aditivo). */
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

const projectWithLighting = (lighting: Record<string, unknown>): Project => {
  const base = createEmptyProject();
  const seeded = seedRender(base, HOST);
  return {
    ...base,
    render: { ...seeded, lighting },
  } as unknown as Project;
};

describe('W68 — defaults e faixas da iluminação geral', () => {
  it('defaults literais: tudo em 1 e artificiais ligadas', () => {
    expect(DEFAULT_RENDER_LIGHTING).toEqual({
      artificialIntensity: 1,
      artificialEnabled: true,
      giIntensity: 1,
      skyIntensity: 1,
      sunIntensity: 1,
    });
    expect(RENDER_LIGHTING_LIMITS).toEqual({
      artificialIntensityMin: 0,
      artificialIntensityMax: 4,
      giIntensityMin: 0,
      giIntensityMax: 2,
      skyIntensityMin: 0,
      skyIntensityMax: 2,
      sunIntensityMin: 0,
      sunIntensityMax: 2,
    });
  });
});

describe('W68 — retrocompatibilidade do settingsHash', () => {
  it('projeto sem `lighting` projeta sem o bloco e mantém o hash de ouro', () => {
    const settings = renderSettingsOf(createEmptyProject(), {}, HOST);
    expect(settings.lighting).toBeUndefined();
    expect(canonicalJson(settings)).not.toContain('"lighting"');
    expect(renderSettingsHash(settings)).toBe(LEGACY_HASH);
  });

  it('projeto com `lighting` projeta o bloco completo, em ordem canônica, e muda o hash', () => {
    const settings = renderSettingsOf(
      projectWithLighting({ artificialIntensity: 2, artificialEnabled: true, giIntensity: 0.5, skyIntensity: 1.5, sunIntensity: 0 }),
      {},
      HOST,
    );
    expect(settings.lighting).toEqual({
      artificialIntensity: 2,
      artificialEnabled: true,
      giIntensity: 0.5,
      skyIntensity: 1.5,
      sunIntensity: 0,
    });
    expect(canonicalJson(settings)).toContain(
      '"lighting":{"artificialEnabled":true,"artificialIntensity":2,"giIntensity":0.5,"skyIntensity":1.5,"sunIntensity":0}',
    );
    const hash = renderSettingsHash(settings);
    expect(hash).not.toBe(LEGACY_HASH);
    expect(renderSettingsHash(settings)).toBe(hash);
  });

  it('bloco parcial no arquivo herda os defaults do schema (leitura tolerante)', () => {
    const render = normalizeRenderBlock({ version: 1, lighting: { giIntensity: 1.5 } }, createEmptyProject(), HOST).render;
    expect(render.lighting).toEqual({ ...DEFAULT_RENDER_LIGHTING, giIntensity: 1.5 });
    expect(renderSettingsOf(projectWithLighting({ artificialEnabled: false }), {}, HOST).lighting).toEqual({
      ...DEFAULT_RENDER_LIGHTING,
      artificialEnabled: false,
    });
  });

  it('`0` apaga e `2` dobra: os extremos entram no fio sem clamp', () => {
    const settings = renderSettingsOf(
      projectWithLighting({ artificialIntensity: 0, giIntensity: 2, skyIntensity: 0, sunIntensity: 2 }),
      {},
      HOST,
    );
    expect(settings.lighting).toEqual({
      artificialIntensity: 0,
      artificialEnabled: true,
      giIntensity: 2,
      skyIntensity: 0,
      sunIntensity: 2,
    });
    expect(canonicalJson(settings)).toContain('"artificialIntensity":0');
    expect(canonicalJson(settings)).toContain('"giIntensity":2');
  });

  it('valores inválidos (fora da faixa, NaN, tipo errado) viram default e entram em `invalid`, sem clamp', () => {
    const normalized = normalizeRenderBlock(
      {
        version: 1,
        lighting: {
          artificialIntensity: 4.5,
          artificialEnabled: 'sim',
          giIntensity: Number.NaN,
          skyIntensity: -0.1,
          sunIntensity: 3,
        },
      },
      createEmptyProject(),
      HOST,
    );
    expect(normalized.render.lighting).toEqual(DEFAULT_RENDER_LIGHTING);
    expect(normalized.invalid).toEqual([
      'render.lighting.artificialIntensity',
      'render.lighting.artificialEnabled',
      'render.lighting.giIntensity',
      'render.lighting.skyIntensity',
      'render.lighting.sunIntensity',
    ]);
    expect(renderIssues(projectWithLighting({ giIntensity: 2.5 }), HOST).map((issue) => issue.code)).toContain(
      'render-field-invalid',
    );
  });

  it('a projeção do fio leva só os campos conhecidos do bloco', () => {
    const project = projectWithLighting({ giIntensity: 0.75, futuro: 7 });
    expect(renderSettingsOf(project, {}, HOST).lighting).toEqual({ ...DEFAULT_RENDER_LIGHTING, giIntensity: 0.75 });
    // O cru preserva o desconhecido (regra do arquivo), o fio não.
    expect(renderOf(project, HOST).lighting).toMatchObject({ futuro: 7 });
  });

  it('a escrita (`applyRender`) grava e mescla o bloco sem perder os demais campos', () => {
    const project = createEmptyProject();
    applyRender(project, { lighting: { artificialEnabled: false } });
    expect(project.render?.lighting).toEqual({ ...DEFAULT_RENDER_LIGHTING, artificialEnabled: false });
    applyRender(project, { lighting: { sunIntensity: 0.25 } });
    expect(project.render?.lighting).toEqual({ ...DEFAULT_RENDER_LIGHTING, artificialEnabled: false, sunIntensity: 0.25 });
  });

  it('lampBrightness e lampHalo são aditivos em lighting sem alterar o hash antigo quando ausentes', () => {
    const project = projectWithLighting({ lampBrightness: 2.5, lampHalo: 1.5 });
    const settings = renderSettingsOf(project, {}, HOST);
    expect(settings.lighting?.lampBrightness).toBe(2.5);
    expect(settings.lighting?.lampHalo).toBe(1.5);
    expect(renderSettingsHash(settings)).not.toBe(LEGACY_HASH);

    const invalid = normalizeRenderBlock({ version: 1, lighting: { lampBrightness: 8, lampHalo: -1 } }, createEmptyProject(), HOST);
    expect(invalid.invalid).toEqual(['render.lighting.lampBrightness', 'render.lighting.lampHalo']);
    expect(invalid.render.lighting?.lampBrightness).toBe(1);
    expect(invalid.render.lighting?.lampHalo).toBe(1);
  });
});
