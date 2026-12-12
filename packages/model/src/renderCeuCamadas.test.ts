/**
 * 0.2.9 — céu em camadas (`atmosphere.clouds.style/altocumulus/preset`).
 *
 * Contrato aditivo: ausentes não entram no fio nem no hash (projetos antigos intactos); presentes entram em
 * ordem canônica, passam pela escrita (mescla e remoção por `undefined`) e valores inválidos viram ausentes.
 */

import { describe, expect, it } from 'vitest';
import { applyRender, canonicalJson, createEmptyProject, normalizeRenderBlock, renderOf, renderSettingsHash, renderSettingsOf } from './index.ts';

const HOST = { date: '2026-03-21', timeZone: -3, latitude: -23.55, longitude: -46.63 } as const;
const LEGACY_HASH = 'blake3:59aec54408d46a33605854ebc63dbfc89cf35424b3064639540e4c351b9718f7';

describe('0.2.9 — céu em camadas é aditivo', () => {
  it('projeto novo não tem os campos e mantém o hash de ouro', () => {
    const settings = renderSettingsOf(createEmptyProject(), {}, HOST);
    const clouds = settings.atmosphere.clouds as unknown as Record<string, unknown>;
    expect('style' in clouds || 'altocumulus' in clouds || 'preset' in clouds).toBe(false);
    expect(renderSettingsHash(settings)).toBe(LEGACY_HASH);
  });

  it('a escrita liga as camadas, entra no fio e muda o hash; undefined remove e volta ao hash de ouro', () => {
    const referencia = createEmptyProject();
    applyRender(referencia, { atmosphere: { clouds: { density: 0.4 } } });
    const hashReferencia = renderSettingsHash(renderSettingsOf(referencia, {}, HOST));
    const project = createEmptyProject();
    applyRender(project, { atmosphere: { clouds: { style: 'layered', preset: 'partly', altocumulus: 0.25 } } });
    const settings = renderSettingsOf(project, {}, HOST);
    expect(settings.atmosphere.clouds).toMatchObject({ style: 'layered', preset: 'partly', altocumulus: 0.25 });
    expect(canonicalJson(settings)).toContain('"altocumulus":0.25');
    expect(renderSettingsHash(settings)).not.toBe(hashReferencia);
    applyRender(project, { atmosphere: { clouds: { style: undefined, preset: undefined, altocumulus: undefined } } });
    const limpo = renderSettingsOf(project, {}, HOST);
    expect(renderSettingsHash(limpo)).toBe(hashReferencia);
  });

  it('valores inválidos viram ausentes na leitura (sem inventar padrão)', () => {
    const normalized = normalizeRenderBlock(
      { version: 1, atmosphere: { clouds: { style: 'fofo', preset: 'tempestade', altocumulus: 'muito' } } },
      createEmptyProject(),
      HOST,
    );
    const clouds = normalized.render.atmosphere.clouds as unknown as Record<string, unknown>;
    expect(clouds.style).toBeUndefined();
    expect(clouds.preset).toBeUndefined();
    expect(clouds.altocumulus).toBeUndefined();
  });

  it('altocumulus fora de 0..1 é recusado na escrita', () => {
    const project = createEmptyProject();
    expect(() => applyRender(project, { atmosphere: { clouds: { altocumulus: 1.5 } } })).toThrow();
    expect(renderOf(project, HOST).atmosphere.clouds.altocumulus).toBeUndefined();
  });
});
