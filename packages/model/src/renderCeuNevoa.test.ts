/**
 * 0.2.9 — névoa e realce do céu em camadas (`atmosphere.clouds.haze/skyBoost`).
 *
 * Contrato aditivo: ausentes não entram no fio nem no hash; presentes entram no canônico; `undefined`
 * remove; fora de 0..1 é recusado na escrita.
 */

import { describe, expect, it } from 'vitest';
import {
  applyRender,
  canonicalJson,
  createEmptyProject,
  LAYERED_HAZE_DEFAULT,
  LAYERED_SKY_BOOST_DEFAULT,
  renderOf,
  renderSettingsHash,
  renderSettingsOf,
} from './index.ts';

const HOST = { date: '2026-03-21', timeZone: -3, latitude: -23.55, longitude: -46.63 } as const;
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

describe('0.2.9 — névoa e realce do céu', () => {
  it('projeto novo não tem os campos e mantém o hash de ouro', () => {
    const settings = renderSettingsOf(createEmptyProject(), {}, HOST);
    const clouds = settings.atmosphere.clouds as unknown as Record<string, unknown>;
    expect('haze' in clouds || 'skyBoost' in clouds).toBe(false);
    expect(renderSettingsHash(settings)).toBe(LEGACY_HASH);
  });

  it('padrões do céu em camadas: dia limpo e realce leve', () => {
    expect(LAYERED_HAZE_DEFAULT).toBe(0.2);
    expect(LAYERED_SKY_BOOST_DEFAULT).toBe(0.3);
  });

  it('a escrita grava, entra no fio e undefined remove', () => {
    const project = createEmptyProject();
    applyRender(project, { atmosphere: { clouds: { style: 'layered', haze: 0.1, skyBoost: 0.6 } } });
    const settings = renderSettingsOf(project, {}, HOST);
    expect(settings.atmosphere.clouds).toMatchObject({ haze: 0.1, skyBoost: 0.6 });
    expect(canonicalJson(settings)).toContain('"haze":0.1');
    expect(canonicalJson(settings)).toContain('"skyBoost":0.6');
    applyRender(project, { atmosphere: { clouds: { haze: undefined, skyBoost: undefined } } });
    const clouds = renderOf(project, HOST).atmosphere.clouds as unknown as Record<string, unknown>;
    expect('haze' in clouds || 'skyBoost' in clouds).toBe(false);
  });

  it('fora de 0..1 é recusado na escrita', () => {
    const project = createEmptyProject();
    expect(() => applyRender(project, { atmosphere: { clouds: { haze: 1.5 } } })).toThrow();
    expect(() => applyRender(project, { atmosphere: { clouds: { skyBoost: -0.2 } } })).toThrow();
    expect(renderOf(project, HOST).atmosphere.clouds.haze).toBeUndefined();
  });
});
